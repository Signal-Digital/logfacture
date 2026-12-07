//! Délivrabilité et boîte de réception :
//! - requêtes DNS (MX, TXT) par le résolveur du système, pour vérifier une
//!   adresse avant l'envoi et diagnostiquer SPF / DKIM / DMARC ;
//! - lecture des messages récents de la boîte de réception (IMAP), en
//!   lecture seule : rien n'est supprimé, déplacé ni marqué comme lu.

use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize)]
pub struct DnsAnswer {
    pub records: Vec<String>,
    /// « absent » : le nom n'existe pas ou n'a pas d'enregistrement de ce type.
    pub status: String,
}

fn valid_name(name: &str) -> bool {
    let n = name.trim_end_matches('.');
    !n.is_empty() && n.len() < 254 && n.contains('.') && n.split('.').all(|l| !l.is_empty() && l.len() < 64 && l.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'))
}

pub async fn dns_lookup(name: &str, rtype: &str) -> Result<DnsAnswer, String> {
    use hickory_resolver::error::ResolveErrorKind;
    if !valid_name(name) {
        return Err(format!("Nom de domaine invalide : {name}"));
    }
    let resolver = hickory_resolver::TokioAsyncResolver::tokio_from_system_conf()
        .or_else(|_| Ok::<_, String>(hickory_resolver::TokioAsyncResolver::tokio(Default::default(), Default::default())))?;
    let absent = |e: &hickory_resolver::error::ResolveError| matches!(e.kind(), ResolveErrorKind::NoRecordsFound { .. });
    match rtype {
        "MX" => match resolver.mx_lookup(name).await {
            Ok(r) => Ok(DnsAnswer { records: r.iter().map(|m| format!("{} {}", m.preference(), m.exchange().to_utf8().trim_end_matches('.'))).collect(), status: "ok".into() }),
            Err(e) if absent(&e) => Ok(DnsAnswer { records: vec![], status: "absent".into() }),
            Err(e) => Err(format!("DNS : {e}")),
        },
        "TXT" => match resolver.txt_lookup(name).await {
            Ok(r) => Ok(DnsAnswer {
                records: r.iter().map(|t| t.txt_data().iter().map(|d| String::from_utf8_lossy(d).into_owned()).collect::<Vec<_>>().join("")).collect(),
                status: "ok".into(),
            }),
            Err(e) if absent(&e) => Ok(DnsAnswer { records: vec![], status: "absent".into() }),
            Err(e) => Err(format!("DNS : {e}")),
        },
        "A" => match resolver.lookup_ip(name).await {
            Ok(r) => Ok(DnsAnswer { records: r.iter().map(|ip| ip.to_string()).collect(), status: "ok".into() }),
            Err(e) if absent(&e) => Ok(DnsAnswer { records: vec![], status: "absent".into() }),
            Err(e) => Err(format!("DNS : {e}")),
        },
        t => Err(format!("Type d'enregistrement non pris en charge : {t}")),
    }
}

// ---------- IMAP ----------

#[derive(Debug, Deserialize)]
pub struct InboxQuery {
    pub host: String,
    pub port: u16,
    pub username: String,
    /// Date de début (AAAA-MM-JJ).
    pub since: String,
    #[serde(default)]
    pub max: Option<usize>,
}

#[derive(Debug, Serialize, Default)]
pub struct InboxMessage {
    pub uid: u32,
    pub message_id: String,
    pub from: String,
    pub subject: String,
    pub date: String,
    pub in_reply_to: String,
    pub references: String,
    pub auto_submitted: String,
    pub content_type: String,
    /// Début du texte (4 000 caractères au plus), pour reconnaître « STOP », absences et rebonds.
    pub text: String,
}

const MONTHS: [&str; 12] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

pub fn imap_date(iso: &str) -> Result<String, String> {
    let p: Vec<&str> = iso.split('-').collect();
    if p.len() != 3 {
        return Err("Date invalide.".into());
    }
    let m: usize = p[1].parse().map_err(|_| "Date invalide.")?;
    let d: u32 = p[2].parse().map_err(|_| "Date invalide.")?;
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) || p[0].len() != 4 {
        return Err("Date invalide.".into());
    }
    Ok(format!("{d}-{}-{}", MONTHS[m - 1], p[0]))
}

/// Analyse un message (en-têtes + début du corps). Testable sans réseau.
pub fn parse_message(uid: u32, header: &[u8], text: &[u8]) -> InboxMessage {
    let mut m = InboxMessage { uid, ..Default::default() };
    if let Ok((headers, _)) = mailparse::parse_headers(header) {
        use mailparse::MailHeaderMap;
        let get = |k: &str| headers.get_first_value(k).unwrap_or_default();
        m.message_id = get("Message-ID");
        m.from = get("From");
        m.subject = get("Subject");
        m.date = get("Date");
        m.in_reply_to = get("In-Reply-To");
        m.references = get("References");
        m.auto_submitted = [get("Auto-Submitted"), get("X-Autoreply"), get("X-Autorespond"), get("Precedence")].iter().filter(|s| !s.is_empty()).cloned().collect::<Vec<_>>().join(" ");
        m.content_type = get("Content-Type");
    }
    // Corps : texte brut si possible (multipart : on garde les parties lisibles).
    let mut full = header.to_vec();
    full.extend_from_slice(b"\r\n");
    full.extend_from_slice(text);
    let body = match mailparse::parse_mail(&full) {
        Ok(p) => {
            fn collect(p: &mailparse::ParsedMail, out: &mut String) {
                if p.subparts.is_empty() {
                    if p.ctype.mimetype.starts_with("text/") {
                        if let Ok(b) = p.get_body() {
                            out.push_str(&b);
                            out.push('\n');
                        }
                    }
                } else {
                    for s in &p.subparts {
                        collect(s, out);
                    }
                }
            }
            let mut out = String::new();
            collect(&p, &mut out);
            if out.trim().is_empty() { String::from_utf8_lossy(text).into_owned() } else { out }
        }
        Err(_) => String::from_utf8_lossy(text).into_owned(),
    };
    m.text = body.chars().take(4000).collect();
    m
}

pub fn fetch_inbox(q: InboxQuery, password: &str) -> Result<Vec<InboxMessage>, String> {
    if !valid_name(&q.host) {
        return Err("Serveur IMAP invalide.".into());
    }
    let since = imap_date(&q.since)?;
    let tls = native_tls::TlsConnector::builder().build().map_err(|e| e.to_string())?;
    let client = imap::connect((q.host.as_str(), q.port), q.host.as_str(), &tls).map_err(|e| format!("Connexion IMAP impossible : {e}"))?;
    let mut session = client.login(q.username.as_str(), password).map_err(|e| {
        let s = e.0.to_string();
        if s.to_lowercase().contains("auth") || s.contains("NO") { "Identifiants refusés par le serveur IMAP : vérifiez l'adresse et le mot de passe.".to_string() } else { format!("Connexion refusée : {s}") }
    })?;
    // Lecture seule : EXAMINE ne modifie aucun indicateur.
    session.examine("INBOX").map_err(|e| format!("Boîte de réception inaccessible : {e}"))?;
    let mut uids: Vec<u32> = session.uid_search(format!("SINCE {since}")).map_err(|e| format!("Recherche impossible : {e}"))?.into_iter().collect();
    uids.sort_unstable();
    let max = q.max.unwrap_or(300).min(1000);
    if uids.len() > max {
        uids = uids.split_off(uids.len() - max);
    }
    let mut out = Vec::new();
    for chunk in uids.chunks(50) {
        let set = chunk.iter().map(|u| u.to_string()).collect::<Vec<_>>().join(",");
        let fetches = session.uid_fetch(set, "(UID BODY.PEEK[HEADER] BODY.PEEK[TEXT]<0.6000>)").map_err(|e| format!("Lecture impossible : {e}"))?;
        for f in fetches.iter() {
            let uid = f.uid.unwrap_or(0);
            let header = f.header().unwrap_or(&[]);
            let text = f.text().unwrap_or(&[]);
            out.push(parse_message(uid, header, text));
        }
    }
    let _ = session.logout();
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates_imap() {
        assert_eq!(imap_date("2026-12-07").unwrap(), "7-Dec-2026");
        assert!(imap_date("2026-13-01").is_err());
        assert!(imap_date("n'importe quoi").is_err());
    }

    #[test]
    fn noms_dns() {
        assert!(valid_name("signal-digital.fr"));
        assert!(valid_name("_dmarc.signal-digital.fr"));
        assert!(!valid_name("localhost"));
        assert!(!valid_name("a b.fr"));
    }

    #[test]
    fn analyse_message() {
        let header = b"From: =?UTF-8?Q?Paul_Martin?= <paul@bm.fr>\r\nSubject: =?UTF-8?Q?Re=3A_Votre_site_=E2=80=94_quelques_remarques?=\r\nMessage-ID: <abc@bm.fr>\r\nIn-Reply-To: <xyz@signal-digital.fr>\r\nContent-Type: text/plain; charset=utf-8\r\n";
        let m = parse_message(12, header, "STOP merci\r\n".as_bytes());
        assert_eq!(m.uid, 12);
        assert!(m.from.contains("paul@bm.fr"));
        assert_eq!(m.subject, "Re: Votre site — quelques remarques");
        assert_eq!(m.in_reply_to, "<xyz@signal-digital.fr>");
        assert!(m.text.contains("STOP"));
    }

    /// Requête DNS réelle (réseau requis) : `cargo test -- --ignored dns_reel`.
    #[test]
    #[ignore]
    fn dns_reel() {
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        rt.block_on(async {
            let mx = dns_lookup("gmail.com", "MX").await.unwrap();
            assert!(!mx.records.is_empty());
            let none = dns_lookup("domaine-qui-n-existe-pas-signal-desk-12345.fr", "MX").await;
            assert!(none.map(|a| a.records.is_empty()).unwrap_or(true));
        });
    }
}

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
    /// Partie technique d'un avis de non-distribution (RFC 3464 : Action, Status,
    /// Final-Recipient, Diagnostic-Code), suivie des en-têtes du message d'origine
    /// (Message-ID). Vide pour un message ordinaire.
    pub dsn: String,
    /// Dossier lu (INBOX, ou dossier des indésirables).
    pub folder: String,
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
    let mut dsn = String::new();
    let body = match mailparse::parse_mail(&full) {
        Ok(p) => {
            fn collect(p: &mailparse::ParsedMail, out: &mut String, dsn: &mut String) {
                if p.subparts.is_empty() {
                    let mt = p.ctype.mimetype.to_ascii_lowercase();
                    if mt == "message/delivery-status" || mt == "message/global-delivery-status" {
                        if let Ok(b) = p.get_body() {
                            dsn.push_str(&b.chars().take(3000).collect::<String>());
                            dsn.push('\n');
                        }
                    } else if mt == "text/rfc822-headers" || mt == "message/rfc822" || mt == "message/global-headers" {
                        // En-têtes du message d'origine : seulement le début (Message-ID, To…).
                        if let Ok(b) = p.get_body() {
                            dsn.push_str(&b.chars().take(2000).collect::<String>());
                            dsn.push('\n');
                        }
                    } else if mt.starts_with("text/") {
                        if let Ok(b) = p.get_body() {
                            out.push_str(&b);
                            out.push('\n');
                        }
                    }
                } else {
                    for s in &p.subparts {
                        collect(s, out, dsn);
                    }
                }
            }
            let mut out = String::new();
            collect(&p, &mut out, &mut dsn);
            if out.trim().is_empty() { String::from_utf8_lossy(text).into_owned() } else { out }
        }
        Err(_) => String::from_utf8_lossy(text).into_owned(),
    };
    m.dsn = dsn.chars().take(5000).collect();
    m.text = body.chars().take(4000).collect();
    m
}

pub fn fetch_inbox(q: InboxQuery, password: &str) -> Result<Vec<InboxMessage>, String> {
    crate::channel::ensure_mail_allowed("Lecture de la boîte de réception")?;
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
    // Dossiers lus : INBOX, puis le dossier des indésirables s'il existe (un avis de
    // non-distribution peut y être rangé). Lecture seule : EXAMINE ne modifie aucun indicateur.
    let mut folders = vec!["INBOX".to_string()];
    if let Ok(names) = session.list(Some(""), Some("*")) {
        let list: Vec<(String, Vec<String>)> = names
            .iter()
            .map(|n| {
                let attrs = n.attributes().iter().filter_map(|a| match a { imap::types::NameAttribute::Custom(c) => Some(c.to_string()), _ => None }).collect();
                (n.name().to_string(), attrs)
            })
            .collect();
        if let Some(j) = pick_junk_folder(&list) {
            folders.push(j);
        }
    }
    let max = q.max.unwrap_or(300).min(1000);
    let mut out = Vec::new();
    for folder in folders {
        if folder == "INBOX" {
            session.examine("INBOX").map_err(|e| format!("Boîte de réception inaccessible : {e}"))?;
        } else if session.examine(&folder).is_err() {
            continue;
        }
        let mut uids: Vec<u32> = match session.uid_search(format!("SINCE {since}")) {
            Ok(u) => u.into_iter().collect(),
            Err(e) if folder == "INBOX" => return Err(format!("Recherche impossible : {e}")),
            Err(_) => continue,
        };
        uids.sort_unstable();
        if uids.len() > max {
            uids = uids.split_off(uids.len() - max);
        }
        for chunk in uids.chunks(50) {
            let set = chunk.iter().map(|u| u.to_string()).collect::<Vec<_>>().join(",");
            let fetches = session.uid_fetch(set, "(UID BODY.PEEK[HEADER] BODY.PEEK[TEXT]<0.20000>)").map_err(|e| format!("Lecture impossible : {e}"))?;
            for f in fetches.iter() {
                let uid = f.uid.unwrap_or(0);
                let header = f.header().unwrap_or(&[]);
                let text = f.text().unwrap_or(&[]);
                let mut msg = parse_message(uid, header, text);
                msg.folder = decode_mailbox_name(&folder);
                out.push(msg);
            }
        }
    }
    let _ = session.logout();
    Ok(out)
}

// ---------- Copie des emails envoyés ----------

/// Décode un nom de dossier IMAP (UTF-7 modifié, RFC 3501) pour l'affichage.
pub fn decode_mailbox_name(raw: &str) -> String {
    use base64::Engine;
    let mut out = String::new();
    let mut rest = raw;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        let after = &rest[i + 1..];
        let Some(j) = after.find('-') else { out.push_str(&rest[i..]); return out; };
        let chunk = &after[..j];
        if chunk.is_empty() {
            out.push('&');
        } else {
            let b64 = chunk.replace(',', "/");
            let bytes = base64::engine::general_purpose::STANDARD_NO_PAD.decode(b64.trim_end_matches('=')).unwrap_or_default();
            let units: Vec<u16> = bytes.chunks(2).filter(|c| c.len() == 2).map(|c| u16::from_be_bytes([c[0], c[1]])).collect();
            out.push_str(&String::from_utf16_lossy(&units));
        }
        rest = &after[j + 1..];
    }
    out.push_str(rest);
    out
}

/// Choisit le dossier des messages envoyés : attribut « \Sent » (RFC 6154),
/// sinon un nom courant (Sent, Envoyés, Éléments envoyés, Gesendete…).
pub fn pick_sent_folder(folders: &[(String, Vec<String>)]) -> Option<String> {
    if let Some((n, _)) = folders.iter().find(|(_, a)| a.iter().any(|x| x.eq_ignore_ascii_case("\\Sent"))) {
        return Some(n.clone());
    }
    let score = |raw: &str| -> Option<u8> {
        let d = decode_mailbox_name(raw).to_lowercase();
        let leaf = d.rsplit(|c| c == '/' || c == '.').next().unwrap_or(&d).trim().to_string();
        match leaf.as_str() {
            "sent" | "envoyés" | "envoyes" | "éléments envoyés" | "elements envoyes" | "sent items" | "sent messages" | "messages envoyés" | "gesendet" | "gesendete objekte" | "gesendete elemente" => Some(0),
            _ if leaf.contains("envoy") || leaf.contains("sent") => Some(1),
            _ => None,
        }
    };
    folders.iter().filter_map(|(n, _)| score(n).map(|s| (s, n))).min_by_key(|(s, _)| *s).map(|(_, n)| n.clone())
}

/// Dossier des indésirables : attribut « \\Junk » (RFC 6154), sinon un nom courant
/// (Spam, Junk, Courrier indésirable, Pourriel…). Lu seulement, jamais modifié.
pub fn pick_junk_folder(folders: &[(String, Vec<String>)]) -> Option<String> {
    if let Some((n, _)) = folders.iter().find(|(_, a)| a.iter().any(|x| x.eq_ignore_ascii_case("\\Junk"))) {
        return Some(n.clone());
    }
    folders
        .iter()
        .find(|(n, _)| {
            let d = decode_mailbox_name(n).to_lowercase();
            let leaf = d.rsplit(|c| c == '/' || c == '.').next().unwrap_or(&d).trim().to_string();
            matches!(leaf.as_str(), "spam" | "junk" | "junk e-mail" | "junk email" | "courrier indésirable" | "courrier indesirable" | "indésirables" | "indesirables" | "pourriel" | "spamverdacht")
        })
        .map(|(n, _)| n.clone())
}

/// Range une copie de l'email envoyé (déjà parti par SMTP) dans le dossier
/// « Envoyés » de la boîte, marquée comme lue. Seule écriture faite dans la
/// boîte mail. Renvoie le nom du dossier.
pub fn append_sent(host: &str, port: u16, username: &str, password: &str, raw: &[u8]) -> Result<String, String> {
    crate::channel::ensure_mail_allowed("Copie dans « Envoyés »")?;
    if !valid_name(host) {
        return Err("Serveur IMAP invalide.".into());
    }
    let tls = native_tls::TlsConnector::builder().build().map_err(|e| e.to_string())?;
    let client = imap::connect((host, port), host, &tls).map_err(|e| format!("Connexion IMAP impossible : {e}"))?;
    let mut session = client.login(username, password).map_err(|e| format!("Connexion IMAP refusée : {}", e.0))?;
    let names = session.list(Some(""), Some("*")).map_err(|e| format!("Liste des dossiers impossible : {e}"))?;
    let folders: Vec<(String, Vec<String>)> = names
        .iter()
        .map(|n| {
            let attrs = n.attributes().iter().filter_map(|a| match a { imap::types::NameAttribute::Custom(c) => Some(c.to_string()), _ => None }).collect();
            (n.name().to_string(), attrs)
        })
        .collect();
    let folder = pick_sent_folder(&folders).ok_or_else(|| "Dossier « Envoyés » introuvable dans la boîte mail.".to_string())?;
    session.append_with_flags(&folder, raw, &[imap::types::Flag::Seen]).map_err(|e| format!("Copie dans « {} » impossible : {e}", decode_mailbox_name(&folder)))?;
    let _ = session.logout();
    Ok(decode_mailbox_name(&folder))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn avis_de_non_distribution_partie_technique() {
        let header = b"From: Mail Delivery System <mailer-daemon@exemple.invalid>\r\nSubject: Mail delivery failed\r\nContent-Type: multipart/report; report-type=delivery-status; boundary=\"B\"\r\n";
        let body = b"--B\r\nContent-Type: text/plain\r\n\r\nYour email could not be delivered.\r\n--B\r\nContent-Type: message/delivery-status\r\n\r\nReporting-MTA: dns; mx.exemple.invalid\r\n\r\nFinal-Recipient: rfc822; contact@artisan.invalid\r\nAction: failed\r\nStatus: 5.1.1\r\nDiagnostic-Code: smtp; 550 5.1.1 user unknown\r\n--B\r\nContent-Type: text/rfc822-headers\r\n\r\nMessage-ID: <abc.1@signal.invalid>\r\nTo: contact@artisan.invalid\r\n--B--\r\n";
        let m = parse_message(3, header, body);
        assert!(m.text.contains("could not be delivered"), "{}", m.text);
        assert!(!m.text.contains("Status: 5.1.1"));
        assert!(m.dsn.contains("Status: 5.1.1"), "{}", m.dsn);
        assert!(m.dsn.contains("Final-Recipient: rfc822; contact@artisan.invalid"));
        assert!(m.dsn.contains("Message-ID: <abc.1@signal.invalid>"));
        let plain = parse_message(4, b"From: a@b.invalid\r\nContent-Type: text/plain\r\n", b"Bonjour");
        assert!(plain.dsn.is_empty());
    }

    #[test]
    fn dossier_indesirables() {
        let f = |v: &[(&str, &[&str])]| v.iter().map(|(n, a)| (n.to_string(), a.iter().map(|x| x.to_string()).collect())).collect::<Vec<_>>();
        assert_eq!(pick_junk_folder(&f(&[("INBOX", &[]), ("Pourriel", &["\\Junk"]), ("Spam", &[])])).as_deref(), Some("Pourriel"));
        assert_eq!(pick_junk_folder(&f(&[("INBOX", &[]), ("Spam", &[])])).as_deref(), Some("Spam"));
        assert_eq!(pick_junk_folder(&f(&[("INBOX", &[]), ("Archives", &[])])), None);
    }

    #[test]
    fn dossier_envoyes() {
        assert_eq!(decode_mailbox_name("&AMk-l&AOk-ments envoy&AOk-s"), "Éléments envoyés");
        assert_eq!(decode_mailbox_name("INBOX.Sent"), "INBOX.Sent");
        let f = |v: &[(&str, &[&str])]| v.iter().map(|(n, a)| (n.to_string(), a.iter().map(|x| x.to_string()).collect())).collect::<Vec<_>>();
        assert_eq!(pick_sent_folder(&f(&[("INBOX", &[]), ("Gesendete Objekte", &["\\Sent"]), ("Sent", &[])])).as_deref(), Some("Gesendete Objekte"));
        assert_eq!(pick_sent_folder(&f(&[("INBOX", &[]), ("&AMk-l&AOk-ments envoy&AOk-s", &[]), ("Brouillons", &[])])).as_deref(), Some("&AMk-l&AOk-ments envoy&AOk-s"));
        assert_eq!(pick_sent_folder(&f(&[("INBOX", &[]), ("Archives", &[])])), None);
    }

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

    /// Lot 0 (AC-NR-06) : en développement, ni lecture IMAP ni copie dans « Envoyés ».
    #[test]
    #[cfg(not(feature = "production"))]
    fn imap_refuse_en_developpement_sans_connexion() {
        let q = InboxQuery { host: "imap.invalid".into(), port: 993, username: "dev@exemple.invalid".into(), since: "2026-12-01".into(), max: None };
        let e = fetch_inbox(q, "pas-un-secret").err().expect("lecture refusée");
        assert!(e.contains("version de développement"), "{e}");
        let e = append_sent("imap.invalid", 993, "dev@exemple.invalid", "pas-un-secret", b"x").unwrap_err();
        assert!(e.contains("version de développement"), "{e}");
    }

}

//! Services connectés (facultatifs, activés par l'utilisateur) :
//! - trousseau du système pour les secrets (clés d'API, mot de passe SMTP) ;
//!   l'interface peut enregistrer, tester la présence ou supprimer un secret,
//!   jamais le relire ;
//! - appels à l'API Claude (Anthropic) et à Google Places, vers ces seuls
//!   hôtes, avec la clé ajoutée ici (elle ne transite pas par l'interface) ;
//! - envoi d'un email validé par l'utilisateur via son serveur SMTP.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value as Json;

/// Seuls ces secrets peuvent être enregistrés.
pub const SECRET_NAMES: &[&str] = &["anthropic_api_key", "google_places_api_key", "smtp_password", "pagespeed_api_key"];

fn check_name(name: &str) -> Result<(), String> {
    if SECRET_NAMES.contains(&name) { Ok(()) } else { Err(format!("Secret inconnu : {name}")) }
}

fn entry(name: &str) -> Result<keyring::Entry, String> {
    check_name(name)?;
    keyring::Entry::new(crate::channel::keyring_service(), name).map_err(|e| format!("Trousseau indisponible : {e}"))
}

pub fn secret_set(name: &str, value: &str) -> Result<(), String> {
    let v = value.trim();
    if v.is_empty() { return Err("Valeur vide.".into()); }
    if v.len() > 4096 { return Err("Valeur trop longue.".into()); }
    entry(name)?.set_password(v).map_err(|e| format!("Enregistrement dans le trousseau impossible : {e}"))?;
    cache_put(name, Some(v.to_string()));
    Ok(())
}

// Cache en mémoire (durée de vie de l'application) : chaque secret n'est lu
// qu'une fois dans le trousseau par lancement. Sur macOS, chaque lecture d'une
// application non signée peut déclencher une demande d'autorisation ; sans ce
// cache, les vérifications de présence répétées de l'interface multipliaient
// les fenêtres. `None` = absent du trousseau.
static CACHE: std::sync::OnceLock<std::sync::Mutex<std::collections::HashMap<String, Option<String>>>> =
    std::sync::OnceLock::new();

fn cache() -> std::sync::MutexGuard<'static, std::collections::HashMap<String, Option<String>>> {
    let m = CACHE.get_or_init(|| std::sync::Mutex::new(std::collections::HashMap::new()));
    match m.lock() { Ok(g) => g, Err(p) => p.into_inner() }
}

fn cache_put(name: &str, v: Option<String>) {
    cache().insert(name.to_string(), v);
}

/// Lit le secret (cache, sinon trousseau une seule fois). Les erreurs du
/// trousseau (accès refusé…) ne sont pas mises en cache : nouvel essai au
/// prochain usage réel.
fn read_secret(name: &str) -> Result<Option<String>, String> {
    if let Some(v) = cache().get(name) { return Ok(v.clone()); }
    let v = match entry(name)?.get_password() {
        Ok(v) if !v.is_empty() => Some(v),
        Ok(_) | Err(keyring::Error::NoEntry) => None,
        Err(e) => return Err(format!("Trousseau indisponible : {e}")),
    };
    cache_put(name, v.clone());
    Ok(v)
}

pub fn secret_has(name: &str) -> Result<bool, String> {
    Ok(read_secret(name)?.is_some())
}

pub fn secret_delete(name: &str) -> Result<(), String> {
    match entry(name)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => { cache_put(name, None); Ok(()) }
        Err(e) => Err(format!("Suppression impossible : {e}")),
    }
}

/// Valeur d'un secret, pour les autres modules natifs uniquement (jamais renvoyée à l'interface).
pub fn secret_value(name: &str) -> Result<String, String> {
    secret_get(name)
}

/// Secret facultatif (absent : `None`), pour les autres modules natifs uniquement.
pub fn secret_optional(name: &str) -> Result<Option<String>, String> {
    read_secret(name)
}

/// V2 (lot 2) : vérifie, en relisant DIRECTEMENT le trousseau (sans le cache),
/// que le secret enregistré est bien `expected`. La valeur n'est jamais renvoyée.
pub fn secret_verify(name: &str, expected: &str) -> Result<bool, String> {
    let v = match entry(name)?.get_password() {
        Ok(v) => v,
        Err(keyring::Error::NoEntry) => return Ok(false),
        Err(e) => return Err(format!("Trousseau indisponible : {e}")),
    };
    let ok = !v.is_empty() && v == expected.trim();
    if ok { cache_put(name, Some(v)); }
    Ok(ok)
}

/// Seule adresse à laquelle la clé PageSpeed peut être ajoutée (côté natif).
pub const PAGESPEED_PREFIX: &str = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed?";

/// Ajoute la clé PageSpeed à une requête PageSpeed Insights ; toute autre adresse est refusée.
pub fn pagespeed_url_with_key(url: &str, key: &str) -> Result<String, String> {
    let refused = || "Clé PageSpeed : adresse refusée.".to_string();
    let query = url.strip_prefix(PAGESPEED_PREFIX).ok_or_else(refused)?;
    if url.contains('#') || query.split('&').any(|p| p.to_ascii_lowercase().starts_with("key=")) {
        return Err(refused());
    }
    let key = key.trim();
    if key.is_empty() { return Err("Clé PageSpeed vide.".into()); }
    let enc: String = url::form_urlencoded::byte_serialize(key.as_bytes()).collect();
    Ok(format!("{url}&key={enc}"))
}

/// Efface toute trace d'un secret (en clair ou encodé) d'un texte renvoyé à l'interface.
pub fn redact_secret(text: &str, secret: &str) -> String {
    let secret = secret.trim();
    if secret.is_empty() { return text.to_string(); }
    let enc: String = url::form_urlencoded::byte_serialize(secret.as_bytes()).collect();
    text.replace(secret, "***").replace(&enc, "***")
}

fn secret_get(name: &str) -> Result<String, String> {
    read_secret(name)?.ok_or_else(|| "Clé non configurée : renseignez-la dans les réglages de l'agent.".into())
}

// ---------- Appels d'API (hôtes fixes) ----------

#[derive(Debug, Deserialize)]
pub struct ApiRequest {
    /// « anthropic » ou « places »
    pub service: String,
    pub body: Json,
    /// Places : liste des champs demandés (X-Goog-FieldMask).
    #[serde(default)]
    pub field_mask: Option<String>,
    /// Anthropic : en-tête anthropic-beta (liste blanche).
    #[serde(default)]
    pub beta: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ApiResponse {
    pub status: u16,
    pub body: Json,
}

pub const ANTHROPIC_URL: &str = "https://api.anthropic.com/v1/messages";
pub const ANTHROPIC_VERSION: &str = "2026-10-21";
pub const PLACES_URL: &str = "https://places.googleapis.com/v1/places:searchText";
const ALLOWED_BETAS: &[&str] = &["server-side-fallback-2026-07-01"];

/// Prépare (sans l'envoyer) une requête vers un service autorisé. Testable sans réseau.
pub fn build_request(req: &ApiRequest, key: &str) -> Result<(String, Vec<(String, String)>), String> {
    match req.service.as_str() {
        "anthropic" => {
            let mut h = vec![
                ("x-api-key".to_string(), key.to_string()),
                ("anthropic-version".to_string(), ANTHROPIC_VERSION.to_string()),
                ("content-type".to_string(), "application/json".to_string()),
            ];
            if let Some(b) = &req.beta {
                if !ALLOWED_BETAS.contains(&b.as_str()) {
                    return Err(format!("En-tête bêta refusé : {b}"));
                }
                h.push(("anthropic-beta".to_string(), b.clone()));
            }
            Ok((ANTHROPIC_URL.to_string(), h))
        }
        "places" => {
            let mask = req.field_mask.clone().unwrap_or_default();
            if mask.is_empty() || !mask.split(',').all(|f| f.starts_with("places.") && f.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_')) {
                return Err("Liste de champs Places invalide.".into());
            }
            Ok((
                PLACES_URL.to_string(),
                vec![
                    ("x-goog-api-key".to_string(), key.to_string()),
                    ("x-goog-fieldmask".to_string(), mask),
                    ("content-type".to_string(), "application/json".to_string()),
                ],
            ))
        }
        s => Err(format!("Service inconnu : {s}")),
    }
}

pub async fn api_request(req: ApiRequest) -> Result<ApiResponse, String> {
    let key = secret_get(match req.service.as_str() {
        "anthropic" => "anthropic_api_key",
        "places" => "google_places_api_key",
        s => return Err(format!("Service inconnu : {s}")),
    })?;
    let (url, headers) = build_request(&req, &key)?;
    let client = reqwest::Client::builder()
        .user_agent(crate::net::USER_AGENT)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(if req.service == "anthropic" { 300 } else { 30 }))
        .build()
        .map_err(|e| e.to_string())?;
    let mut rb = client.post(&url);
    for (k, v) in headers {
        rb = rb.header(k, v);
    }
    let body = serde_json::to_vec(&req.body).map_err(|e| e.to_string())?;
    if body.len() > 1_000_000 {
        return Err("Requête trop volumineuse.".into());
    }
    let resp = rb.body(body).send().await.map_err(|e| format!("Service injoignable : {e}"))?;
    let status = resp.status().as_u16();
    let bytes = resp.bytes().await.map_err(|e| e.to_string())?;
    let body: Json = serde_json::from_slice(&bytes).unwrap_or_else(|_| Json::String(String::from_utf8_lossy(&bytes).chars().take(2000).collect()));
    Ok(ApiResponse { status, body })
}

// ---------- Envoi SMTP ----------

#[derive(Debug, Deserialize)]
pub struct SmtpMessage {
    pub host: String,
    pub port: u16,
    /// « tls » (SSL direct, port 465) ou « starttls » (port 587)
    pub security: String,
    pub username: String,
    pub from_name: String,
    pub from_email: String,
    pub to: String,
    pub subject: String,
    pub body: String,
    #[serde(default)]
    pub bcc_self: bool,
    #[serde(default)]
    pub attachments: Vec<SmtpAttachment>,
    /// Serveur IMAP où ranger une copie dans « Envoyés » (facultatif).
    #[serde(default)]
    pub sent_copy: Option<SentCopy>,
    /// Identifiant du message (« <…@domaine> ») choisi par l'application ; généré sinon.
    #[serde(default)]
    pub message_id: Option<String>,
    /// Relance : identifiant du premier email, pour rester dans la même conversation.
    #[serde(default)]
    pub in_reply_to: Option<String>,
}

/// Identifiant d'email acceptable : « <partie@domaine> », sans espace ni caractère de contrôle.
pub fn valid_message_id(id: &str) -> bool {
    let id = id.trim();
    id.len() <= 250
        && id.starts_with('<')
        && id.ends_with('>')
        && id[1..id.len() - 1].split_once('@').map_or(false, |(a, b)| !a.is_empty() && !b.is_empty())
        && !id[1..id.len() - 1].chars().any(|c| c.is_whitespace() || c.is_control() || c == '<' || c == '>')
}

#[derive(Debug, Clone, Deserialize)]
pub struct SentCopy {
    pub host: String,
    pub port: u16,
}

#[derive(Debug, Serialize)]
pub struct SendReport {
    /// Dossier où la copie a été rangée.
    pub sent_copy: Option<String>,
    /// L'email est parti, mais la copie n'a pas pu être rangée.
    pub sent_copy_error: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct SmtpAttachment {
    pub filename: String,
    pub content_b64: String,
    pub mime: String,
}

fn valid_host(h: &str) -> bool {
    !h.is_empty() && h.len() < 254 && h.contains('.') && h.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
}

/// Identifiant unique du message (en-tête Message-ID, RFC 5322), au nom du
/// domaine d'expédition. Sans lui, Gmail refuse l'email et d'autres
/// messageries le classent en indésirables.
pub fn message_id(from_email: &str) -> String {
    use rand::{distributions::Alphanumeric, Rng};
    let domain = from_email.rsplit_once('@').map(|(_, d)| d.trim().to_ascii_lowercase()).filter(|d| valid_host(d)).unwrap_or_else(|| "signal-desk.local".into());
    let rnd: String = rand::thread_rng().sample_iter(&Alphanumeric).take(24).map(char::from).collect();
    format!("<{}.{}@{}>", chrono::Utc::now().format("%Y%m%d%H%M%S"), rnd, domain)
}

pub fn build_email(m: &SmtpMessage) -> Result<lettre::Message, String> {
    use lettre::message::{header::ContentType, Mailbox};
    if !valid_host(&m.host) {
        return Err("Serveur SMTP invalide.".into());
    }
    if m.subject.contains('\n') || m.subject.contains('\r') {
        return Err("Objet invalide.".into());
    }
    let from: Mailbox = format!("{} <{}>", m.from_name.replace(['<', '>', '"', '\n', '\r'], ""), m.from_email.trim())
        .parse()
        .map_err(|_| "Adresse d'expédition invalide.".to_string())?;
    let to: Mailbox = m.to.trim().parse().map_err(|_| "Adresse du destinataire invalide.".to_string())?;
    let id = m.message_id.as_deref().map(str::trim).filter(|x| valid_message_id(x)).map(str::to_string).unwrap_or_else(|| message_id(m.from_email.trim()));
    let mut b = lettre::Message::builder()
        .message_id(Some(id))
        .from(from.clone())
        .reply_to(from.clone())
        .to(to)
        .subject(m.subject.trim());
    if let Some(parent) = m.in_reply_to.as_deref().map(str::trim).filter(|x| valid_message_id(x)) {
        b = b.in_reply_to(parent.to_string()).references(parent.to_string());
    }
    if m.bcc_self {
        b = b.bcc(from);
    }
    let text = m.body.replace("\r\n", "\n");
    if m.attachments.is_empty() {
        return b.header(ContentType::TEXT_PLAIN).body(text).map_err(|e| format!("Message invalide : {e}"));
    }
    use base64::Engine;
    use lettre::message::{Attachment, MultiPart, SinglePart};
    if m.attachments.len() > 5 {
        return Err("Trop de pièces jointes.".into());
    }
    let mut mp = MultiPart::mixed().singlepart(SinglePart::plain(text));
    let mut total = 0usize;
    for a in &m.attachments {
        if a.mime != "application/pdf" {
            return Err("Seuls les PDF peuvent être joints.".into());
        }
        let bytes = base64::engine::general_purpose::STANDARD.decode(&a.content_b64).map_err(|_| "Pièce jointe illisible.".to_string())?;
        total += bytes.len();
        if total > 10 * 1024 * 1024 {
            return Err("Pièces jointes trop volumineuses (10 Mo au plus).".into());
        }
        let name = a.filename.replace(['/', '\\', '\n', '\r', '"'], "_");
        mp = mp.singlepart(Attachment::new(name).body(bytes, ContentType::parse("application/pdf").map_err(|e| e.to_string())?));
    }
    b.multipart(mp).map_err(|e| format!("Message invalide : {e}"))
}

pub fn smtp_send(m: SmtpMessage) -> Result<SendReport, String> {
    // Lot 0 : aucun envoi réel depuis la version de développement.
    crate::channel::ensure_mail_allowed("Envoi d'email")?;
    use lettre::transport::smtp::authentication::Credentials;
    use lettre::{SmtpTransport, Transport};
    let email = build_email(&m)?;
    let password = secret_get("smtp_password")?;
    let builder = match m.security.as_str() {
        "tls" => SmtpTransport::relay(&m.host),
        "starttls" => SmtpTransport::starttls_relay(&m.host),
        _ => return Err("Sécurité SMTP inconnue (tls ou starttls).".into()),
    }
    .map_err(|e| format!("Serveur SMTP : {e}"))?;
    let transport = builder
        .port(m.port)
        .credentials(Credentials::new(m.username.clone(), password))
        .timeout(Some(Duration::from_secs(30)))
        .build();
    transport.send(&email).map_err(|e| {
        let s = e.to_string();
        if s.contains("535") || s.to_lowercase().contains("auth") {
            "Identifiants SMTP refusés : vérifiez l'adresse et le mot de passe de votre boîte mail.".to_string()
        } else {
            format!("Envoi impossible : {}", s.chars().take(300).collect::<String>())
        }
    })?;
    // L'envoi SMTP ne range pas de copie dans « Envoyés » (c'est le rôle du
    // logiciel de messagerie) : on la dépose par IMAP, comme Mail ou Outlook.
    let mut report = SendReport { sent_copy: None, sent_copy_error: None };
    if let Some(sc) = m.sent_copy.as_ref() {
        let password = secret_get("smtp_password")?;
        match crate::mailbox::append_sent(&sc.host, sc.port, &m.username, &password, &email.formatted()) {
            Ok(f) => report.sent_copy = Some(f),
            Err(e) => report.sent_copy_error = Some(e),
        }
    }
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requetes_vers_hotes_fixes_uniquement() {
        let r = ApiRequest { service: "anthropic".into(), body: serde_json::json!({}), field_mask: None, beta: Some("server-side-fallback-2026-07-01".into()) };
        let (url, h) = build_request(&r, "cle").unwrap();
        assert_eq!(url, "https://api.anthropic.com/v1/messages");
        assert!(h.contains(&("anthropic-version".into(), "2026-10-21".into())));
        assert!(h.contains(&("anthropic-beta".into(), "server-side-fallback-2026-07-01".into())));
        let bad = ApiRequest { beta: Some("autre-beta".into()), ..r };
        assert!(build_request(&bad, "cle").is_err());
        let p = ApiRequest { service: "places".into(), body: serde_json::json!({}), field_mask: Some("places.id,places.websiteUri".into()), beta: None };
        let (url, h) = build_request(&p, "k").unwrap();
        assert_eq!(url, "https://places.googleapis.com/v1/places:searchText");
        assert!(h.contains(&("x-goog-fieldmask".into(), "places.id,places.websiteUri".into())));
        let p2 = ApiRequest { field_mask: Some("*".into()), ..p };
        assert!(build_request(&p2, "k").is_err());
        let x = ApiRequest { service: "http://evil".into(), body: serde_json::json!({}), field_mask: None, beta: None };
        assert!(build_request(&x, "k").is_err());
    }

    #[test]
    fn secrets_limites_a_une_liste() {
        assert!(check_name("anthropic_api_key").is_ok());
        assert!(check_name("autre").is_err());
    }

    #[test]
    fn construction_email() {
        let m = SmtpMessage {
            host: "smtp.ionos.fr".into(), port: 465, security: "tls".into(), username: "contact@signal-digital.fr".into(),
            from_name: "Giovani Zunino".into(), from_email: "contact@signal-digital.fr".into(), to: "client@exemple.fr".into(),
            subject: "Votre site — quelques remarques".into(), body: "Bonjour,\nTest.".into(), bcc_self: false, attachments: vec![], sent_copy: None,
            message_id: None, in_reply_to: None,
        };
        let e = build_email(&m).unwrap();
        let raw = String::from_utf8(e.formatted()).unwrap();
        assert!(raw.contains("To: client@exemple.fr"));
        assert!(raw.contains("Reply-To:"));
        assert!(!raw.contains("Bcc"));
        // Message-ID présent, au nom du domaine d'expédition (exigé par Gmail).
        let mid = raw.lines().find(|l| l.to_ascii_lowercase().starts_with("message-id:")).expect("Message-ID manquant");
        assert!(mid.ends_with("@signal-digital.fr>"), "{mid}");
        assert_ne!(message_id("a@signal-digital.fr"), message_id("a@signal-digital.fr"));
        let pdf = SmtpAttachment { filename: "Audit.pdf".into(), content_b64: "JVBERi0xLjQK".into(), mime: "application/pdf".into() };
        let with = build_email(&SmtpMessage { attachments: vec![pdf], ..SmtpMessage { attachments: vec![], subject: m.subject.clone(), body: m.body.clone(), to: m.to.clone(), from_email: m.from_email.clone(), from_name: m.from_name.clone(), username: m.username.clone(), security: m.security.clone(), host: m.host.clone(), port: m.port, bcc_self: false, sent_copy: None, message_id: None, in_reply_to: None } }).unwrap();
        let raw = String::from_utf8(with.formatted()).unwrap();
        assert!(raw.contains("multipart/mixed"));
        assert!(raw.contains("Audit.pdf"));
        let exe = SmtpAttachment { filename: "x.exe".into(), content_b64: "AA==".into(), mime: "application/octet-stream".into() };
        assert!(build_email(&SmtpMessage { attachments: vec![exe], ..SmtpMessage { attachments: vec![], subject: m.subject.clone(), body: m.body.clone(), to: m.to.clone(), from_email: m.from_email.clone(), from_name: m.from_name.clone(), username: m.username.clone(), security: m.security.clone(), host: m.host.clone(), port: m.port, bcc_self: false, sent_copy: None, message_id: None, in_reply_to: None } }).is_err());
        // Relance : même conversation (In-Reply-To / References) et identifiant choisi par l'application.
        let r = build_email(&SmtpMessage { message_id: Some("<abc.1@signal-digital.fr>".into()), in_reply_to: Some("<first.2@signal-digital.fr>".into()), subject: "Re: x".into(), ..SmtpMessage { attachments: vec![], subject: m.subject.clone(), body: m.body.clone(), to: m.to.clone(), from_email: m.from_email.clone(), from_name: m.from_name.clone(), username: m.username.clone(), security: m.security.clone(), host: m.host.clone(), port: m.port, bcc_self: false, sent_copy: None, message_id: None, in_reply_to: None } }).unwrap();
        let raw = String::from_utf8(r.formatted()).unwrap();
        assert!(raw.contains("Message-ID: <abc.1@signal-digital.fr>"), "{raw}");
        assert!(raw.contains("In-Reply-To: <first.2@signal-digital.fr>"));
        assert!(raw.contains("References: <first.2@signal-digital.fr>"));
        // Identifiant invalide (injection d'en-tête) : ignoré.
        assert!(!valid_message_id("<a@b>\r\nBcc: x@y.fr"));
        assert!(!valid_message_id("pas-un-id"));
        assert!(build_email(&SmtpMessage { subject: "a\r\nBcc: x@y.fr".into(), ..m }).is_err());
    }

    /// Lot 2 (AC-NR-11) : la clé PageSpeed n'est ajoutée qu'aux requêtes PageSpeed Insights,
    /// et elle est effacée de tout ce qui revient à l'interface.
    #[test]
    fn cle_pagespeed_ajoutee_cote_natif_seulement() {
        assert!(SECRET_NAMES.contains(&"pagespeed_api_key"));
        let u = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=https%3A%2F%2Fexemple.invalid%2F&strategy=mobile";
        let with = pagespeed_url_with_key(u, " AIza+fictive/clé ").unwrap();
        assert!(with.starts_with(u));
        assert!(with.ends_with("&key=AIza%2Bfictive%2Fcl%C3%A9"), "{with}");
        // Aucune autre adresse, aucune clé déjà présente, aucun fragment.
        assert!(pagespeed_url_with_key("https://exemple.invalid/?x=1", "k").is_err());
        assert!(pagespeed_url_with_key("https://www.googleapis.com/pagespeedonline/v5/runPagespeedX?url=a", "k").is_err());
        assert!(pagespeed_url_with_key(&format!("{u}&key=autre"), "k").is_err());
        assert!(pagespeed_url_with_key(&format!("{u}#x"), "k").is_err());
        assert!(pagespeed_url_with_key(u, "  ").is_err());
        let red = redact_secret(&format!("erreur pour {with} (AIza+fictive/clé)"), "AIza+fictive/clé");
        assert!(!red.contains("AIza"), "{red}");
        assert_eq!(redact_secret("rien", ""), "rien");
    }

    /// Lot 0 (AC-NR-06) : en développement, l'envoi est refusé avant toute connexion
    /// (hôte injoignable volontairement : un refus réseau aurait un autre message).
    #[test]
    #[cfg(not(feature = "production"))]
    fn envoi_refuse_en_developpement_sans_connexion() {
        let m = SmtpMessage {
            host: "smtp.invalid".into(), port: 465, security: "tls".into(), username: "dev@exemple.invalid".into(),
            from_name: "Test".into(), from_email: "dev@exemple.invalid".into(), to: "prospect@exemple.invalid".into(),
            subject: "Test".into(), body: "Test".into(), bcc_self: false, attachments: vec![], sent_copy: None,
            message_id: None, in_reply_to: None,
        };
        let e = smtp_send(m).err().expect("l'envoi doit être refusé en développement");
        assert!(e.contains("version de développement"), "{e}");
    }

}

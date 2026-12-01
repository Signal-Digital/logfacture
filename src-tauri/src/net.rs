//! Accès réseau de l'agent de prospection.
//!
//! C'est le SEUL point de sortie réseau de Signal Desk (l'interface reste
//! bloquée par la CSP). Garde-fous appliqués à chaque requête :
//! - uniquement `http`/`https`, ports 80/443, sans identifiants dans l'URL ;
//! - méthodes GET et HEAD uniquement, en-têtes limités à une liste blanche ;
//! - aucune adresse privée, locale ou réservée (protection SSRF), contrôlée
//!   à la résolution DNS elle-même et à chaque redirection ;
//! - 5 redirections au maximum, délai et taille de réponse plafonnés ;
//! - intervalle minimal entre deux requêtes vers un même hôte.
//! Aucun cookie n'est conservé et aucune donnée personnelle n'est ajoutée
//! (User-Agent générique).

use std::collections::HashMap;
use std::future::Future;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::pin::Pin;
use std::sync::Arc;
use std::time::{Duration, Instant};

use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use serde::{Deserialize, Serialize};
use tokio::sync::Mutex;
use url::{Host, Url};

pub const USER_AGENT: &str = concat!("SignalDesk/", env!("CARGO_PKG_VERSION"), " (outil de prospection; respecte robots.txt)");
const MAX_REDIRECTS: usize = 5;
const DEFAULT_MAX_BYTES: u64 = 2 * 1024 * 1024;
const HARD_MAX_BYTES: u64 = 5 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS: u64 = 15_000;
const HARD_TIMEOUT_MS: u64 = 90_000; // PageSpeed Insights peut prendre une minute
const MIN_INTERVAL_MS: u64 = 250;
const ALLOWED_HEADERS: &[&str] = &["accept", "accept-language"];

#[derive(Debug, Deserialize)]
pub struct NetRequest {
    pub url: String,
    #[serde(default)]
    pub method: Option<String>,
    #[serde(default)]
    pub headers: HashMap<String, String>,
    #[serde(default)]
    pub max_bytes: Option<u64>,
    #[serde(default)]
    pub timeout_ms: Option<u64>,
    /// Intervalle minimal entre deux requêtes vers le même hôte (≥ 250 ms).
    #[serde(default)]
    pub min_interval_ms: Option<u64>,
}

#[derive(Debug, Serialize)]
pub struct NetResponse {
    pub status: u16,
    /// URL finale, après redirections.
    pub url: String,
    pub redirects: Vec<String>,
    pub headers: HashMap<String, String>,
    pub body: String,
    pub bytes: u64,
    pub truncated: bool,
    pub elapsed_ms: u64,
}

/// Classe une adresse IP : `true` si elle est publique (joignable sur Internet).
pub fn ip_is_public(ip: &IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => v4_is_public(v4),
        IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return v4_is_public(&v4);
            }
            let s = v6.segments();
            !(v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || (s[0] & 0xfe00) == 0xfc00 // adresses uniques locales
                || (s[0] & 0xffc0) == 0xfe80 // lien local
                || (s[0] == 0x2001 && s[1] == 0x0db8) // documentation
                || (s[0] == 0x0064 && s[1] == 0xff9b) // NAT64
                || *v6 == Ipv6Addr::from([0u16, 0, 0, 0, 0, 0, 0, 1]))
        }
    }
}

fn v4_is_public(ip: &Ipv4Addr) -> bool {
    let o = ip.octets();
    !(ip.is_private()
        || ip.is_loopback()
        || ip.is_link_local()
        || ip.is_broadcast()
        || ip.is_unspecified()
        || ip.is_documentation()
        || ip.is_multicast()
        || o[0] == 0
        || (o[0] == 100 && (64..=127).contains(&o[1])) // CGNAT
        || (o[0] == 192 && o[1] == 0 && o[2] == 0) // IETF
        || (o[0] == 198 && (18..=19).contains(&o[1])) // tests de performance
        || o[0] >= 240)
}

/// Vérifie qu'une URL est autorisée (avant toute connexion).
pub fn check_url(raw: &str) -> Result<Url, String> {
    let url = Url::parse(raw.trim()).map_err(|_| format!("Adresse invalide : {raw}"))?;
    match url.scheme() {
        "http" | "https" => {}
        s => return Err(format!("Protocole refusé ({s}) : seuls http et https sont autorisés.")),
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("Adresse refusée : identifiants dans l'URL.".into());
    }
    if let Some(port) = url.port() {
        if port != 80 && port != 443 {
            return Err(format!("Port refusé ({port}) : seuls 80 et 443 sont autorisés."));
        }
    }
    match url.host() {
        None => return Err("Adresse sans nom d'hôte.".into()),
        Some(Host::Ipv4(ip)) => {
            if !ip_is_public(&IpAddr::V4(ip)) {
                return Err("Adresse refusée : réseau privé ou local.".into());
            }
        }
        Some(Host::Ipv6(ip)) => {
            if !ip_is_public(&IpAddr::V6(ip)) {
                return Err("Adresse refusée : réseau privé ou local.".into());
            }
        }
        Some(Host::Domain(d)) => {
            let d = d.trim_end_matches('.').to_ascii_lowercase();
            if d == "localhost" || d.ends_with(".localhost") || d.ends_with(".local") || d.ends_with(".internal") || !d.contains('.') {
                return Err("Adresse refusée : nom d'hôte local.".into());
            }
        }
    }
    Ok(url)
}

/// Résolveur DNS qui écarte toute adresse non publique : empêche qu'un nom
/// de domaine pointe vers le réseau local (y compris par « DNS rebinding »).
struct PublicOnlyResolver;

impl Resolve for PublicOnlyResolver {
    fn resolve(&self, name: Name) -> Resolving {
        let host = name.as_str().to_string();
        let fut: Pin<Box<dyn Future<Output = _> + Send>> = Box::pin(async move {
            let addrs: Vec<SocketAddr> = tokio::net::lookup_host((host.as_str(), 0))
                .await
                .map_err(|e| -> Box<dyn std::error::Error + Send + Sync> { Box::new(e) })?
                .filter(|a| ip_is_public(&a.ip()))
                .collect();
            if addrs.is_empty() {
                let e: Box<dyn std::error::Error + Send + Sync> = format!("{host} : aucune adresse publique (réseau local refusé)").into();
                return Err(e);
            }
            Ok(Box::new(addrs.into_iter()) as Addrs)
        });
        fut
    }
}

pub struct Net {
    client: reqwest::Client,
    last_by_host: Mutex<HashMap<String, Instant>>,
}

impl Net {
    pub fn new() -> Result<Self, String> {
        let client = reqwest::Client::builder()
            .user_agent(USER_AGENT)
            .redirect(reqwest::redirect::Policy::none())
            .dns_resolver(Arc::new(PublicOnlyResolver))
            .connect_timeout(Duration::from_secs(10))
            .build()
            .map_err(|e| format!("Initialisation réseau impossible : {e}"))?;
        Ok(Self { client, last_by_host: Mutex::new(HashMap::new()) })
    }

    async fn pace(&self, host: &str, interval: Duration) {
        loop {
            let wait = {
                let mut map = self.last_by_host.lock().await;
                let now = Instant::now();
                match map.get(host) {
                    Some(last) if now.duration_since(*last) < interval => interval - now.duration_since(*last),
                    _ => {
                        map.insert(host.to_string(), now);
                        if map.len() > 5000 {
                            map.retain(|_, t| now.duration_since(*t) < Duration::from_secs(600));
                        }
                        return;
                    }
                }
            };
            tokio::time::sleep(wait).await;
        }
    }

    pub async fn fetch(&self, req: NetRequest) -> Result<NetResponse, String> {
        let method = match req.method.as_deref().unwrap_or("GET").to_ascii_uppercase().as_str() {
            "GET" => reqwest::Method::GET,
            "HEAD" => reqwest::Method::HEAD,
            m => return Err(format!("Méthode refusée : {m}")),
        };
        let max_bytes = req.max_bytes.unwrap_or(DEFAULT_MAX_BYTES).clamp(1024, HARD_MAX_BYTES);
        let timeout = Duration::from_millis(req.timeout_ms.unwrap_or(DEFAULT_TIMEOUT_MS).clamp(1000, HARD_TIMEOUT_MS));
        let interval = Duration::from_millis(req.min_interval_ms.unwrap_or(1000).max(MIN_INTERVAL_MS));
        let mut headers = reqwest::header::HeaderMap::new();
        for (k, v) in &req.headers {
            let k = k.to_ascii_lowercase();
            if !ALLOWED_HEADERS.contains(&k.as_str()) {
                return Err(format!("En-tête refusé : {k}"));
            }
            let name = reqwest::header::HeaderName::from_bytes(k.as_bytes()).map_err(|e| e.to_string())?;
            let value = reqwest::header::HeaderValue::from_str(v).map_err(|e| e.to_string())?;
            headers.insert(name, value);
        }

        let started = Instant::now();
        let deadline = started + timeout;
        let mut url = check_url(&req.url)?;
        let mut redirects = Vec::new();
        let resp = loop {
            let host = url.host_str().unwrap_or_default().to_ascii_lowercase();
            self.pace(&host, interval).await;
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return Err("Délai dépassé.".into());
            }
            let resp = self
                .client
                .request(method.clone(), url.clone())
                .headers(headers.clone())
                .timeout(remaining)
                .send()
                .await
                .map_err(|e| describe_error(&e))?;
            if resp.status().is_redirection() {
                if let Some(loc) = resp.headers().get(reqwest::header::LOCATION).and_then(|v| v.to_str().ok()) {
                    if redirects.len() >= MAX_REDIRECTS {
                        return Err("Trop de redirections.".into());
                    }
                    let next = url.join(loc).map_err(|_| "Redirection invalide.".to_string())?;
                    url = check_url(next.as_str())?;
                    redirects.push(url.to_string());
                    continue;
                }
            }
            break resp;
        };

        let status = resp.status().as_u16();
        let mut out_headers = HashMap::new();
        for (k, v) in resp.headers().iter().take(80) {
            out_headers.insert(k.as_str().to_string(), String::from_utf8_lossy(v.as_bytes()).chars().take(2000).collect());
        }
        let content_type = out_headers.get("content-type").cloned().unwrap_or_default();
        let mut resp = resp;
        let mut buf: Vec<u8> = Vec::new();
        let mut truncated = false;
        if method != reqwest::Method::HEAD {
            loop {
                let remaining = deadline.saturating_duration_since(Instant::now());
                let chunk = tokio::time::timeout(remaining, resp.chunk())
                    .await
                    .map_err(|_| "Délai dépassé pendant la lecture.".to_string())?
                    .map_err(|e| describe_error(&e))?;
                match chunk {
                    Some(c) => {
                        let room = (max_bytes as usize).saturating_sub(buf.len());
                        if c.len() > room {
                            buf.extend_from_slice(&c[..room]);
                            truncated = true;
                            break;
                        }
                        buf.extend_from_slice(&c);
                    }
                    None => break,
                }
            }
        }
        Ok(NetResponse {
            status,
            url: url.to_string(),
            redirects,
            headers: out_headers,
            bytes: buf.len() as u64,
            body: decode_body(&buf, &content_type),
            truncated,
            elapsed_ms: started.elapsed().as_millis() as u64,
        })
    }
}

fn describe_error(e: &reqwest::Error) -> String {
    let mut msg = if e.is_timeout() {
        "Délai dépassé".to_string()
    } else if e.is_connect() {
        "Connexion impossible".to_string()
    } else {
        "Erreur réseau".to_string()
    };
    let mut src: Option<&dyn std::error::Error> = std::error::Error::source(e);
    let mut detail = String::new();
    while let Some(s) = src {
        detail = s.to_string();
        src = s.source();
    }
    if !detail.is_empty() {
        msg.push_str(" : ");
        msg.push_str(&detail.chars().take(300).collect::<String>());
    }
    msg
}

/// Décode le corps selon le jeu de caractères annoncé (en-tête, puis balise
/// `<meta charset>`), UTF-8 par défaut. Beaucoup de sites français anciens
/// sont encore en ISO-8859-1 / Windows-1252.
pub fn decode_body(bytes: &[u8], content_type: &str) -> String {
    let mut label = charset_in(content_type);
    if label.is_none() {
        let head = String::from_utf8_lossy(&bytes[..bytes.len().min(4096)]).to_ascii_lowercase();
        label = charset_in(&head);
    }
    let enc = label
        .and_then(|l| encoding_rs::Encoding::for_label(l.as_bytes()))
        .unwrap_or(encoding_rs::UTF_8);
    let (text, _, _) = enc.decode(bytes);
    text.into_owned()
}

fn charset_in(s: &str) -> Option<String> {
    let lower = s.to_ascii_lowercase();
    let i = lower.find("charset=")?;
    let rest = &lower[i + 8..];
    let rest = rest.trim_start_matches(['"', '\'', ' ']);
    let end = rest.find(|c: char| !(c.is_ascii_alphanumeric() || c == '-' || c == '_')).unwrap_or(rest.len());
    let label = &rest[..end];
    if label.is_empty() { None } else { Some(label.to_string()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classification_des_adresses() {
        for ip in ["127.0.0.1", "10.1.2.3", "192.168.1.1", "172.16.0.5", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fe80::1", "fd00::1", "::ffff:192.168.0.1"] {
            assert!(!ip_is_public(&ip.parse().unwrap()), "{ip} devrait être refusée");
        }
        for ip in ["8.8.8.8", "151.101.1.1", "2606:4700:4700::1111"] {
            assert!(ip_is_public(&ip.parse().unwrap()), "{ip} devrait être acceptée");
        }
    }

    #[test]
    fn controle_des_urls() {
        assert!(check_url("https://recherche-entreprises.api.gouv.fr/search?q=x").is_ok());
        assert!(check_url("http://exemple.fr/").is_ok());
        for bad in [
            "file:///etc/passwd",
            "ftp://exemple.fr",
            "http://localhost/",
            "http://127.0.0.1/",
            "http://[::1]/",
            "http://192.168.0.10/admin",
            "http://169.254.169.254/latest/meta-data",
            "https://user:pass@exemple.fr/",
            "https://exemple.fr:8080/",
            "http://intranet/",
            "http://imprimante.local/",
        ] {
            assert!(check_url(bad).is_err(), "{bad} devrait être refusée");
        }
    }

    #[test]
    fn decodage_des_jeux_de_caracteres() {
        let latin1 = b"<html><head><meta charset=\"iso-8859-1\"></head><body>Caf\xe9</body></html>";
        assert!(decode_body(latin1, "text/html").contains("Café"));
        assert!(decode_body("Été".as_bytes(), "text/html; charset=utf-8").contains("Été"));
        assert_eq!(decode_body(b"Caf\xe9", "text/plain; charset=windows-1252"), "Café");
    }

    #[test]
    fn refus_reseau_local_et_methodes() {
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        let net = Net::new().unwrap();
        rt.block_on(async {
            let r = net.fetch(NetRequest { url: "http://127.0.0.1/".into(), method: None, headers: HashMap::new(), max_bytes: None, timeout_ms: None, min_interval_ms: None }).await;
            assert!(r.unwrap_err().contains("réseau privé"));
            let r = net.fetch(NetRequest { url: "https://exemple.fr/".into(), method: Some("POST".into()), headers: HashMap::new(), max_bytes: None, timeout_ms: None, min_interval_ms: None }).await;
            assert!(r.unwrap_err().contains("Méthode refusée"));
            let mut h = HashMap::new();
            h.insert("Cookie".to_string(), "x=1".to_string());
            let r = net.fetch(NetRequest { url: "https://exemple.fr/".into(), method: None, headers: h, max_bytes: None, timeout_ms: None, min_interval_ms: None }).await;
            assert!(r.unwrap_err().contains("En-tête refusé"));
        });
    }

    #[test]
    fn cadence_par_hote() {
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        let net = Net::new().unwrap();
        rt.block_on(async {
            let t = Instant::now();
            net.pace("exemple.fr", Duration::from_millis(300)).await;
            net.pace("exemple.fr", Duration::from_millis(300)).await;
            net.pace("autre.fr", Duration::from_millis(300)).await;
            let e = t.elapsed();
            assert!(e >= Duration::from_millis(290) && e < Duration::from_millis(600), "{e:?}");
        });
    }

    /// Appel réel (réseau requis) : `cargo test -- --ignored appel_reel`.
    #[test]
    #[ignore]
    fn appel_reel() {
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        let net = Net::new().unwrap();
        rt.block_on(async {
            let r = net
                .fetch(NetRequest { url: "https://recherche-entreprises.api.gouv.fr/search?q=signal%20digital&per_page=1".into(), method: None, headers: HashMap::new(), max_bytes: None, timeout_ms: None, min_interval_ms: None })
                .await
                .unwrap();
            // 429 : l'annuaire limite les requêtes (adresse IP partagée des serveurs d'intégration) ;
            // la connexion TLS a bien abouti, c'est ce que ce test vérifie.
            assert!(r.status == 200 || r.status == 429, "code {} : {}", r.status, r.body);
            if r.status == 200 {
                assert!(r.body.contains("results"));
            }
        });
    }
}

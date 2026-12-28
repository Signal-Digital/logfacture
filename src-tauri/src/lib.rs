//! Signal Desk — cœur natif (Tauri).
//!
//! Expose à l'interface un ensemble restreint de commandes : accès SQLite
//! paramétré, fichiers confinés au dossier de données, sauvegardes et
//! conversion DOCX. Le seul accès réseau est celui de l'agent de prospection
//! (module `net`), désactivé tant que l'utilisateur ne l'a pas activé.

pub mod backup;
pub mod channel;
pub mod convert;
pub mod db;
pub mod files;
pub mod net;
pub mod services;
pub mod mailbox;

use base64::Engine;
use serde_json::{Map, Value as Json};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::Manager;

pub const DB_FILE: &str = "signal-desk.sqlite";

pub struct AppState {
    pub db: Mutex<db::Database>,
    pub data_dir: PathBuf,
    pub net: net::Net,
}

impl AppState {
    fn files_root(&self) -> PathBuf {
        self.data_dir.join(files::FILES_DIR)
    }
}

type CmdResult<T> = Result<T, String>;

fn b64() -> base64::engine::GeneralPurpose {
    base64::engine::general_purpose::STANDARD
}

#[derive(serde::Serialize)]
struct AppInfo {
    data_dir: String,
    files_dir: String,
    db_path: String,
    default_backup_dir: String,
    version: String,
    os: String,
    /// Canal de compilation : « developpement » ou « production ».
    channel: String,
    /// Commit de la compilation.
    commit: String,
    /// Identifiant de l'application (distinct entre développement et production).
    identifier: String,
}

#[tauri::command]
fn app_info(state: tauri::State<AppState>, app: tauri::AppHandle) -> AppInfo {
    let default_backup_dir = app
        .path()
        .document_dir()
        .map(|d| d.join(channel::DOCUMENTS_FOLDER).join("Sauvegardes"))
        .unwrap_or_else(|_| state.data_dir.join("sauvegardes"));
    AppInfo {
        data_dir: state.data_dir.to_string_lossy().into_owned(),
        files_dir: state.files_root().to_string_lossy().into_owned(),
        db_path: state.data_dir.join(DB_FILE).to_string_lossy().into_owned(),
        default_backup_dir: default_backup_dir.to_string_lossy().into_owned(),
        version: env!("CARGO_PKG_VERSION").into(),
        os: std::env::consts::OS.into(),
        channel: channel::NAME.into(),
        commit: channel::COMMIT.into(),
        identifier: app.config().identifier.clone(),
    }
}

/// Requête réseau contrôlée de l'agent de prospection (cf. `net.rs`).
#[tauri::command]
async fn net_fetch(state: tauri::State<'_, AppState>, req: net::NetRequest) -> CmdResult<net::NetResponse> {
    state.net.fetch(req).await
}

/// Mesure PageSpeed Insights avec la clé du trousseau (ajoutée ici, jamais
/// transmise à l'interface) ; sans clé enregistrée, requête gratuite sans clé.
#[tauri::command]
async fn pagespeed_fetch(state: tauri::State<'_, AppState>, mut req: net::NetRequest) -> CmdResult<net::NetResponse> {
    let Some(key) = services::secret_optional("pagespeed_api_key")? else {
        if !req.url.starts_with(services::PAGESPEED_PREFIX) { return Err("Adresse PageSpeed refusée.".into()); }
        return state.net.fetch(req).await;
    };
    req.url = services::pagespeed_url_with_key(&req.url, &key)?;
    let mut res = state.net.fetch(req).await.map_err(|e| services::redact_secret(&e, &key))?;
    res.url = services::redact_secret(&res.url, &key);
    res.redirects = res.redirects.iter().map(|r| services::redact_secret(r, &key)).collect();
    res.body = services::redact_secret(&res.body, &key);
    Ok(res)
}

/// Vérifie la présence exacte d'une valeur dans le trousseau (relecture directe, valeur jamais renvoyée).
#[tauri::command]
fn secret_verify(name: String, value: String) -> CmdResult<bool> {
    services::secret_verify(&name, &value)
}

#[tauri::command]
fn secret_set(name: String, value: String) -> CmdResult<()> {
    services::secret_set(&name, &value)
}

#[tauri::command]
fn secret_has(name: String) -> CmdResult<bool> {
    services::secret_has(&name)
}

#[tauri::command]
fn secret_delete(name: String) -> CmdResult<()> {
    services::secret_delete(&name)
}

/// Appel à l'API Claude ou à Google Places (clé ajoutée côté natif).
#[tauri::command]
async fn api_request(req: services::ApiRequest) -> CmdResult<services::ApiResponse> {
    services::api_request(req).await
}

/// Envoi d'un email validé par l'utilisateur via son serveur SMTP.
#[tauri::command]
async fn smtp_send(message: services::SmtpMessage) -> CmdResult<services::SendReport> {
    channel::ensure_mail_allowed("Envoi d'email")?;
    tauri::async_runtime::spawn_blocking(move || services::smtp_send(message)).await.map_err(|e| e.to_string())?
}

/// Requête DNS (MX, TXT, A) par le résolveur du système.
#[tauri::command]
async fn dns_lookup(name: String, rtype: String) -> CmdResult<mailbox::DnsAnswer> {
    mailbox::dns_lookup(&name, &rtype).await
}

/// Messages récents de la boîte de réception (lecture seule), mot de passe lu dans le trousseau.
#[tauri::command]
async fn inbox_fetch(query: mailbox::InboxQuery) -> CmdResult<Vec<mailbox::InboxMessage>> {
    channel::ensure_mail_allowed("Lecture de la boîte de réception")?;
    tauri::async_runtime::spawn_blocking(move || {
        let password = services::secret_value("smtp_password")?;
        mailbox::fetch_inbox(query, &password)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn db_select(state: tauri::State<AppState>, sql: String, params: Vec<Json>) -> CmdResult<Vec<Map<String, Json>>> {
    state.db.lock().map_err(|e| e.to_string())?.select(&sql, &params)
}

#[tauri::command]
fn db_execute(state: tauri::State<AppState>, sql: String, params: Vec<Json>) -> CmdResult<db::ExecResult> {
    state.db.lock().map_err(|e| e.to_string())?.execute(&sql, &params)
}

#[tauri::command]
fn db_batch(state: tauri::State<AppState>, sql: String) -> CmdResult<()> {
    state.db.lock().map_err(|e| e.to_string())?.execute_batch(&sql)
}

#[tauri::command]
fn file_write(state: tauri::State<AppState>, rel: String, data_b64: String) -> CmdResult<u64> {
    let data = b64().decode(data_b64).map_err(|e| e.to_string())?;
    files::write_file(&state.files_root(), &rel, &data)
}

#[tauri::command]
fn file_read(state: tauri::State<AppState>, rel: String) -> CmdResult<String> {
    Ok(b64().encode(files::read_file(&state.files_root(), &rel)?))
}

#[tauri::command]
fn file_exists(state: tauri::State<AppState>, rel: String) -> CmdResult<bool> {
    Ok(files::safe_join(&state.files_root(), &rel)?.exists())
}

#[tauri::command]
fn file_abs_path(state: tauri::State<AppState>, rel: String) -> CmdResult<String> {
    Ok(files::safe_join(&state.files_root(), &rel)?.to_string_lossy().into_owned())
}

/// Supprime un fichier géré. L'interface ne l'utilise que pour des fichiers
/// temporaires ou non rattachés à un document émis.
#[tauri::command]
fn file_delete(state: tauri::State<AppState>, rel: String) -> CmdResult<()> {
    let p = files::safe_join(&state.files_root(), &rel)?;
    if p.is_file() {
        std::fs::remove_file(p).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Lit un fichier choisi par l'utilisateur via la boîte de dialogue système.
#[tauri::command]
fn external_read(path: String) -> CmdResult<String> {
    let meta = std::fs::metadata(&path).map_err(|e| format!("Fichier inaccessible : {e}"))?;
    if meta.len() > 200 * 1024 * 1024 {
        return Err("Fichier trop volumineux (200 Mo maximum)".into());
    }
    Ok(b64().encode(std::fs::read(&path).map_err(|e| e.to_string())?))
}

/// Écrit un fichier à l'emplacement choisi par l'utilisateur (boîte « Enregistrer sous »,
/// qui demande elle-même confirmation avant de remplacer un fichier existant).
#[tauri::command]
fn external_write(path: String, data_b64: String) -> CmdResult<()> {
    let data = b64().decode(data_b64).map_err(|e| e.to_string())?;
    std::fs::write(&path, data).map_err(|e| format!("Enregistrement impossible : {e}"))
}

#[tauri::command]
fn backup_create(
    state: tauri::State<AppState>,
    dest_dir: String,
    passphrase: Option<String>,
    label: String,
) -> CmdResult<backup::BackupInfo> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    backup::create_backup(db.conn()?, &state.data_dir, Path::new(&dest_dir), passphrase.as_deref(), env!("CARGO_PKG_VERSION"), &label)
}

#[tauri::command]
fn backup_verify(state: tauri::State<AppState>, path: String, passphrase: Option<String>) -> backup::VerifyReport {
    backup::verify_backup(Path::new(&path), passphrase.as_deref(), &state.data_dir.join("tmp"))
}

#[tauri::command]
fn backup_list(dir: String) -> CmdResult<Vec<backup::BackupListItem>> {
    backup::list_backups(Path::new(&dir))
}

#[derive(serde::Serialize)]
struct RestoreResult {
    safety_backup: String,
    previous_data_dir: String,
}

#[tauri::command]
fn backup_restore(state: tauri::State<AppState>, path: String, passphrase: Option<String>) -> CmdResult<RestoreResult> {
    // Vérification préalable complète, avant toute modification.
    let report = backup::verify_backup(Path::new(&path), passphrase.as_deref(), &state.data_dir.join("tmp"));
    if !report.ok {
        return Err(format!("Sauvegarde invalide : {}", report.errors.join(" ; ")));
    }
    let mut db = state.db.lock().map_err(|e| e.to_string())?;
    // Sauvegarde de sécurité de l'état actuel.
    let safety = backup::create_backup(
        db.conn()?,
        &state.data_dir,
        &state.data_dir.join("sauvegardes-auto"),
        None,
        env!("CARGO_PKG_VERSION"),
        "avant-restauration",
    )?;
    db.close()?;
    let result = backup::restore_backup(Path::new(&path), passphrase.as_deref(), &state.data_dir, DB_FILE);
    let reopen = db.reopen();
    let previous = result?;
    reopen?;
    Ok(RestoreResult { safety_backup: safety.path, previous_data_dir: previous.to_string_lossy().into_owned() })
}

#[tauri::command]
fn converters_detect() -> convert::ConverterInfo {
    convert::detect()
}

#[tauri::command]
async fn docx_to_pdf(state: tauri::State<'_, AppState>, docx_b64: String) -> CmdResult<String> {
    let data = b64().decode(docx_b64).map_err(|e| e.to_string())?;
    let work = state.data_dir.join("tmp").join(format!("conv-{}", chrono::Local::now().format("%Y%m%d%H%M%S%f")));
    std::fs::create_dir_all(&work).map_err(|e| e.to_string())?;
    let input = work.join("document.docx");
    std::fs::write(&input, data).map_err(|e| e.to_string())?;
    let result = tauri::async_runtime::spawn_blocking(move || {
        let r = convert::docx_to_pdf(&input, &work);
        let _ = std::fs::remove_dir_all(&work);
        r
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(b64().encode(result?))
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            // Lot 0 : un binaire ne démarre qu'avec l'identifiant de son canal (développement ≠ production).
            channel::check_identifier(&app.config().identifier).map_err(std::io::Error::other)?;
            let data_dir = app.path().app_data_dir().expect("dossier de données introuvable");
            std::fs::create_dir_all(data_dir.join(files::FILES_DIR))?;
            let database = db::Database::open(data_dir.join(DB_FILE)).map_err(std::io::Error::other)?;
            let net = net::Net::new().map_err(std::io::Error::other)?;
            app.manage(AppState { db: Mutex::new(database), data_dir, net });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_info,
            db_select,
            db_execute,
            db_batch,
            file_write,
            file_read,
            file_exists,
            file_abs_path,
            file_delete,
            external_read,
            external_write,
            backup_create,
            backup_verify,
            backup_list,
            backup_restore,
            converters_detect,
            docx_to_pdf,
            net_fetch,
            secret_set,
            secret_has,
            secret_delete,
            secret_verify,
            pagespeed_fetch,
            api_request,
            smtp_send,
            dns_lookup,
            inbox_fetch,
        ])
        .run(tauri::generate_context!())
        .expect("erreur au lancement de Signal Desk");
}

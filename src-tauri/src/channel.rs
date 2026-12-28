//! Canal de compilation de Signal Desk (lot 0 de la V2).
//!
//! - **Développement** (par défaut sur la branche V2) : identifiant
//!   `fr.signaldigital.signaldesk.dev`, nom « Signal Desk Dev », dossier de
//!   données, trousseau et dossier de sauvegardes distincts de la production.
//!   Aucun email ne peut partir (SMTP refusé), la boîte de réception n'est
//!   jamais lue (IMAP refusé) et l'interface ne lance aucune tâche automatique.
//! - **Production** : uniquement avec la fonctionnalité Cargo `production`
//!   (bascule du lot 8, sur autorisation). Comportement identique à la 0.13.
//!
//! Au démarrage, l'identifiant de l'application doit correspondre au canal :
//! un binaire de développement ne peut donc jamais ouvrir les données, le
//! trousseau ou les sauvegardes de la production, et inversement.

/// Vrai seulement pour une compilation de production explicite.
pub const PRODUCTION: bool = cfg!(feature = "production");

/// Nom du canal, affiché dans l'interface.
pub const NAME: &str = if PRODUCTION { "production" } else { "developpement" };

/// Identifiant d'application attendu pour ce canal.
pub const IDENTIFIER: &str = if PRODUCTION { "fr.signaldigital.signaldesk" } else { "fr.signaldigital.signaldesk.dev" };

/// Dossier créé dans « Documents » pour les sauvegardes par défaut.
pub const DOCUMENTS_FOLDER: &str = if PRODUCTION { "Signal Desk" } else { "Signal Desk Dev" };

/// Commit de la compilation (renseigné par `build.rs`).
pub const COMMIT: &str = match option_env!("SIGNAL_DESK_COMMIT") {
    Some(c) => c,
    None => "inconnu",
};

/// Service du trousseau : dérivé de l'identifiant de l'application.
/// L'identifiant réel est vérifié au démarrage (`check_identifier`).
pub fn keyring_service() -> &'static str {
    IDENTIFIER
}

/// Refuse de démarrer si l'identifiant de l'application ne correspond pas au canal compilé.
pub fn check_identifier(app_identifier: &str) -> Result<(), String> {
    if app_identifier == IDENTIFIER {
        Ok(())
    } else {
        Err(format!(
            "Configuration incohérente : application « {app_identifier} » compilée pour le canal {NAME} (identifiant attendu « {IDENTIFIER} »). \
             Démarrage refusé pour protéger les données de production."
        ))
    }
}

/// Autorise ou non un envoi ou une lecture de messagerie réels.
/// En développement, la réponse est toujours un refus explicite.
pub fn ensure_mail_allowed(action: &str) -> Result<(), String> {
    if PRODUCTION {
        Ok(())
    } else {
        Err(format!(
            "{action} désactivé : version de développement isolée (Signal Desk Dev). Aucun email réel ne peut être envoyé ni lu depuis cet environnement."
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[cfg(not(feature = "production"))]
    fn canal_developpement_par_defaut() {
        // Les tests (et toute compilation sans `--features production`) sont en développement.
        assert!(!PRODUCTION);
        assert_eq!(NAME, "developpement");
        assert_eq!(IDENTIFIER, "fr.signaldigital.signaldesk.dev");
        assert_eq!(DOCUMENTS_FOLDER, "Signal Desk Dev");
    }

    #[test]
    #[cfg(not(feature = "production"))]
    fn trousseau_distinct_de_la_production() {
        assert_eq!(keyring_service(), "fr.signaldigital.signaldesk.dev");
        assert_ne!(keyring_service(), "fr.signaldigital.signaldesk");
    }

    #[test]
    #[cfg(not(feature = "production"))]
    fn identifiant_de_production_refuse_en_developpement() {
        assert!(check_identifier("fr.signaldigital.signaldesk.dev").is_ok());
        let e = check_identifier("fr.signaldigital.signaldesk").unwrap_err();
        assert!(e.contains("Démarrage refusé"));
    }

    #[test]
    #[cfg(not(feature = "production"))]
    fn envoi_et_lecture_refuses_en_developpement() {
        let e = ensure_mail_allowed("Envoi SMTP").unwrap_err();
        assert!(e.contains("Envoi SMTP désactivé"));
        assert!(ensure_mail_allowed("Lecture IMAP").is_err());
    }

    #[test]
    #[cfg(feature = "production")]
    fn canal_production_explicite() {
        assert!(PRODUCTION);
        assert_eq!(IDENTIFIER, "fr.signaldigital.signaldesk");
        assert!(check_identifier("fr.signaldigital.signaldesk.dev").is_err());
        assert!(ensure_mail_allowed("Envoi SMTP").is_ok());
    }
}

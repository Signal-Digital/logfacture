# Suivi du projet Signal Desk

Fichier de suivi des phases, des décisions et de l'état d'avancement.
Mis à jour à chaque étape pour permettre de reprendre le développement sans perte de contexte.

## Décisions d'architecture

| Sujet | Décision | Raison |
|---|---|---|
| Application desktop | Tauri 2 (Rust) + React 18 + TypeScript + Vite | Installateur Windows léger (WebView2), pas de Chromium embarqué, accès fichiers maîtrisé |
| Base de données | SQLite (rusqlite, `bundled`), mode WAL, `synchronous=FULL` | Locale, fiable, un seul fichier, sauvegarde cohérente via `VACUUM INTO` |
| Logique métier | TypeScript (`src/domain`), interface `Db` unique | Même code testé en Node (`node:sqlite`) et exécuté dans l'application (pilote Rust) |
| Montants | Centimes entiers, taux en points de base, quantités en millièmes, BigInt pour les produits | Aucune erreur d'arrondi des flottants |
| Immutabilité | Déclencheurs SQLite (factures émises, versions de devis, signatures, journal) | Protection même si un bug applicatif tentait une modification |
| PDF | pdf-lib + fontkit, police Liberation Sans (OFL) en sous-ensemble | Génération 100 % locale ; Inter abandonnée : glyphes perdus lors du sous-ensemble |
| Fonds importés | PDF intégré page par page (`embedPdf`), PNG/JPEG en image pleine page | Conserve logo, couleurs, formes, textes statiques du modèle d'origine |
| DOCX | Remplissage par docxtemplater ; conversion PDF par LibreOffice (gratuit) ou Word si installés | Aucune bibliothèque libre ne convertit fidèlement un DOCX en PDF seule |
| Sauvegardes | Archive `.sdbak` (ZIP + manifeste SHA-256), chiffrement AES-256-GCM optionnel (PBKDF2 600 000 it.) | Vérifiable, restaurable, jamais d'écrasement |
| Fichiers | Confinés au dossier de données, chemins relatifs validés côté Rust | Pas d'écriture arbitraire sur le disque depuis l'interface |

## Phases

- [x] Phase 1 — Environnement, architecture, socle Tauri/React, cœur Rust
- [x] Phase 2 — Schéma, migrations, déclencheurs de protection, paramètres
- [x] Phase 3 — Entreprises/prospects/clients, contacts, doublons, fusion, CSV, pipeline Kanban
- [x] Phase 4 — Activités, tâches, relances, rappels locaux, calendrier
- [x] Phase 5 — Catalogue, projets, modèles de projet
- [x] Phase 6 — Devis (versions, verrouillage), factures, acomptes, soldes, avoirs, paiements, numérotation
- [x] Phase 7 — Moteur PDF paginé, import PDF/image/DOCX, éditeur visuel
- [x] Phase 8 — Signatures (écran isolé, certificat), suivi des paiements, relances
- [x] Phase 9 — Contrats récurrents, rapports, emails
- [x] Phase 10 — Sauvegardes (chiffrées, vérifiées, restaurables), mot de passe, verrouillage
- [x] Phase 11 — 76 tests TS + 11 tests Rust, parcours UI Playwright, test natif Tauri/WebDriver
- [x] Phase 12 — Workflow d'installateur Windows, documentation

## Agent de prospection (à partir de la v0.5.0)

Voir docs/AGENT-PROSPECTION.md et docs/RGPD-PROSPECTION.md. Contraintes : aucun coût, validation humaine avant tout contact, aucune automatisation LinkedIn, CRM existant non modifié.

- [x] 0.5.0 — Fondations : `net.rs` (réseau filtré), migration v5 (tables indépendantes), réglages `prospecting`, opposition, conservation, journal réseau, écran « Agent de prospection »
- [x] 0.6.0 — Agent opérationnel : recherche SIRENE (département × secteur × tranche, filtres opposition / réseaux / associations / concurrents / doublons CRM), sites (OpenStreetMap + domaines vérifiés par SIREN), audit (~30 contrôles + PageSpeed), score /100, messages (email, relances, LinkedIn, appel), validation → CRM, envoi par l'utilisateur, relances planifiées, réponses, rendez-vous via iCal, rapport quotidien, tournée automatique à l'ouverture (migration v6)

## Simplification et motivation (v0.7.0)

- [x] Menu resserré (Aujourd'hui, Prospection, Ventes, Gestion) + « Plus » pour les rubriques moins fréquentes
- [x] Page « Aujourd'hui » : objectifs et progression, actions du jour, rendez-vous, statistiques 30 jours
- [x] Célébrations (objectif atteint, rendez-vous, devis signé), une seule fois, désactivables
- [x] Contrats et signatures : devis à signer + contrats de prestation (PDF importés), suivi, PDF signé verrouillé (migration v7)
- [x] Agent : 5 onglets (opposition RGPD et journal réseau sous Réglages)
- [x] v0.8.0 — Trame de contrat (texte relu par l'avocat, mot pour mot) : client, offre, abonnement récurrent (périodicité, durée, reconduction, préavis) ou paiement unique (acompte, délai), lignes de prestations et d'engagements modifiables, conditions particulières, aperçu PDF en direct, offres enregistrées, facturation récurrente créée à la signature (migration v8). Passages nouveaux signalés pour relecture (contractTemplate.ts, NOUVEAU_TEXTE)
- [x] v0.9.0 — Services connectés : trousseau du système (keyring), envoi SMTP (lettre), Google Places (téléphone, site, avis, effacement à 30 jours), messages rédigés par Claude (structured outputs, repli serveur, plafond mensuel, repli sur modèles intégrés), consommation consignée (migration v9). Non essayés avec de vraies clés (tests avec services simulés)
- [x] v0.10.0 — Ciblage précis (secteurs, rayon, mots exclus), audit offert en PDF, lecture des réponses IMAP (migration v10), vérification des adresses et diagnostic SPF/DKIM/DMARC, relances du jour en lot, tableau de bord micro-entrepreneur
- [ ] Signature à distance DocuSign (OAuth, envoi d'enveloppes, suivi, récupération du PDF signé et du certificat) : en attente de la documentation officielle (accès bloqué depuis l'environnement de développement) et d'un compte développeur DocuSign pour les essais

## Reprise du développement

Voir docs/RAPPORT.md (limites restantes et pistes). Commandes : `npm test`, `cargo test` (src-tauri), `npx tauri dev`.

## Journal

- Inter testée pour les PDF : le sous-ensemble produit par pdf-lib perd des glyphes (vérifié par rendu `pdftoppm`). Remplacée par Liberation Sans : PDF de 35 à 80 Ko au lieu de 850 Ko.
- Mode navigateur (sql.js en mémoire) conservé pour tester l'interface sans Windows ; signature ouverte dans le même onglet dans ce mode.
- Fenêtre de signature Tauri : routeur restreint à l'écran de signature (isolation du CRM).
- Test natif : binaire `cargo build` (devUrl) piloté par tauri-driver + WebKitWebDriver sous Xvfb.
- v0.5.0 : l'appel réseau réel n'a pas pu être exécuté dans l'environnement de développement (proxy coupant la connexion, curl compris). Il est exécuté sur Windows par le workflow GitHub Actions (`cargo test -- --ignored appel_reel`).
- v0.6.0 : essai réel de l'annuaire depuis l'environnement de développement — par défaut, l'annuaire renvoie d'abord les grands réseaux (hôtels, restauration rapide) : parcours par tranche d'effectif et exclusion des réseaux de plus de 3 établissements. Sur une page réelle, 15 entreprises sur 25 étaient opposées à la prospection (écartées). Sites et PageSpeed inaccessibles depuis cet environnement : vérifiés sur Windows par le workflow (tournée réelle de 5 entreprises, étape informative).

# Signal Desk 2.0 — Lot 0 : rapport de validation

Version : 2.0.0-alpha.1 · branche `v2/main` (créée depuis `a9ef5c9`) · 28/12/2026

Le lot 0 prépare le développement de la V2 sans toucher à la 0.13.1 en
production : isolation complète de la version de développement, versionnage,
jeu de données fictif, parcours de non-régression et contrôle d'accessibilité.
**Aucune fonctionnalité nouvelle, aucun changement du moteur de l'agent IA ni
de la facturation.**

---

## 1. Synthèse

| Exigence | État | Preuve |
|---|---|---|
| 0.13.1 en production préservée | ✅ | Branche de production `claude/focused-pascal-7du1tm` inchangée (`80dd8a1`) ; rien n'y a été poussé ni fusionné |
| Branche de développement indépendante | ✅ | `v2/main`, issue de `a9ef5c9` (décision D-1) |
| Base, identifiants, configuration et sauvegardes isolés | ✅ (code et tests) · ⏳ (installation réelle) | § 3 |
| Moteur de l'agent IA et de facturation non modifiés | ✅ | `git diff a9ef5c9 -- src/domain src/lib` : vide |
| Données fictives uniquement | ✅ | § 5, test « fictif uniquement » |
| Aucun envoi réel d'email depuis le développement | ✅ | Refus natif SMTP/IMAP (§ 3), services simulés dans tous les tests |
| Aucun nouvel abonnement payant | ✅ | Ajouts : Playwright et axe-core (outils de test libres, développement uniquement) |
| Compatibilité macOS et Windows | ✅ compilation et tests · ⏳ installation réelle | CI verte sur Windows et macOS, installateurs produits : voir § 11 |

Résultats locaux (conteneur Linux) :

| Suite | Résultat |
|---|---|
| `npm run typecheck` | ✅ sans erreur |
| `npm test` (Vitest) | ✅ **252 réussis**, 4 ignorés (233 existants + 19 nouveaux) — aucune assertion existante modifiée (AC-NR-01) |
| `cargo test --release` (développement) | ✅ **29 réussis**, 2 ignorés (23 existants + 6 nouveaux ; les 2 ignorés sont les tests réseau réels) |
| `cargo test --release --features production channel` | ✅ 1 réussi (`canal_production_explicite`) |
| `npm run test:e2e` (Playwright) | ✅ **15 réussis** : 4 parcours + 11 écrans axe-core |
| `vite build` | ✅ |

---

## 2. Branche et versionnage

- `v2/main` : branche de la V2. Aucune fusion vers la branche par défaut sans votre accord.
- Production : 0.13.2 et suivantes, **correctifs uniquement**, sur la branche de production.
- V2 : `2.0.0-alpha.n`. Lot 0 = **2.0.0-alpha.1** (`package.json`, `Cargo.toml`, `tauri.conf.json`).
  L'installateur Windows MSI exige une version numérique : `bundle.windows.wix.version = 2.0.0.1` (= alpha.1).
- L'interface affiche version et commit :
  - en développement, bandeau « Développement · 2.0.0-alpha.1 · <commit> » en haut de l'écran ;
  - Réglages → À propos : « Signal Desk 2.0.0-alpha.1 · commit <commit> · version de développement (aucun envoi réel) ».
  Le commit est injecté à la compilation (`build.rs` côté natif, `vite.config.ts` côté interface).

---

## 3. Isolation de la version de développement (AC-NR-05, AC-NR-06)

| Élément | Production (0.13) | Développement (V2) |
|---|---|---|
| Nom de l'application | Signal Desk | **Signal Desk Dev** |
| Identifiant | `fr.signaldigital.signaldesk` | **`fr.signaldigital.signaldesk.dev`** |
| Dossier de données (base SQLite, fichiers) | dossier de l'identifiant de production | **dossier distinct** (dérivé de l'identifiant) |
| Trousseau (mots de passe SMTP, clés API) | service `fr.signaldigital.signaldesk` | **service `fr.signaldigital.signaldesk.dev`** |
| Sauvegardes par défaut | Documents/Signal Desk/Sauvegardes | **Documents/Signal Desk Dev/Sauvegardes** |
| Icône | logo | **logo + bandeau orange « DEV »** (`src-tauri/icons-dev/`) |
| Envoi SMTP | possible (après vos validations) | **refusé par le cœur natif** |
| Lecture IMAP et copie dans « Envoyés » | possible | **refusées par le cœur natif** |
| Tâches automatiques (tournée de l'agent, lecture de la boîte, récurrences, sauvegardes auto, rappels) | actives selon vos réglages | **désactivées** |

Mécanisme :

- Le canal est fixé **à la compilation** (`src-tauri/src/channel.rs`). Sans l'option `--features production`, toute compilation est « développement ». C'est le cas des installateurs produits par la CI sur `v2/main`.
- Au démarrage, l'application **refuse de s'ouvrir** si son identifiant ne correspond pas à son canal. Un binaire de développement ne peut donc pas ouvrir les données ni le trousseau de la production.
- `smtp_send`, `inbox_fetch` et la copie dans « Envoyés » commencent par un refus explicite : « Envoi d'email désactivé : version de développement isolée (Signal Desk Dev). Aucun email réel… ». Le refus a lieu avant toute connexion.
- La configuration de production (identifiant, nom, icônes) est prête dans `src-tauri/tauri.prod.conf.json`. Elle ne servira qu'à la mise en production de la V2 (lot 8), avec `--features production`.

Tests nommés :

- Rust : `canal_developpement_par_defaut`, `trousseau_distinct_de_la_production`, `identifiant_de_production_refuse_en_developpement`, `envoi_et_lecture_refuses_en_developpement`, `envoi_refuse_en_developpement_sans_connexion`, `imap_refuse_en_developpement_sans_connexion`, et `canal_production_explicite` (avec `--features production`).
- Vitest : « aucune tâche automatique dans la version de développement », « version et commit affichés en développement uniquement ».

---

## 4. Parcours de référence (Playwright, interface 0.13)

Mode démonstration navigateur (base en mémoire), horloge fixée au mercredi 23/12/2026 à 10 h, jeu de données fictif.

- Toute requête hors du serveur local est bloquée.
- Quand un parcours a besoin d'envoyer, il utilise des **services simulés** (`tests/fakeServices.ts`) qui enregistrent les messages sans ouvrir de connexion.

| Parcours | Ce qui est vérifié |
|---|---|
| « devis → facture → paiement » | Devis accepté → Facturer → brouillon → Émettre (numéro F-2026-xxxx) → Enregistrer un paiement → facture **payée**, solde 0. Toute modification de la facture émise est refusée par la base |
| « validation d’un prospect et de son premier email (pilote), puis envoi simulé » | Sans validation, Envoyer est désactivé. Ensuite : Valider (campagne pilote) → Valider et ajouter au CRM → Approuver ce premier email → Envoyer. **Exactement 1** message simulé, 0 avant l'approbation |
| « suspension globale ⇒ aucun envoi » | Prospect validé et email approuvé, mais suspension active : alerte affichée, envoi refusé (« suspendu »), **0** message |
| « réponse → rendez-vous » | Rendez-vous pris → activité RDV créée, fiche en statut « rdv », issue enregistrée |
| « sauvegarde → restauration » | Hors navigateur : la sauvegarde est une fonction native. Couvert par les tests Rust `backup_verify_restore_full_cycle` (données identiques après restauration) et `encrypted_backup_requires_passphrase_and_detects_tampering`, ainsi que par le test de migration avec sauvegarde préalable |

Démonstration (à lancer sur votre Mac, sans risque) : `npm ci`, puis `npm run test:e2e`. Pour voir les écrans : `npx playwright test -c e2e/playwright.config.ts --headed`.

---

## 5. Jeu de données de référence (fictif)

Fichier `tests/fixtures/reference-dataset.ts`. Il passe uniquement par les fonctions métier existantes.

- 3 entreprises « Exemple » (adresses en `.exemple`, SIREN `99999999x`) :
  - un devis accepté prêt à facturer ;
  - un devis envoyé ;
  - une facture émise et partiellement payée.
- Les 2 campagnes pilotes et leurs 20 prospects fictifs existants (`tests/fixtures/pilot.ts`, SIREN `9000000xx`).
- Envois suspendus (valeur par défaut).

**Aucune copie de la base réelle.** Le test « fictif uniquement » vérifie les noms, adresses et SIREN de chaque fiche. Il échoue si une donnée non marquée « Exemple » y entre.

---

## 6. Protections couvertes par des tests nommés (AC-NR-07)

Le registre `tests/protections-registry.test.ts` échoue si l'un de ces tests est renommé ou supprimé.

| Protection | Tests nommés |
|---|---|
| Suspension globale | « suspension par défaut : aucun envoi, ni relance dans la file » · « suspension globale maintenue par défaut » · parcours « suspension globale ⇒ aucun envoi » |
| Plafonds 20 / 40, week-end, espacement | **nouveau** « 21e premier contact refusé, puis 41e envoi du jour refusé (relances comprises) » · « dépassement du plafond : nouveaux contacts puis total quotidien ; week-end » · « espacement des envois » · « plafond global commun à toutes les campagnes » · « relances dues prioritaires… » |
| Validation humaine | « validation manuelle : ni prospect non validé, ni premier email non approuvé ne partent » · « envoi SMTP : prêt seulement si configuré, prospect validé exigé… » · parcours pilote |
| Validateur d'affirmations | « affirmations non étayées, chiffres inventés… » · « message modifié à la main : nouvelle vérification… » · « référence citée sans validation : refusée… » |
| Dédoublonnage | « doublons sur 90 jours… » · « opposition, doublon au moment de la validation… » |
| Vérification IMAP avant relance | « réponse reçue avant la relance… » · « échec de la synchronisation IMAP… : relance bloquée » |
| Arrêt des relances | « toute réponse interrompt les relances… » · « synchronisation : STOP appliqué, relances suspendues… » · parcours « réponse → rendez-vous » |
| Registre des oppositions | « listes d’opposition préservées… » · « une opposition n'est jamais levée automatiquement… » · « opposition RGPD… » |
| Journal réseau | « aucune requête réseau tant que l’agent est désactivé ; chaque requête est journalisée » |
| Budget IA | « IA : requête conforme (modèle, format JSON, effort, repli), coût, plafond » |
| Secrets | Rust `secrets_limites_a_une_liste`, `requetes_vers_hotes_fixes_uniquement`, `trousseau_distinct_de_la_production` |
| Facture émise immuable (AC-NR-10) | « une facture émise ne peut être ni supprimée, ni renumérotée, ni modifiée » · « facture depuis un devis accepté, numérotation chronologique sans doublon » · parcours « devis → facture → paiement » |
| Sauvegarde → restauration | Rust `backup_verify_restore_full_cycle`, `encrypted_backup_requires_passphrase_and_detects_tampering` · « base en version 11 avec données : sauvegarde demandée avant… » |
| Isolation du développement | voir § 3 |

---

## 7. Accessibilité (axe-core)

11 écrans contrôlés selon WCAG 2.1 A/AA :

- tableau de bord ;
- entreprises ;
- pipeline ;
- devis (liste et détail) ;
- factures (liste et détail) ;
- paiements ;
- campagne pilote ;
- fiche prospect ;
- réglages.

**Seuil d'échec :** toute violation « critique » ou « sérieuse » **nouvelle** par rapport à la référence mesurée sur la 0.13 (`e2e/a11y-baseline.json`). Le seuil a été éprouvé : une référence abaissée d'un élément fait bien échouer le test.

État mesuré de la 0.13, à résorber pendant les lots suivants, sans régression possible d'ici là :

| Règle | Écrans concernés |
|---|---|
| Contraste insuffisant (`color-contrast`) | De 3 à 17 éléments selon l'écran |
| Nom visible différent du nom accessible (`label-content-name-mismatch`) | 2 éléments, communs à tous les écrans |
| Champs sans libellé (`label`) | 16 dans les réglages |
| Liste de définitions mal formée (`definition-list`) | 1 sur la fiche prospect |

---

## 8. Intégration continue

`.github/workflows/windows.yml` sur `v2/main` :

- **Nouveau** travail `parcours-e2e` (Linux) : installation de Chromium, puis `npm run test:e2e`. Il produit un rapport en cas d'échec.
- `build-windows` et `build-macos` : vérification des types, Vitest, tests Rust, puis installateurs.
  - Les installateurs sont **Signal Desk Dev**, publiés sous les noms `SignalDeskDev-Windows-2.0.0-alpha.1` et `SignalDeskDev-macOS-2.0.0-alpha.1`.
  - On peut les installer à côté de la 0.13 sans la toucher (identifiant, données et trousseau distincts).
- Le travail Windows conserve les tests de **sources réelles en lecture seule** déjà présents (annuaire officiel, OpenStreetMap, DNS). Aucun envoi ni lecture de boîte n'y a lieu.

Le résultat du premier passage de la CI est consigné en § 11.

---

## 9. Modifications du code de l'application

| Fichier | Modification |
|---|---|
| `src-tauri/src/channel.rs` (nouveau) | Canal de compilation, identifiant, trousseau, refus SMTP/IMAP en développement |
| `src-tauri/src/services.rs` | Service du trousseau dérivé du canal (auparavant écrit en dur) ; refus SMTP en développement |
| `src-tauri/src/mailbox.rs` | Refus IMAP et copie « Envoyés » en développement |
| `src-tauri/src/lib.rs` | Vérification de l'identifiant au démarrage ; `app_info` enrichi (canal, commit, identifiant) ; dossier de sauvegarde du canal |
| `src-tauri/build.rs`, `Cargo.toml`, `tauri.conf.json`, `tauri.prod.conf.json`, `icons-dev/` | Commit, version, option `production`, identité « Signal Desk Dev » |
| `src/platform/channel.ts` (nouveau), `types.ts`, `browser.ts` | Canal, version et commit |
| `src/ui/Root.tsx` | Tâches automatiques désactivées en développement. En mode démonstration seulement : point d'injection du jeu de données de test |
| `src/ui/Layout.tsx`, `src/ui/pages/Settings.tsx` | Bandeau « Développement · version · commit » ; version et commit dans À propos |
| `vite.config.ts`, `src/env.d.ts`, `tsconfig.json`, `package.json` | Version et commit injectés ; scripts et outils de test |

**Non modifiés :**

- `src/domain/**`, dont tout `src/domain/prospecting/**` (agent IA, garde-fous) et la facturation (devis, factures, paiements, contrats) ;
- `src/lib/**`, dont les migrations et les déclencheurs d'immuabilité ;
- les tests existants.

---

## 10. Non vérifié, écarts et observations

**Non vérifié dans ce lot (à confirmer sur vos machines) :**

1. Installation réelle de « Signal Desk Dev » sur macOS et Windows à côté de la 0.13. Le code et les tests prouvent l'isolation ; l'installation n'a pas été faite sur un poste réel.
2. Trousseau macOS et Gestionnaire d'identification Windows réels : entrées distinctes attendues. Seule la valeur du nom de service est testée.
3. Affichage du bandeau « Développement » dans l'application de bureau : vérifié par test unitaire, pas visuellement.

**Écarts constatés dans la 0.13 (non corrigés, le lot 0 ne modifie pas l'agent) :**

- **AC-NR-08 « hors horaires »** : la 0.13 refuse les envois le **week-end** (testé), mais n'a **pas de plage horaire** en semaine. Ajouter une plage changerait le moteur d'envoi : **décision à prendre** pour un lot ultérieur.
- Sur la fiche prospect d'une campagne pilote, les cartes « Appel » et « LinkedIn » affichent aussi un bouton intitulé « Approuver ce premier email ». Son libellé prête à confusion. À traiter dans le lot Prospection.
- Les 20 prospects fictifs du pilote (fixture existante) ont des adresses fictives chez de grands fournisseurs (ex. `exemple.piscines@…`). Elles ne sont jamais utilisées pour un envoi réel : services simulés, et refus natif en développement.
- En mode démonstration de développement, le mode strict de React initialise deux bases en mémoire. Sans effet pour l'utilisateur ; les tests visent la base affichée.

---

## 11. Résultat de la CI

Exécution GitHub Actions n° 52266846380 sur `3c31cdc` : **succès** sur les trois travaux.

| Travail | Résultat |
|---|---|
| `parcours-e2e` (Linux) | ✅ 4 parcours et 11 écrans axe-core |
| `build-windows` | ✅ types, Vitest, tests Rust (dont réseau réel en lecture seule), installateurs MSI et NSIS en **2.0.0-alpha.1** |
| `build-macos` | ✅ types, Vitest, tests Rust, DMG universel (puces Apple et Intel) |

Installateurs publiés (téléchargeables depuis l'exécution) :

- `SignalDeskDev-Windows-2.0.0-alpha.1` (13,9 Mo) ;
- `SignalDeskDev-macOS-2.0.0-alpha.1` (14,4 Mo).

Le tout premier passage (`7c0abf4`) avait échoué avant de démarrer : le titre du workflow contenait « : » sans guillemets, ce qui rend le YAML invalide. Corrigé dans `3c31cdc`.

---

## 12. Validation demandée

Le lot 0 est prêt pour votre validation écrite (AC-LOT-01 à 03). Le lot 1 ne commencera qu'après votre accord.

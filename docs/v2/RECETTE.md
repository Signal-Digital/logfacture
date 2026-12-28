# Signal Desk 2.0 — résultats des tests et anomalies restantes

Version `2.0.0-alpha.1`, canal de développement, branche `v2/main`.
Toutes les données de test sont fictives (adresses en `.invalid`). Aucun email
n'a été envoyé, aucune base réelle n'a été utilisée.

## Résultats des tests automatiques (28/12/2026)

| Contrôle | Résultat |
|---|---|
| TypeScript (`tsc --noEmit`) | aucune erreur |
| Tests unitaires et d'intégration (`vitest`) | 387 réussis, 4 ignorés (déjà ignorés en 0.13), 0 échec |
| Parcours navigateur et accessibilité (`playwright`, thèmes clair et sombre) | 121 réussis, 0 échec |
| Rust (`cargo test --release`) | 30 réussis, 2 ignorés (appels réseau réels : DNS et HTTP) |
| Compilation de bureau (`cargo build --release`) | réussie |
| CI GitHub (Windows, macOS universel, parcours e2e) | voir l'exécution liée au dernier commit de `v2/main` |

L'accessibilité est vérifiée avec axe-core (WCAG 2.1 A et AA) : zéro violation
critique ou sérieuse sur les écrans couverts, dans les deux thèmes.

### Retour arrière vers 0.13.1, testé sur base fictive

- **Toutes les migrations 2.0 (15, 17, 19, 20, 22) sont additives.**
  `tests/v2-lot8-rollback.test.ts` le vérifie à chaque exécution des tests.
  - Un essai volontaire avec un `UPDATE` et un `RENAME` a bien fait échouer le test.
- **La 0.13.1 ouvre, lit et écrit une base migrée en schéma 22**, avec son code exact (commit 80dd8a1).
- **La 2.0 rouvre ensuite cette base** : les données des deux versions sont intactes.
- Détail dans `RETOUR_ARRIERE.md`.

### Instabilités observées

- **`a11y-lot3a` (Accueil, thème clair), corrigé.**
  - Le test échouait à chaque démarrage à froid du serveur de développement, en CI comme en local.
  - Cause : le test revenait à l'Accueil pendant que la page Messagerie se chargeait encore. L'Accueil, resté affiché, ne relisait pas les données injectées par le test.
  - Le test attend désormais l'affichage de la Messagerie. Il réussit 3 fois sur 3 à froid, contre 3 échecs sur 3 avant.
  - Il ne s'agissait pas d'un défaut de l'application.
- **Ancien écran `devis-detail`, thème sombre (`a11y.spec`) : non reproduit.**
  - Un échec isolé a été signalé par deux lots.
  - Le test passe ensuite à chaque nouvelle exécution.
  - Cause non établie.

## Tests qui demandent une intervention physique (non réalisés, donc non validés)

| Critère | Ce qu'il faut faire |
|---|---|
| AC-SS-08, AC-SS-11 | Partager l'écran dans Meet, Teams et Zoom, puis vérifier que seule la fenêtre publique est vue par le prospect. |
| AC-SS-12 | Protection contre la capture (`setContentProtected`) sur macOS et Windows : l'interface l'affiche « non vérifiée » tant que ce n'est pas fait. |
| AC-SS-35, AC-SS-37 | Débrancher le second écran pendant une présentation : le présentateur bascule et les notes ne s'affichent jamais sur l'écran restant. |
| AC-SS-40 | Présentation réelle de bout en bout avec deux écrans physiques. |
| Lot 2 | Trousseau réel macOS et Windows, avec une vraie clé PageSpeed. |
| Lot 4 | Reprise de Sales Studio après une fermeture forcée de l'application de bureau. |
| Lots 3b et 6, AC-LOT-01 | Recette manuelle complète sur macOS et Windows. |
| Migration réelle | Interdite sans votre autorisation (voir `MIGRATION.md`). |

## Anomalies et écarts restants

### Fonctions non réalisées

- **Prospection (lot 2)** :
  - AC-PRO-08 : la fiche client n'affiche pas les données de la piste d'origine.
  - La zone « rayon » ne se modifie que dans l'ancienne interface.
  - La palette de recherche affiche encore l'ancien score.
- **Messagerie (lot 3a)** :
  - colonnes non redimensionnables ;
  - pas de menus Modèles ni Signature dans le compositeur ;
  - l'audit n'est pas joint en pièce jointe ;
  - l'annulation de « traitée » se fait par « Rouvrir ».
- **Opportunités et Clients (lot 3b)** :
  - AC-OPP-10 : pas de passage des 12 étapes 0.13 aux 7 étapes cibles, car ce serait une modification de données ;
  - pas d'action « Ne plus contacter » depuis la fiche ;
  - import, export CSV et doublons restent dans l'ancienne interface ;
  - pas d'abonnement proposé au gain ;
  - l'ancienne fenêtre « Félicitations » s'affiche toujours.
- **Sales Studio (lot 4)** :
  - AC-SS-01 depuis la **fiche entreprise** : l'accès existe depuis la fiche opportunité seulement ;
  - AC-SS-28 : pas de brouillon récapitulatif dans la Messagerie, seulement un texte à copier.
- **Projets (lot 6)** :
  - AC-PRJ-03 : pas de proposition de maintenance ;
  - pas de vue « Charge » ni de raccourci T ;
  - pas de glisser-déposer entre colonnes ;
  - les fichiers joints restent dans l'ancienne fiche.
- **Paramètres et parcours (lot 1)** :
  - AC-PAR-05 non réalisé ;
  - `Layout.tsx` n'est plus utilisé (fichier conservé).

### Comportements hérités de la 0.13, conservés tels quels

- Pas de plage horaire en jours ouvrés pour l'agent.
- Libellé « Approuver ce premier email » sur les cartes Appel et LinkedIn.
- L'ancien onglet Réglages de l'agent permet toujours de monter le plafond de nouveaux contacts jusqu'à 200.

### Points réglementaires à faire vérifier (lot 7)

- **Facturation électronique** : calendrier à confirmer, et profil Factur-X non validé par un outil officiel.
- **Reprises des moteurs existants** : mentions obligatoires, pénalités de retard et plafond légal des paiements en espèces, ce dernier étant seulement signalé « à vérifier ».
- **Préréglages annuels** : seuils micro, franchise de TVA et taux de cotisations, présentés « à vérifier chaque année ».
- **Résultat indicatif** : mention « ne remplace pas un expert-comptable ».

### Choix à arbitrer

- **URSSAF dans les priorités de l'Accueil** : l'échéance n'y figure que si le type d'activité (BNC ou BIC) est renseigné ; à défaut, elle apparaît seulement dans les alertes.
- **Création automatique d'opportunités** : désactivée par défaut en 2.0 (AC-OPP-01) et réactivable dans les réglages. Les opportunités automatiques existantes sont conservées.

## Protections vérifiées

- **Moteur de l'agent (lot 2)** : seulement deux gardes additives.
  - La recherche générale n'a pas lieu quand des campagnes existent, sauf réglage explicite.
  - La clé PageSpeed est lue dans le trousseau, côté natif.
  - Plafonds, registre d'opposition, validation humaine et refus d'envoi par défaut sont inchangés, et testés.
- **Statut des prospects (lot 3b)** : une seule garde. Elle empêche la création automatique d'opportunités et ne touche ni l'envoi ni les protections.
- **Moteurs de facturation, de devis et de sauvegarde** : non modifiés. Les nouveaux écrans les appellent.
- **Canal de développement** :
  - SMTP et IMAP refusés ;
  - identifiant, données, trousseau et sauvegardes séparés de la production.

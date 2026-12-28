# Signal Desk 2.0 — résultats des tests et anomalies restantes

Version `2.0.0-alpha.1`, canal de développement, branche `v2/main`.
Toutes les données de test sont fictives (adresses en `.invalid`). Aucun email
n'a été envoyé, aucune base réelle n'a été utilisée.

## Résultats des tests automatiques (28/12/2026)

| Contrôle | Résultat |
|---|---|
| TypeScript (`tsc --noEmit`) | aucune erreur |
| Tests unitaires et d'intégration (`vitest`) | 414 réussis, 4 ignorés (déjà ignorés en 0.13), 0 échec |
| Parcours navigateur et accessibilité (`playwright`, thèmes clair et sombre) | 130 réussis, 0 échec (après correction du test Sales Studio, voir ci-dessous) |
| Rust (`cargo test --release`) | 30 réussis, 2 ignorés (appels réseau réels : DNS et HTTP) |
| Compilation de bureau (`cargo build --release`) | réussie |
| CI GitHub, parcours e2e et installateur Windows | réussis sur `v2/main` |
| CI GitHub, installateur macOS universel | produit par la CI (artefact `SignalDeskDev-macOS-2.0.0-alpha.1`) ; voir le dernier commit de `v2/main` |

L'accessibilité est vérifiée avec axe-core (WCAG 2.1 A et AA) : zéro violation
critique ou sérieuse sur les écrans couverts, dans les deux thèmes.

## Recette Mac du 28/12/2026 (version testée 990a41e) : corrections

Chaque anomalie est corrigée **et** couverte par un test automatique ; la
vérification sur le Mac reste à faire (`VERIFICATIONS_RESTANTES.md`).

| Anomalie | Correction | Test |
|---|---|---|
| P0.1 TVA en franchise | Lignes forcées à 0 % en franchise dans l'offre, la vue client, les brouillons de devis et de factures (avoirs exclus) ; anciens brouillons corrigés à l'enregistrement ; documents finalisés inchangés ; finalisation bloquée si régime inconnu ou taux incompatible | `v2-recette-tva` (franchise 1 800 / 540 / 1 260 / 828 / 2 628 ; assujetti 2 160 / 648 / 1 512), `billing` |
| P1.1 Département inutilisable | Liste déroulante des 101 départements avec leur nom, puces retirables | e2e `v2-recette-mac` |
| P1.2 Heure de rendez-vous | Heure, mode, durée, lieu ou lien ; l'heure modifiée dans le Sales Studio met à jour le rendez-vous de l'agenda | `v2-recette-studio`, e2e `v2-recette-mac` |
| P1.3 Montant, rendez-vous, doublon | Montant proposé demandé avant la clôture ; rendez-vous futur jamais clôturé ; journal écrit une seule fois ; double clic neutralisé | `v2-recette-studio`, e2e `v2-lot4` |
| P1.4 « Proposition envoyée » | État commercial distinct : offre préparée, présentée, devis préparé (brouillon, non envoyé), envoyé, accepté, refusé | `v2-recette-studio` |
| P1.5 Contact non rattaché | Contact unique rattaché automatiquement ; plusieurs contacts : choix explicite, jamais arbitraire ; bouton « Rattacher un contact » | `v2-recette-studio` |
| P1.6 Diapositives vides | Pré-remplissage des seuls champs génériques à partir des réponses et de l'offre (jamais inventé) ; diapositives incomplètes signalées avant de présenter, masquables | `v2-recette-studio` |
| P1.7 Abonnement absent de l'aperçu | Conditions particulières affichées dans l'aperçu du Sales Studio et la fiche devis (instantané figé = PDF) ; devis accepté : proposition « Créer le contrat d'abonnement… », rien sans clic, facturation automatique désactivée | `v2-recette-tva` (parcours devis → client → projet → contrat → facture → paiement → finances) |
| P1.8 Plafond 77 700 € | 83 600 € (services) et 203 100 € (vente) pour 2026-2028 ; ancien plafond remplacé à l'affichage sans réécrire vos réglages | `v2-recette-tva` ; sources : `REGLEMENTAIRE.md` |
| P2 | Bouton « Continuer vers la présentation » ; mois en toutes lettres (liste au lieu du champ « mois » absent de WebKit) ; colonnes du devis ; texte de « Recherche générale » qui suit la case ; entonnoir lisible sur MacBook | e2e `v2-recette-mac` (mois) ; autres points : contrôle visuel |

### Lot 5 — Présentation : état critère par critère

| Critère | État |
|---|---|
| AC-SS-05 Éditeur, 12 blocs, ajout, suppression, duplication, ordre | fait, testé [U] [P] |
| AC-SS-06 Réalisations vérifiées exclues sans réalisation vérifiée | fait, testé [U] [P] |
| AC-SS-07 Suggestion IA marquée, sourcée, validée, intégrée après acceptation | fait, testé [U] [P] avec IA simulée ; **jamais testé avec la vraie API Claude** |
| AC-SS-08 Fenêtres publique et présentateur distinctes | fait (fenêtre Tauri dédiée, capacité limitée aux événements) ; testé en navigateur [P], **non vérifié sur ordinateur [M]** |
| AC-SS-09 Notes jamais transmises à la fenêtre publique | testé [U] [P] (DOM et messages reçus) ; [M] non fait |
| AC-SS-10 Clavier synchronisé dans les deux fenêtres | testé [P] ; [M] non fait |
| AC-SS-11 Présentateur : courante, suivante, notes, minuteur | fait, testé [P] ; [M] non fait |
| AC-SS-12 Partage dans Meet, Teams, Zoom (macOS, Windows) | **non vérifié** : demande votre intervention |
| AC-SS-13 Import PDF, export PDF sans notes | fait, testé [U] [P] |
| AC-SS-14 Instantané SHA-256 non modifiable à la première projection | fait, testé [U] |
| AC-SS-31 Reprise à la même diapositive | fait, testé [P] (navigateur) ; fermeture forcée de l'application de bureau **non vérifiée** |
| AC-SS-33 Hors ligne : images locales, aucune requête réseau | contrôle hors ligne et journal réseau vide testés [P] ; mode avion réel **non vérifié** |
| AC-SS-34 Mode un écran : aucune note dans le DOM, par défaut avec un seul écran | fait, testé [U] [P] |
| AC-SS-35 Protection inopérante : avertissement bloquant, mode sécurisé par défaut | fait, testé [P] ; constat réel dans Meet, Teams, Zoom **non vérifié** |
| AC-SS-36 Projection non modifiable : version, empreinte, diapositives horodatées, mode, offre montrée | fait, testé [U] |
| AC-SS-37 Écran débranché : bascule en mode sécurisé | implémenté (surveillance des écrans toutes les 2 s, Tauri) ; **non vérifié** physiquement |
| AC-SS-40 Protection « non vérifiée » tant que non prouvée | fait ; constat manuel enregistrable par ordinateur |
| AC-SS-41 Perte de synchronisation signalée avec « Rétablir », « Écran noir », « Mode un écran sécurisé » | fait (seuil 8 s) ; **non vérifié** physiquement |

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
| AC-SS-08, 10, 11 | Présentation réelle avec deux écrans physiques sur macOS et Windows : fenêtres distinctes, clavier synchronisé, présentateur complet. |
| AC-SS-12, 35, 40 | Partager l'écran entier dans Meet, Teams et Zoom, puis noter dans l'éditeur (Mode… › Protection contre la capture…) si la fenêtre présentateur apparaît chez le participant. Tant que ce n'est pas fait, l'interface affiche « non vérifiée ». |
| AC-SS-37, 41 | Débrancher le second écran, puis fermer la fenêtre publique pendant une présentation : bascule en mode sécurisé, alerte de synchronisation, aucune note visible. |
| AC-SS-33 | Présenter en mode avion avec un support contenant des images importées. |
| AC-SS-31 | Fermeture forcée de l'application pendant une découverte puis une projection, puis reprise. |
| AC-SS-07 | Une suggestion avec la vraie API Claude (clé dans le trousseau, IA activée). |
| Lot 2 | Trousseau réel macOS et Windows, avec une vraie clé PageSpeed. |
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
  - l'audit n'est pas joint en pièce jointe ;
  - l'annulation de « traitée » se fait par « Rouvrir ».
- **Opportunités et Clients (lot 3b)** :
  - AC-OPP-10 : les 7 étapes sont affichées par regroupement, sans modifier les étapes enregistrées. Renommer réellement les étapes reste une décision de votre part (correspondance proposée dans `PIPELINE_7_ETAPES.md`) ;
  - import, export CSV et doublons restent dans l'ancienne interface ;
  - pas d'abonnement proposé au gain ;
  - l'ancienne fenêtre « Félicitations » s'affiche toujours.
- **Sales Studio (lot 4)** :
  - AC-SS-28 : pas de brouillon récapitulatif dans la Messagerie, seulement un texte à copier.
- **Projets (lot 6)**, reporté à une mise à jour ultérieure (accord du 28/12/2026) :
  - AC-PRJ-03 : pas de proposition de maintenance ;
  - pas de vue « Charge » ni de raccourci T ;
  - pas de glisser-déposer entre colonnes ;
  - les fichiers joints restent dans l'ancienne fiche.
- **Paramètres et parcours (lot 1)** :
  - AC-PAR-05 non réalisé ;
  - `Layout.tsx` n'est plus utilisé (fichier conservé).

### Réalisé lors de la phase de livraison

- « Ne plus contacter » depuis la fiche entreprise : même fonction que la Messagerie (`markOpposition`), donc même registre d'opposition que l'agent ; testé [P].
- Pipeline en 7 étapes (regroupement à l'affichage) ; testé [U] [P], étapes enregistrées inchangées.
- Modèles de réponse (5 fournis, modifiables) et signature dans le compositeur de la Messagerie ; pré-remplissage seulement, sans IA ; testé [U] [P].
- Accès direct au Sales Studio depuis la fiche entreprise quand une opportunité ouverte existe ; testé [P].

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

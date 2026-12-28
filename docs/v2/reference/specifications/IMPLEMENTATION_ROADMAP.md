# Signal Desk 2.0 — Feuille de route de réalisation

Version 1.3 du 28/12/2026 : règle IA décidée, modules de gestion précisés (voir la fin du document). Version 1.2 : cohérence alignée sur le raffinement des maquettes. Version 1.1 : phase 2 validée, décisions D-1 à D-13 intégrées. **Aucun lot ne démarre avant la validation du fondateur**, et la direction artistique et les maquettes (phase 3) précèdent le lot 1.

**Principe directeur.** Refonte **progressive** sur un moteur conservé. La version 0.13.x reste en production, et ne reçoit que des correctifs bloquants, jusqu'à la bascule validée (D-10).

---

## 1. Vue d'ensemble

| Lot | Priorité CDC | Contenu | Dépend de | Taille [H] |
|---|---|---|---|---|
| **Phase 3** | — | Direction artistique, design system (jetons, composants), maquettes des écrans P1 | Validation de la phase 2 | M |
| **Lot 0 : fondations** | P0 | Branche V2, isolation du développement, tests de parcours de la 0.13, versionnement | D-1, D-9 | M |
| **Lot 1 : socle V2** | P0 | Couche de données (cache, invalidation ciblée, chargement différé), design system codé, coquille et navigation à 10 entrées, redirections, modèle unifié (migrations additives et `v_interactions`), Paramètres (structure) | Lot 0, phase 3, D-2, D-3 | L |
| **Lot 2 : Prospection** | P1 | Campagnes (assistant), Prospects (score unique, panneau piste, rattachement), Performances, `legacy_discovery`, Paramètres Prospection et IA, clé PageSpeed dans le trousseau, Diagnostics | Lot 1, D-13 | L |
| **Lot 3 : pilotage et conversion** | P1 | Messagerie (3 colonnes, files, fils, RDV), Opportunités (pipeline, liste, prévisions, fiche, gagnée et projet), Accueil, Objectifs, Clients (liste unique et fiche relation) | Lot 2, D-5, D-12 | XL (à découper en 3a Messagerie et Accueil, 3b Opportunités et Clients, 3c Objectifs) |
| **Lot 4 : Sales Studio, préparer, offrir, conclure** | P1 | Préparation, Découverte, Configurateur, Devis, Conclusion ; Catalogue dans Paramètres | Lot 3, D-6, D-7 | L |
| **Lot 5 : Sales Studio, présenter** | P1 | Prototype multi-fenêtre (préalable), éditeur par blocs, modèles de decks, fenêtres publique et présentateur, import et export PDF, instantané | Lot 4, **prototype AC-SS-12 validé** | L |
| **Lot 6 : Projets** | P2 | Jalons, sous-tâches, livrables, temps, modèle « Site vitrine », rentabilité | Lot 3, D-4 | M |
| **Lot 7 : Facturation, Finances, Paramètres** | P2 | Écrans de Facturation (restylés, moteurs inchangés), assistant de contrat, relances de paiement préparées, Finances (synthèse, dépenses, trésorerie, micro), Paramètres complets | Lots 1 et 6 | L |
| **Lot 8 : recette et bascule** | P0 | Recette complète macOS et Windows, migration d'une copie de la base réelle, mesure des parcours, procédure de bascule et de retour arrière | Tous, D-8, D-10 | M |
| **P3 (hors V2.0)** | P3 | PPTX, Signal Intelligence, prédictif, intégrations | Après la bascule | — |

**Tailles indicatives :** S ≈ quelques jours, M ≈ 1 à 2 semaines, L ≈ 2 à 4 semaines, XL > 4 semaines, à raison d'un développeur assisté. Ce sont des **hypothèses** à réviser à la fin du lot 0.

## 1 bis. Démonstration et validation à chaque lot (correction 10)

Chaque lot (phase 3 comprise) suit le même cycle :
1. Développement sur la branche V2, dans l'environnement de développement isolé.
2. Vérification des critères du lot (`ACCEPTANCE_CRITERIA.md`).
3. **Démonstration** au fondateur : parcours prévus, données fictives, état des critères.
4. **Validation écrite** du fondateur, ou liste de réserves à traiter.
5. Le lot suivant ne démarre qu'après cette validation.

Pour la phase 3 en cours : les premières maquettes sont soumises à validation avant les autres écrans.

## 2. Détail des lots

### Lot 0 : fondations et protection de la production

1. Créer la branche `v2/main` depuis `a9ef5c9` (D-1). Aucune fusion dans la branche par défaut sans accord.
2. **Isolation du développement :**
   - identifiant `fr.signaldigital.signaldesk.dev`, nom « Signal Desk Dev » et icône distincte ;
   - service de trousseau dérivé de l'identifiant (aujourd'hui codé en dur dans `services.rs`) ;
   - interrupteur Rust de compilation qui désactive `smtp_send`, `inbox_fetch` et les tâches de fond en développement (AC-NR-05 et 06).
3. **Versionnement.**
   - Production : 0.13.2 et suivantes, pour les correctifs uniquement.
   - V2 : 2.0.0-alpha.n.
   - L'interface affiche la version et le commit (`app_info`).
4. **Tests de parcours sur la 0.13 actuelle** (Playwright, mode démonstration, plateforme simulée). Ils capturent le comportement de référence :
   - devis → facture → paiement ;
   - validation d'une piste et de son message (pilote) ;
   - suspension ⇒ aucun envoi ;
   - réponse → RDV ;
   - sauvegarde → restauration.
5. **Jeu de données de référence** : la démonstration enrichie et, si vous l'autorisez, une **copie anonymisée** de la base réelle, jamais la base elle-même.
6. Lister nommément les tests qui couvrent chaque protection (AC-NR-07). Les manques sont comblés par des tests du domaine, sans modifier le code de l'agent.
7. CI : ajout des tests de parcours et d'axe-core, avec un seuil d'échec.

**Sortie :** une 0.13.x inchangée en production, une V2 isolée, et une batterie de non-régression.

### Lot 1 : socle V2

- Couche de requêtes à clés : remplacement de `useData` et `run` par des requêtes à clés et une invalidation par domaine. Le choix de la bibliothèque (TanStack Query ou une solution maison légère) est à valider, car **toute nouvelle dépendance demande votre accord**.
- Chargement différé par module (`React.lazy`) ; pdf.js et docxtemplater chargés à la demande.
- Design system issu de la phase 3 : jetons, typographie, composants (bouton, champ, tableau, onglets, panneau latéral, modale, état vide, squelette, notification). **Aucun style en ligne dans les nouveaux écrans.**
- Coquille, menu à 10 entrées, palette ⌘K, raccourcis, redirections des anciennes routes.
- Pendant la transition, les **anciens écrans restent accessibles** dans la nouvelle coquille sous leur nouveau module, avec l'étiquette « ancienne interface ». La V2 est ainsi utilisable à chaque lot.
- Migrations additives :
  - `relationship_status` ;
  - `amount_known` ;
  - `source_campaign_id`, `candidate_id` (sur les opportunités) ;
  - `opportunity_id` (sur les qualifications) ;
  - la vue `v_interactions` ;
  - les nouvelles tables vides (`objectives`, `time_entries`, `expenses`, `cash_snapshots`, `sales_*`, `references_verified`).
- Paramètres : structure en 11 sections, avec les contenus existants intégrés tels quels.

### Lot 2 : Prospection

- Écrans S-20 à S-25, S-B1 et S-B4.
- `legacy_discovery` (AC-PRO-02).
- Migration de la clé PageSpeed : ajout de `pagespeed_api_key` à `SECRET_NAMES`, copie dans le trousseau, puis effacement en clair **après** vérification du fonctionnement.
- **Aucune modification** de `scoringV2`, `sendGuard`, `messageGuard`, `compliance`, `smtp` ni `inbox`, sauf l'exposition de données en lecture.

### Lot 3 : pilotage et conversion (découpé)

- **3a. Messagerie et Accueil.** Règle de priorité unique (service de domaine testé), files, fils, création de RDV, Accueil.
- **3b. Opportunités et Clients.** Arrêt de la création automatique d'opportunités, pipeline, prévisions, fiche opportunité, Gagnée vers projet, liste unique et fiche relation à 5 onglets.
- **3c. Objectifs.** Plan, suivi, historique, garde-fou du plafond, migration de `goals`.

### Lot 4 : Sales Studio (sans présentation)

Préparation, découverte (questions configurables), configurateur (qui réutilise `lib/money.ts` et `quotes.ts`), brouillon de devis, conclusion, instantané de l'offre.

### Lot 5 : Sales Studio (présentation)

1. **Préalable : prototype technique** (quelques jours), qui doit être validé avant le reste du lot. Il vérifie notamment l'option `contentProtected` de la fenêtre présentateur et le mode un écran sécurisé. Il vérifie :
   - deux `WebviewWindow` synchronisées par événements ;
   - le partage de la seule fenêtre publique dans Meet, Teams et Zoom, sous macOS et Windows ;
   - le plein écran et le choix de l'écran.

   Si le partage d'une fenêtre seule échoue sur une plateforme, le repli est un mode « un écran » : présentateur sur un écran, partage de l'écran entier. Ce repli est à valider.
2. Éditeur par blocs, modèles, lecteur, mode présentateur, **mode un écran sécurisé**, fiche présentateur PDF, contrôle hors ligne, **historique des versions présentées**, reprise de session, import et export PDF.
3. Permissions Tauri ajoutées dans `capabilities/` : création de fenêtres et événements. Ce changement de configuration est à valider.

### Lot 6 : Projets

Jalons, sous-tâches, livrables, `time_entries`, modèle « Site vitrine », rentabilité indicative.

### Lot 7 : Facturation, Finances, Paramètres

- Écrans de Facturation dans le nouveau design. **Moteurs, PDF et trame juridique inchangés** (AC-FAC-04 et 09).
- Relances de paiement préparées.
- Finances : `expenses`, `cash_snapshots`, projections, masquage des cotisations si le régime est inconnu.
- Paramètres complets, recherche, zone de danger.

### Lot 8 : recette et bascule

1. Recette manuelle complète (tous les critères [M]) sur macOS et Windows.
2. Sauvegarde chiffrée vérifiée de la base de production, puis migration d'une **copie**, puis contrôles AC-NR-03.
3. Mesure des durées de parcours (F14).
4. Décision de bascule (D-10) :
   - installation de la V2 sous l'identifiant de production, **avec une migration réalisée par l'application** (sauvegarde automatique préalable) ;
   - la 0.13.x est conservée pour un retour arrière, par restauration de la sauvegarde.
5. Réactivation des campagnes : **uniquement sur votre validation**.

## 3. Ce qui est réutilisé, et ce qui est nouveau

| Réutilisé sans modification fonctionnelle | Étendu (ajouts) | Nouveau |
|---|---|---|
| Agent complet (`prospecting/**`), moteurs de facturation, de signature et de PDF, sauvegardes, Rust, `lib/money.ts`, `search.ts`, `notifications.ts`, `security.ts` | `companies` (relation), `opportunities` (montant inconnu, campagne), `pipeline.ts` (probabilité unique), `activities` (RDV, sous-tâches, catégories), `meeting_qualifications`, `projects` (jalons), `settings.ts` (cache, trousseau), `performance.ts` et `reports.ts` (service d'indicateurs), `runner.ts` (`legacy_discovery`) | Couche d'état de l'interface, design system, toutes les pages, `v_interactions`, Objectifs, Sales Studio (decks, sessions, configurateur), temps, dépenses, trésorerie, réalisations vérifiées |

## 4. Risques et mitigations

| # | Risque | Prob. | Impact | Mitigation |
|---|---|---|---|---|
| R1 | Régression de l'agent (envois, plafonds, oppositions) | Faible | **Critique** | Lot 0 (tests nommés par protection) ; aucune modification de `prospecting/**` hors lecture ; revue ciblée de chaque diff de ces fichiers |
| R2 | Régression de la facturation (numérotation, PDF) | Faible | **Critique** | Déclencheurs SQLite existants ; AC-FAC-01, 04 et 09 ; moteurs inchangés |
| R3 | Perte de données lors de la bascule | Faible | **Critique** | Migrations additives, sauvegarde préalable, migration testée sur une copie, retour arrière documenté |
| R4 | Envoi réel depuis le développement | Moyenne sans isolation | Élevé | Identifiant distinct et interrupteur Rust (lot 0), **avant toute autre tâche** |
| R5 | Partage de fenêtre impossible sur une plateforme | Moyenne | Moyen | Prototype avant le lot 5, mode de repli |
| R6 | Lot 3 trop large, avec effet tunnel | Élevée | Moyen | Découpage 3a / 3b / 3c ; anciens écrans accessibles pendant la transition |
| R7 | Dérive du périmètre (fonctions optionnelles devenues obligatoires) | Moyenne | Moyen | Liste « optionnel » de `PRODUCT_SPEC.md` § 5.3 ; toute nouvelle demande passe par une décision écrite |
| R8 | Indicateurs faux ou trompeurs (inconnu affiché à 0, dénominateurs absents) | Moyenne | Élevé (décisions) | Règles de mesure (`PRODUCT_SPEC.md` § 3), AC-ACC-06, AC-PRO-13 et 14 |
| R9 | Performances sur la base réelle (nombreux messages et pistes) | Moyenne | Moyen | Invalidation ciblée, index ajoutés si nécessaire (migrations additives), mesure au lot 8 |
| R10 | Nouvelle dépendance non souhaitée | Moyenne | Faible | Chaque ajout est soumis à validation : bibliothèque de requêtes, Playwright (outil de développement uniquement), axe-core |
| R11 | Recherche générale en parallèle des campagnes dans la 0.13.x actuelle (C-14) | Moyenne | Faible à moyen (volume, confusion des statistiques) | Vérifier vos réglages actuels (`daily_candidates`) ; correction en V2 (D-13) |
| R12 | Distribution non signée (avertissements systèmes, demandes du trousseau) | Certaine | Faible | Procédure d'installation actuelle maintenue (D-8) |
| R13 | Points réglementaires non validés (facturation électronique, signature) | — | Élevé à terme | Validation externe avant toute communication de conformité ; aucune mention « conforme » |

## 5. Dépendances externes et outils

| Élément | Nature | Statut |
|---|---|---|
| Playwright, axe-core | Outils de développement et de CI (non livrés dans l'application) | À valider (lot 0) |
| Bibliothèque de requêtes (TanStack Query ou une solution maison) | Dépendance livrée | À valider (lot 1) |
| LibreOffice | Déjà utilisé (conversion DOCX) ; PPTX en P3 seulement | Existant |
| Expert-comptable, avocat | Validation des points réglementaires | Hors développement |
| Outils de visio (Meet, Teams, Zoom) | Prototype du lot 5 | Recette manuelle |

## 6. Décisions nécessaires pour démarrer

Liste complète dans `PRODUCT_SPEC.md` § 9.

**Pour démarrer le lot 0 :**
- D-1 et D-9 validées ;
- reste l'**autorisation explicite de démarrer le lot 0** ;
- accord pour les outils de test (Playwright, axe-core : outils de développement).

**Pour le lot 1 :**
- D-2 et D-3 validées ;
- bibliothèque de requêtes à valider ;
- **validation de la phase 3** (direction artistique et maquettes).

**Points hors V2, à traiter dès maintenant par le fondateur :**
- **D-11** : email `qarvo-digital.fr` sur les documents ;
- **D-13** : vérification faite (`PRODUCT_SPEC.md` § 10.3). Décider s'il faut agir dans la 0.13.x ; aucun correctif sans autorisation ;
- type d'activité URSSAF (BNC ou BIC) à renseigner.

## Décision à prendre avant le lot 2 ou 3 (ajout v1.2)

- **Règle IA : décidée le 28/12/2026.** Matrice par fonction (voir `PRODUCT_SPEC.md` § 12.1). Le moteur actuel correspond au réglage par défaut : aucune modification du moteur n'est nécessaire. Le lot concerné ajoute seulement le réglage « sur demande » pour la préparation des réponses et le choix modèles/IA pour les premiers messages, qui lisent un paramètre sans toucher aux garde-fous.
- **Protection contre la capture** : à prouver au lot 5 sur la machine réelle ; d'ici là, affichée « non vérifiée ».

## Précisions phase 3.2 (ajout v1.3)

- **Migrations additives uniquement** : `objectives`, `time_entries`, `expenses`, `cash_snapshots` (et une vue `v_interactions`). Aucune colonne supprimée ni renommée ; aucune donnée existante modifiée. Détail : `phase3/ARCHITECTURE_RECOMMENDATIONS.md`.
- **Ordre conseillé dans les lots de gestion** : Clients 360° (lecture seule, aucune table nouvelle) → Facturation (écrans sur moteurs existants, transformation du devis) → Projets (temps saisi) → Finances (dépenses, trésorerie) → Objectifs (dépend de toutes les sources précédentes).
- **Prérequis réglementaires avant mise en production de la facturation et des finances** : voir `phase3/PHASE32_RISKS.md` (facturation électronique, mentions, conservation, seuils), à valider avec un professionnel.
- **Décisions restantes** : `phase3/PHASE32_DECISIONS.md`.

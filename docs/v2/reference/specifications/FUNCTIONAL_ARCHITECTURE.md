# Signal Desk 2.0 — Architecture fonctionnelle

Version 1.3 du 28/12/2026 : règle IA par fonction, modules de gestion (§ 12). Version 1.2 du 28/12/2026 : cohérence alignée sur le raffinement des maquettes (RDV planifiés et qualifiés, approbation, file et envoi, piste suivante, règle IA, chiffres). Version 1.1 : phase 2 validée, corrections intégrées.

**Légende des niveaux de preuve :** **[V]** existant vérifié dans le code ; **[N]** nouveau ; **[E]** existant étendu ; **[D-n]** décision (liste dans `PRODUCT_SPEC.md` § 9).

---

## 1. Navigation

```
PILOTAGE                 ACQUISITION ET VENTES        GESTION                 
  Accueil      ⌘1          Prospection   ⌘3            Clients     ⌘6          
  Objectifs    ⌘2          Messagerie    ⌘4            Projets     ⌘7          
                           Opportunités  ⌘5            Facturation ⌘8          
                                                       Finances    ⌘9          
──────────────────────────────────────────────────────────────────────
  Paramètres   ⌘,        (Ctrl à la place de ⌘ sous Windows)
```

**Barre supérieure :**
- Recherche universelle et palette de commandes (⌘K) ;
- bouton « Créer » (⌘N), avec les sous-raccourcis existants conservés : Ctrl+Alt+P/D/F/A ;
- notifications ;
- état de l'agent (pastille) ;
- bascule de thème ;
- aide.

**Règles de navigation :**
- Chaque module a **au plus 3 vues** en sous-navigation (onglets soulignés uniquement : un seul idiome).
- Les fiches (entreprise, opportunité, projet, devis, facture) s'ouvrent en page complète, avec un fil d'Ariane cohérent avec le module actif.
- Le catalogue, les modèles et les documents n'ont pas d'entrée de menu (CDC § 6) :
  - Catalogue : Paramètres, puis sélecteur contextuel dans le configurateur et l'éditeur de lignes ;
  - Modèles : Paramètres, puis sélecteur contextuel dans les devis, les factures et les emails ;
  - Documents : onglet « Documents » des fiches, et la recherche universelle les trouve.
- Les anciennes routes (`/prospects`, `/agent`, `/pipeline`, `/devis`…) redirigent vers leur nouvel emplacement : liens internes et favoris préservés.

## 2. Modèle fonctionnel unifié

### 2.1 Entités et correspondance avec l'existant

| Entité fonctionnelle | Stockage existant [V] | Évolution |
|---|---|---|
| **Piste de prospection** | `prospect_candidates` (+ `site_audits`, `audit_findings`) | [E] Inchangée. Validée, elle obtient `company_id` (mécanisme existant) |
| **Entreprise** | `companies` | [E] Ajout de `relationship_status` (§ 3.1), dérivé de `kind` et du statut actuel, qui sont conservés |
| **Contact** | `contacts` | [V] Inchangé |
| **Opportunité** | `opportunities` | [E] Ajout de `amount_known`, `source_campaign_id`, `candidate_id`, `need` ; le statut `is_auto` reste lisible |
| **Interaction** | Pas de table unique : `activities`, `outreach_drafts` (envoyés), `inbox_messages`, `audit_log`, `signature_events` | [N] **Vue SQL de lecture** `v_interactions` qui unifie l'historique **sans migrer les données**. Les écritures restent dans les tables d'origine |
| **Campagne** | `campaigns` | [V] Inchangée ; seul modèle visible |
| **Rendez-vous** | `activities` (type `rdv` ou `reunion`), `agent_calendar_events`, `meeting_qualifications` | [E] Le RDV reste une activité de type `rdv`. Ajout du lien `opportunity_id`, du mode (`visio` ou `physique`), du lieu ou du lien de visio. La qualification est rattachée à l'opportunité (colonne ajoutée) |
| **Session Sales Studio** | Aucun | [N] `sales_sessions` (+ `discovery_answers`, `offer_configs`, `sales_notes`) |
| **Offre commerciale** | Réglage `prospecting.offers` (offres validées en phase 3) et `services` (catalogue) | [E] L'offre devient un **assemblage de prestations du catalogue** ; les offres de prospection restent la source des messages |
| **Présentation** | Aucun | [N] `sales_decks`, `sales_slides` (blocs) |
| **Devis** | `quotes`, `quote_lines`, `quote_versions` | [V] Inchangé ; `quotes.opportunity_id` existe déjà [V, migration v1] ; ajout de `sales_session_id` |
| **Contrat** | `agreements` (contrats signés) | [V] Inchangé |
| **Abonnement** (facturation récurrente) | `contracts`, `contract_invoice_runs` | [V] Inchangé ; libellé « Abonnement » dans l'interface |
| **Projet** | `projects`, `project_templates` | [E] `projects.opportunity_id` et `quote_id` existent déjà [V] ; ajout de jalons et de livrables |
| **Tâche** | `activities` (`project_id`, type `tache`) | [E] Ajout de `parent_id` (un niveau de sous-tâche), `estimate_minutes`, `category` (production, administratif, commercial) |
| **Temps passé** | Aucun | [N] `time_entries` (tâche ou projet, minutes, date, catégorie) |
| **Facture, avoir, paiement** | `invoices`, `invoice_lines`, `payments`, `payment_reminders` | [V] Inchangés (immuabilité préservée) |
| **Dépense** | Aucun | [N] `expenses` (date, fournisseur, montant TTC et HT, catégorie, projet facultatif, justificatif dans `documents`) |
| **Objectif** | Réglage `goals` (jour, semaine, mois, quatre compteurs) | [E] [N] `objectives` (période mensuelle, trimestrielle ou annuelle, type d'indicateur, cible, hypothèses) ; le réglage actuel reste lu pour la migration |
| **Trésorerie** | Aucun | [N] `cash_snapshots` (solde renseigné à une date) ; les projections sont calculées, jamais stockées comme du réel |
| **Réalisation vérifiée** | Aucun | [N] Petite table `references_verified` (titre, URL, preuve d'accord, date). Elle n'est pas un module ; elle sert uniquement la diapositive dédiée |

**Toutes les évolutions sont additives** : colonnes ajoutées, nouvelles tables, vues. Aucune colonne n'est supprimée ni renommée.

### 2.2 Relations

```
Campagne 1─n Piste ──(validation)──► Entreprise 1─n Contact
                                       │ 1─n Opportunité 1─n Rendez-vous
                                       │        │ 1─n Session Sales Studio ─► Devis (brouillon)
                                       │        │ 1─n Devis 1─n Facture 1─n Paiement
                                       │        └─(gagnée)─► Projet 1─n Tâche 1─n Temps
                                       │ 1─n Contrat (signé)   1─n Abonnement ─► Factures récurrentes
                                       │ 1─n Projet            Dépense n─0..1 Projet
                                       └─ v_interactions (lecture : emails, réponses, appels, RDV, notes, journal)
Objectif ◄── calculé depuis : devis acceptés, paiements, RDV qualifiés, réponses positives, opportunités
```

### 2.3 Règles de passage

1. **De la piste à l'entreprise.** La validation (`reviewCandidate` / promotion existante) crée l'entreprise ou la **rattache à une entreprise existante**, avec proposition de doublons via `findDuplicates` [V]. Le candidat garde son identifiant ; la fiche entreprise affiche ses observations, son score et ses messages via `candidate.company_id`.
2. **De l'entreprise à l'opportunité.** Création **explicite** uniquement : par vous, depuis une réponse positive, depuis la création d'un RDV ou depuis un devis. Aucune opportunité automatique à 0 €. La synchronisation `syncOpportunity` est désactivée pour la création ; elle peut rester active pour faire avancer une opportunité existante, sur proposition. **D-3 validée** : voir le § 2.4.
3. **De l'opportunité au devis.** Via Sales Studio ou en direct ; l'entreprise, les contacts et les lignes sont repris.
4. **De l'opportunité gagnée au projet.** La confirmation propose de créer le projet depuis un modèle (`confirmWon` existant [V]) : nom, client, montant et prestations sont repris.
5. **Du devis accepté à la facture.** Mécanismes existants (acompte, solde) [V].

### 2.4 Opportunités historiques : quand masquer ? (D-3, correction 3)

**Un montant nul ne suffit jamais à masquer une opportunité.** Une opportunité n'est masquée du pipeline que si **toutes** les conditions suivantes sont réunies :

1. elle a été créée automatiquement (`is_auto = 1`) ;
2. elle n'a aucun devis lié (`quotes.opportunity_id`) ;
3. elle n'a aucun projet lié ;
4. elle n'a aucun RDV ni aucune activité manuelle liée ;
5. son étape n'a jamais été modifiée manuellement (journal d'audit) ;
6. son montant n'a jamais été saisi (0 € par défaut et aucune modification dans le journal).

Si l'une de ces conditions n'est pas remplie, l'opportunité reste visible, avec un montant affiché « 0 € » si la valeur a été saisie, ou « inconnu » sinon.

**Garanties :**
- Les opportunités masquées restent en base. Elles sont visibles dans l'historique de l'entreprise et dans le filtre « Afficher les opportunités masquées ».
- Chacune peut être **rétablie** en un clic.
- Aucune suppression.

**Contrôle avant application :** au lot 1, la règle produit d'abord un **rapport en lecture seule** (nombre d'opportunités concernées, exemples), soumis à votre validation avant d'être activée.

## 3. Deux échelles distinctes (contradiction C-2)

### 3.1 Statut de relation (porté par l'entreprise)

| Statut | Signification | Dérivation automatique (proposée, avec confirmation au-delà de Prospect) |
|---|---|---|
| Piste | Détectée, non validée | Candidat non promu (n'existe pas encore comme entreprise) |
| Prospect | Entreprise validée, aucune affaire gagnée | `kind = prospect` |
| Client | Au moins une affaire gagnée ou une facture émise | `kind = client` |
| Ancien client | Aucune activité facturée depuis N mois ou choix manuel | `kind = ancien_client` |
| Partenaire | Agence, apporteur, marque blanche | `kind = partenaire` |
| Indicateur **Ne plus contacter** | Opposition ou exclusion | `prospecting_optout` [V], appliqué partout |

### 3.2 Étape d'affaire (portée par l'opportunité)

Contact établi → RDV planifié → Besoin qualifié → Offre envoyée → Négociation → **Gagnée** / **Perdue** (avec motif, `LOST_REASONS` [V]).

« À qualifier » (CDC § 12) n'est conservée que si vous souhaitez enregistrer des affaires avant tout contact (D-2). Les étapes avant tout contact sont gérées par la Prospection et la Messagerie, sans opportunité.

### 3.3 Migration des 9 statuts actuels [V, `prospectStatus.ts`]

| Ancien statut | Relation | Étape d'affaire (si une opportunité réelle existe) |
|---|---|---|
| nouveau, a_contacter | Prospect | — |
| contacte | Prospect | — (ou Contact établi si l'opportunité a un montant) |
| rdv | Prospect | RDV planifié |
| devis_en_cours | Prospect | Besoin qualifié |
| devis_envoye | Prospect | Offre envoyée |
| client | Client | Gagnée |
| a_recontacter | Prospect + relance planifiée | inchangée |
| perdu | Prospect | Perdue |

Les anciennes valeurs restent stockées : une migration réversible par lecture.

## 4. Règle unique de priorisation (Accueil et Messagerie)

**Score de priorité = rang de catégorie (prioritaire) + urgence + valeur**

| Rang | Catégorie (CDC § 8) | Exemples |
|---|---|---|
| 1 | Réponses positives et demandes entrantes | Réponse « intéressé », demande de RDV, demande de devis |
| 2 | Rendez-vous imminents | RDV dans les 24 h (préparation), RDV sans qualification après la tenue |
| 3 | Opportunités proches de la signature | Étapes Offre envoyée et Négociation, relance due |
| 4 | Échéances clients et financières urgentes | Facture échue, devis qui expire sous 3 jours, échéance URSSAF sous 7 jours |
| 5 | Prospection et relances planifiées | Messages à valider, relances dues, appels |
| 6 | Administratif non urgent | Tâches internes, catégorisation de dépenses |

**Exceptions critiques**, remontées au rang 1 :
- échéance URSSAF dépassée ou sous 48 h ;
- facture échue depuis plus de 30 jours au-dessus d'un seuil ;
- sauvegarde absente depuis plus de 7 jours ;
- erreur bloquante de l'agent (rebonds anormaux).

**Dans un même rang :** tri par valeur (montant connu de l'opportunité, sinon score commercial de la piste), puis par ancienneté.

**Plafond d'affichage :** 7 actions sur l'Accueil, puis « voir tout » vers la Messagerie ou le module concerné. Les appels proposés sont plafonnés à 10 par jour par défaut (aujourd'hui 80 [V, capture]).

## 5. Modules : contenu, vues, propriétaires des données

### 5.1 Accueil (lecture seule et raccourcis d'action)

| Bloc | Source | Action |
|---|---|---|
| Salutation et date | — | — |
| État réel de l'agent : actif / suspendu / désactivé / en erreur, dernière exécution, prochain créneau, envois du jour par rapport aux plafonds | Réglages, `agent_runs`, `sendGuard` | Ouvre Prospection |
| 4 indicateurs (C-10) | `signedRevenue`, `payments`, qualifications, `inbox` | Ouvre Objectifs ou Finances |
| Progression de l'objectif mensuel | `objectives` | Ouvre Objectifs |
| Actions prioritaires (7 au maximum, § 4) | Agrégation | Ouvre le contexte exact (fil, opportunité, facture) |
| RDV du jour | `activities` (rdv), agenda iCal | Ouvre Sales Studio, étape Préparation |
| Alertes financières et administratives | `notifications.ts`, `micro.ts` | Ouvre Finances ou Paramètres |

L'Accueil remplace Aujourd'hui, le Tableau de bord et la vue d'ensemble de l'agent. **Les données ne sont pas dupliquées** : ce sont des agrégats en lecture.

### 5.2 Objectifs

**Vues :** Plan, Suivi, Historique.

- **Plan.** Le fondateur saisit pour la période (mois, trimestre, année) :
  - objectifs de CA signé, de CA encaissé et de revenus récurrents ;
  - jours travaillés ;
  - hypothèses : panier moyen, taux de réponse positive, taux de RDV, taux de signature.

  Le calcul en remontant (« entonnoir inversé ») donne :

  > **reste à signer** = max(0, objectif CA signé − CA déjà signé pendant la période)
  > clients nécessaires = ⌈reste à signer ÷ panier moyen⌉
  > RDV nécessaires = ⌈clients ÷ taux de conversion des RDV⌉ (opportunités gagnées ÷ opportunités ayant eu un RDV qualifié ; **distinct** du taux de signature, qui reste affiché)
  > réponses positives nécessaires = ⌈RDV ÷ taux réponse→RDV⌉
  > contacts nécessaires = ⌈réponses ÷ taux de réponse positive⌉
  > contacts par jour = contacts ÷ jours travaillés **restants**

  Les étapes en cours sont déduites, pour ne pas les recompter :
  - les RDV **planifiés** ne sont **pas** déduits des RDV **qualifiés** nécessaires : ils sont affichés à part (« dont 2 planifiés, pas encore qualifiés ») et ne comptent qu'une fois tenus et qualifiés ;
  - les opportunités ouvertes au stade « Offre envoyée » ou « Négociation », pondérées par leur probabilité, sont déduites du reste à signer, et affichées à part comme « pipeline en cours ».

  Si l'objectif est atteint, le module affiche « Objectif atteint », sans calcul négatif.

- **Hypothèses.** Chaque hypothèse affiche sa source : « saisie » ou « calculée sur N affaires, période ». Une hypothèse calculée n'est **proposée** qu'au-delà d'un seuil de fiabilité : par exemple ≥ 10 dénominateurs, valeur à valider (D-6 bis, réglable).
- **Garde-fou.** Si le nombre de contacts par jour dépasse 20 (le plafond), un encadré « Objectif non atteignable à plafond constant » propose des leviers : augmenter le panier (offres), viser les partenaires (marque blanche), relancer les anciens clients, le récurrent, revoir l'échéance. **Le plafond n'est jamais modifié.**
- **Suivi.** Objectif / réalisé / écart / projection de fin de période (linéaire, marquée « estimation »), pour chaque indicateur.
- **Historique.** Périodes passées, comparaison.

Le réglage existant `goals` (objectifs quotidiens, sur Aujourd'hui) est migré en objectifs mensuels équivalents ; les objectifs quotidiens d'activité restent affichés sur l'Accueil comme « rythme ».

### 5.3 Prospection

**Vues :** Campagnes, Prospects, Performances. Les réglages de l'agent passent dans Paramètres, Prospection et IA.

| Vue | Contenu | Réutilisation |
|---|---|---|
| **Campagnes** | Liste et fiche de campagne. Assistant de création en 5 étapes : segment, zone, offre, critères, limites. Activer et suspendre (confirmé). Résultats, A/B, délivrabilité | `campaigns.ts`, `CampaignsTab.tsx` (logique), `conversion.ts` (`preparePilotCampaigns`, `deliverabilityReport`) [V] |
| **Prospects** | File des pistes : filtres par campagne, statut, score. Fiche piste avec **un seul score affiché** (score commercial v3 ; le score V1 est masqué, conservé en base), raisons, blocages, faits / indices / inconnus, source et date, historique. Actions : Valider, Exclure, Rattacher à une entreprise existante, Valider le premier message (lien vers la Messagerie, même écran latéral) | `candidates.ts`, `scoringV2.ts`, `conversion.ts` (`reviewCandidate`) [V] |
| **Performances** | Entonnoir : détectés → analysés → éligibles → contactés → acceptés par le serveur / rebonds → réponses positives et négatives → oppositions → RDV qualifiés → opportunités → signés → CA attribuable. Par campagne et par variante, avec les dénominateurs. Registre des oppositions (consultation, ajout) | `commercialDashboard` [V] étendu aux opportunités et au CA (via `opportunities.source_campaign_id`) |

**Tournée historique (décision n° 5 du CDC) : fait vérifié essentiel.**

La « tournée » (`runner.ts`, `agentRunner`) est **aussi le moteur qui exécute les campagnes** [V]. À chaque passage, elle fait d'abord une recherche générale dans l'annuaire, sur la zone et les cibles des réglages (étape 3, `discoverCompanies`, quota `daily_candidates`), **puis** la recherche de chaque campagne active (étape 3 bis, `discoverForCampaign`). Aujourd'hui, **deux mécanismes d'acquisition fonctionnent donc simultanément** lorsqu'une campagne est active. C'est précisément ce que le CDC interdit.

Conception proposée :
- Le moteur `agentRunner` est conservé : il reste le planificateur unique (audit, score, messages, relances, IMAP) et exécute les campagnes.
- La **recherche générale** (étape 3) est désactivée dès qu'au moins une campagne existe, par un réglage `legacy_discovery` (vrai par défaut pour ne rien changer à la 0.13.x ; faux en V2 après validation). Son code n'est pas supprimé.
- Le libellé « Tournée » disparaît de l'interface : on parle de « l'exécution quotidienne des campagnes ».
- Le lancement automatique quotidien (`auto_daily_run`, `autoRunDue`) est conservé, et son état est affiché sur l'Accueil.
- Les pistes déjà collectées sans campagne (`campaign_id` nul) restent visibles dans Prospects, sous le filtre « Sans campagne (historique) ».

**Protections intouchables (CDC § 10)** — code de référence, à couvrir par les tests de non-régression (lot 0) :

| Protection | Code |
|---|---|
| Suspension globale | `sending_paused` |
| Plafonds 20 / 40, horaires, espacement | `sendGuard.ts` |
| Validation humaine | `pilotReviewBlock`, `approveFirstEmail` |
| Validateur d'affirmations | `messageGuard.ts` |
| Dédoublonnage | `candidates.ts`, `findDuplicates` |
| Vérification IMAP avant relance | `inbox.ts`, `candidates.ts` |
| Arrêt des relances (réponse, opposition, rebond) | `candidates.ts`, `replies.ts` |
| Registre des oppositions | `compliance.ts` |
| Journal réseau | `agent_http_log` |
| Budget IA | `usage.ts` |
| Secrets | `services.rs` |

### 5.4 Messagerie

**Disposition en trois colonnes :**
1. files à gauche ;
2. liste au centre ;
3. **conversation et éditeur de réponse à droite, dans le même écran**.

| File (vue) | Contenu | Source |
|---|---|---|
| Prioritaires | Rangs 1 à 5 de la règle unique | Agrégation |
| Réponses reçues | `inbox_messages` classés (12 catégories), avec correction manuelle | `inbox.ts`, `replies.ts` [V] |
| À valider | Premiers messages et relances préparés, par campagne, triés par score | `outreach_drafts` [V] |
| Relances | Relances dues (prospection) et relances commerciales (activités) | `candidates.ts`, `activities.ts` |
| Appels | 10 par jour par défaut, script, résultat d'appel | `calls.ts` [V] |
| Historique | Tout ce qui a été envoyé ou reçu | `v_interactions` |

**Fil de conversation :** regroupé par entreprise et par contact. Il contient les emails envoyés et reçus, les notes d'appel, les RDV, les changements d'étape, ainsi qu'un panneau contexte (score, observations vérifiées, opportunité, dernière action).

**Actions contextuelles :**
- répondre (brouillon issu d'un **modèle** par défaut ; proposition IA automatique ou sur demande selon le réglage « Préparation des réponses », bouton « Proposer avec l'IA » toujours disponible ; toujours modifiable ; envoi manuel) ;
- reporter la conversation à une date choisie (elle revient dans « Prioritaires » ce jour-là) ;
- marquer la conversation traitée (elle rejoint « Traitées », annulable) ;
- requalifier ;
- créer un RDV : un RDV **détecté** dans une réponse n'est qu'une proposition, créé seulement après confirmation explicite ;
- créer ou rattacher une opportunité ;
- marquer opposition ou exclure (confirmé) ;
- planifier une relance.

**Aucun envoi autonome.** Tous les envois passent par `sendGuard` [V] :
- la liste d'opposition et le validateur d'affirmations s'appliquent **toujours** ;
- la suspension, les week-ends et les plafonds ne s'appliquent qu'aux **envois de prospection** (premiers emails et relances, étapes 0 à 9) ;
- une réponse à une personne qui a écrit (étape 30) et les confirmations et rappels de RDV (étapes 20 et 21) restent donc possibles pendant la suspension de la prospection.

**Approbation, file et envoi sont trois états distincts.** « Approuvé » = votre accord sur le texte ; « En file d'envoi » = approuvé, attend le clic « Envoyer » (aucun envoi automatique, `sendDraftBySmtp` n'est appelé que depuis l'interface [V]) et, pour la prospection, la levée de la suspension ; « Envoyé » = **accepté par le serveur** SMTP, sans preuve de remise.

**Règle IA (décision du 28/12/2026, phase 3.2).** La règle « IA uniquement sur demande » est **remplacée** par une matrice par fonction (voir `phase3/UX_INTERACTION_RULES.md` § 5 ter et l'écran Paramètres › Intelligence artificielle). L'automatisme est permis pour la recherche, l'analyse, le score, la classification, l'analyse des performances et les recommandations ; la préparation des réponses et les premiers messages sont **configurables** ; l'envoi commercial et tout tarif, engagement ou document commercial restent **sous validation humaine non désactivable**. Le comportement actuel du moteur (`inbox.ts`, `candidates.ts`) correspond au réglage par défaut « automatique » : **l'écart moteur précédemment signalé est levé, sans aucune modification du moteur**. Toute sortie IA reste marquée, passe par le validateur et doit être relue ; sans clé ou budget atteint, les modèles déterministes prennent le relais (« Rédigé sans IA »).

### 5.5 Opportunités (et Sales Studio)

**Vues :** Pipeline (Kanban), Liste, Prévisions.

- **Fiche opportunité :**
  - en-tête : entreprise, étape, montant (ou « inconnu »), probabilité de l'étape, date de signature prévue, prochaine action ;
  - onglets : **Vue d'ensemble · Sales Studio · Devis et documents · Historique**.
- **Probabilités (D-5).** Une seule règle : `pipeline_stages.default_probability`. Le montant pondéré = montant connu × probabilité de l'étape. Les opportunités sans montant sont comptées à part (« 3 sans montant »).
- **Prévisions.** Par mois de date de signature prévue : somme pondérée, somme brute, nombre sans montant ou sans date. Le libellé « prévisionnel, non garanti » est permanent.
- **Gagnée.** Confirmation, puis proposition « Créer le projet » (modèle pré-sélectionné selon les prestations). **Perdue :** motif obligatoire.

**Sales Studio** (onglet de l'opportunité ; accessible depuis la fiche entreprise via le choix ou la création d'une opportunité) :

| Étape | Contenu | Réutilisation | Nouveau |
|---|---|---|---|
| 1. Préparation | Briefing : faits vérifiés, historique, audit du site, questions, arguments, objections | `meetingBriefing`, `auditReport` [V] | Rattachement à l'opportunité |
| 2. Découverte | Champs fixes de la phase 3, plus des questions configurables : situation, besoins, objectifs, budget, décisionnaire, délais, contraintes, notes | `saveQualification` [V] | `discovery_answers`, modèle de questionnaire (Paramètres) |
| 3. Présentation | Éditeur par blocs (12 types), modèles, ordre, aperçu, plein écran, clavier, notes privées, minuteur, diapositive suivante, fenêtre publique, import et export PDF | `pdf-lib`, `pdfjs-dist`, `WebviewWindow` [V] | `sales_decks`, `sales_slides`, lecteur, mode présentateur |
| 4. Offre | Catalogue, options, quantités, prix, remises dans les limites autorisées, récurrent, acompte, modalités ; total en direct | `catalog.ts`, `lib/money.ts`, `contracts.ts` [V] | `offer_configs`, configurateur |
| 5. Devis | Brouillon pré-rempli, contrôles, aperçu, finalisation manuelle, envoi manuel, signature | `quotes.ts`, `checkBeforeIssue`, `signatures.ts` [V] | Lien avec la session |
| 6. Conclusion | Compte rendu, objections, décisions, prochaines étapes, relances, **proposition** de changement d'étape, brouillon de récapitulatif | `activities.ts`, `emails.ts` [V] | `sales_notes` |

**Instantanés et versions présentées (correction 9) :**
- Chaque projection crée un enregistrement `sales_presentations` : session, version figée du deck (JSON rendu et empreinte SHA-256, sur le modèle de `docgen.ts`), début, fin, mode (deux écrans ou un écran sécurisé), liste des diapositives **réellement affichées** avec leur horodatage.
- L'offre montrée est figée de la même manière dans `offer_configs` (version et empreinte).
- Si le deck est modifié entre deux projections, une nouvelle version est créée : les précédentes ne sont jamais réécrites.

**Reprise et navigation libre (corrections 4 et 5) :**
- La session est enregistrée en continu : chaque champ, chaque diapositive, l'étape et la position courantes.
- Une session interrompue (fermeture, plantage, coupure) reste « en cours ». Elle est proposée à la reprise sur l'opportunité et sur l'Accueil le jour du RDV, et rouvre à la dernière étape et à la dernière diapositive.
- Les 6 étapes sont **librement accessibles dans n'importe quel ordre**. Chaque étape affiche son état (vide, partiel, complet). Aucune étape n'est bloquante, sauf deux cas :
  - « Préparer le devis » exige au moins une ligne d'offre, et l'étape explique ce qui manque ;
  - la finalisation du devis garde les contrôles de `checkBeforeIssue`.

**Hors connexion (correction 6) :**
- Les decks n'utilisent que des ressources locales : images dans le dossier de données (`files.rs`), police Inter **embarquée** dans l'application (aucune police distante), PDF importés convertis en images locales, captures d'audit stockées localement.
- L'action « Préparer pour présenter » vérifie qu'aucune ressource ne manque et qu'aucune n'est distante. Elle signale tout bloc incomplet.
- La présentation ne fait **aucun appel réseau**. Les suggestions IA sont produites avant, jamais pendant.

**Protection des notes privées (corrections 7 et 8) : trois barrières indépendantes.**
1. **Cloisonnement des données.** Les notes ne sont envoyées qu'à la fenêtre présentateur. La fenêtre publique reçoit uniquement le rendu de la diapositive, sans aucun champ « notes » dans ses données ni dans son DOM. C'est vérifiable par un test automatique.
2. **Protection contre la capture.** La fenêtre présentateur est créée avec l'option Tauri `contentProtected`, qui exclut la fenêtre des captures et des partages d'écran sous Windows (`WDA_EXCLUDEFROMCAPTURE`) et sous macOS (`NSWindowSharingNone`). **Hypothèse à prouver au prototype** : sur les versions récentes de macOS, certains outils de capture ne respectent pas ce réglage. On ne s'appuie donc jamais **uniquement** sur cette barrière.
3. **Mode « un écran sécurisé ».** Il est activé par défaut quand un seul écran est détecté, et il est toujours disponible :
   - pas de fenêtre présentateur ;
   - aucune note rendue nulle part à l'écran ;
   - minuteur neutre (durée écoulée seulement) ;
   - navigation au clavier identique.

   Les notes sont disponibles en **fiche imprimable** (PDF « notes du présentateur ») préparée avant le RDV et jamais affichée pendant la présentation.

En mode deux écrans, avant d'ouvrir la fenêtre présentateur, un rappel s'affiche : « Partagez uniquement la fenêtre "Signal Desk — Présentation", jamais l'écran entier ».

**Notes privées :** elles ne sont envoyées qu'à la fenêtre présentateur. La fenêtre publique reçoit uniquement l'identifiant de la diapositive et son rendu. C'est un test d'acceptation dédié.

**IA :** propositions marquées « suggestion », avec les sources affichées, passées au validateur `messageGuard`. Validation obligatoire avant d'entrer dans le deck présenté.

### 5.6 Clients

**Vues de liste :** Tous, Prospects validés, Clients actifs, Anciens clients, Partenaires. Ce sont des filtres enregistrés sur `companies`, sans duplication.

**Fiche relation (5 onglets maximum, CDC § 14) :**

| Onglet | Contenu |
|---|---|
| Vue d'ensemble | Coordonnées, contacts, statut de relation, CA signé, encaissé et créances, prochaines actions, renouvellements, prestations actives |
| Activité | `v_interactions` complet (y compris l'historique de la piste de l'agent : observations, messages, réponses) |
| Opportunités et projets | Affaires (toutes étapes), projets, abonnements |
| Documents | Contrats, devis et factures (PDF), pièces jointes, documents verrouillés |
| Facturation | Devis, factures, paiements, relances |

Les actions de l'en-tête sont réduites à une action principale, « Nouvelle opportunité », et à un menu.

### 5.7 Projets

**Vues :** Liste, Kanban (par statut de projet), Charge (tâches à échéance).

- **Fiche projet :** tâches (un niveau de sous-tâches), priorités, échéances, jalons, livrables, temps estimé et réel, documents, notes, abonnement de maintenance lié, rentabilité indicative.
- **Rentabilité indicative.** Formule : (montant facturé HT − dépenses affectées) ÷ heures réelles = taux horaire effectif. Elle est affichée avec la mention « indicatif » et reste vide si le temps est inconnu.
- **Modèle par défaut « Site vitrine ».** Jalons : Cadrage → Maquette → Validation maquette → Intégration → Contenus → Recette → Mise en ligne → Formation. Livrables : maquette, site, accès, documentation. Le temps estimé est à valider par le fondateur. Il s'appuie sur `project_templates` [V].

### 5.8 Facturation

**Vues :** Devis, Factures, Contrats et abonnements. Les paiements sont affichés dans chaque facture, et la liste globale est dans Finances.

Les moteurs existants sont conservés à l'identique : numérotation, immuabilité, contrôles, documents figés, empreintes, journal, signatures.

**Ajouts :**
- **Relances de paiement assistées.** Elles sont proposées dans les actions prioritaires et préparées, jamais envoyées seules. L'interrupteur fantôme `payment_reminders_auto` [V] sera soit branché sur cette **proposition**, soit masqué.
- **Libellés selon le régime de TVA.** En franchise, l'interface affiche « Net à payer » et « TVA non applicable », comme le PDF.

### 5.9 Finances

**Vues :** Synthèse, Trésorerie, Micro-entreprise.

| Vue | Contenu |
|---|---|
| Synthèse | CA signé / facturé / encaissé (trois montants toujours distincts), créances, impayés, revenus récurrents mensuels, dépenses du mois, rentabilité par prestation |
| Trésorerie | Solde renseigné (date). Encaissements prévus (factures émises non payées et échéances d'abonnements) ; dépenses prévues (dépenses récurrentes saisies, cotisations estimées). Courbe **réel en trait plein, projection en pointillé** |
| Micro-entreprise | Échéances URSSAF, CA à déclarer, plafonds, livre des recettes. **Estimation des cotisations masquée** tant que le type d'activité (BNC ou BIC) n'est pas renseigné, avec un lien vers le réglage |
| Dépenses (sous-vue de la Synthèse) | Saisie rapide, catégorie, justificatif, rattachement facultatif à un projet |

Aucune connexion bancaire. La mention « Signal Desk ne remplace pas un expert-comptable » figure dans la vue Micro.

### 5.10 Paramètres

Navigation latérale en 11 sections, avec un champ de recherche dans les réglages en tête :

| Section | Contenu | Origine |
|---|---|---|
| Général | Langue, démarrage, notifications | `Settings.tsx` |
| Entreprise | Identité, SIRET, **email (vérification qarvo, D-11)**, réalisations vérifiées | `Settings.tsx` |
| Catalogue et tarifs | Prestations, offres commerciales | `Catalog.tsx`, `prospecting.offers` |
| Documents et modèles | Modèles PDF / DOCX, modèles d'emails, trame de contrat (texte juridique verrouillé) | `Templates.tsx`, `TemplateDesigner.tsx` |
| Email et agenda | SMTP, IMAP, agenda iCal, lien de prise de RDV | `Settings.tsx`, `AgentPage.tsx` |
| Prospection et IA | Activation de l'agent, suspension, plafonds (lecture et modification confirmée), horaires, RGPD et conservation, clés (trousseau, **PageSpeed migrée**), budget IA, modèle IA. Essentiel et Avancé | Réglages de `AgentPage.tsx` (90 champs) |
| Facturation | Numérotation, mentions, TVA, conditions, relances | `Settings.tsx` |
| Apparence | Thème clair, sombre ou système, densité | `Root.tsx` |
| Sécurité | Mot de passe, verrouillage, trousseau | `security.ts` |
| Sauvegardes | Créer, vérifier, restaurer, automatique, chiffrement | `backup.rs` |
| Diagnostics et maintenance | Journal réseau, réanalyse sélective, état de la base, **zone de danger** isolée (« Repartir de zéro » pour l'agent, avec double confirmation et sauvegarde préalable) | `AgentPage.tsx`, `CampaignsTab.tsx` |

## 6. Éléments transverses

### 6.1 Recherche universelle et palette (⌘K)

- **Recherche.** Entreprises, contacts, opportunités, devis, factures, projets, pistes, documents (`search.ts` [V], étendu).
- **Commandes.** « Nouveau devis pour… », « Aller à Messagerie », « Basculer le thème », « Sauvegarder maintenant ».
- **Recherche dans les paramètres.**

### 6.2 Notifications

Une seule source (`computeNotices` [V]), classée selon la règle unique ; chaque notification ouvre son contexte. Les **succès** passent par une notification discrète non bloquante : la modale `Celebrations` est remplacée.

### 6.3 États standards

Chaque liste ou fiche a un état de chargement (squelette), un état vide (explication et action) et un état d'erreur (message compréhensible et « Réessayer »). Une donnée inconnue s'affiche « — » avec une info-bulle.

### 6.4 Questions de découverte par défaut (D-6)

1. Activité et clientèle cible.
2. Présence en ligne actuelle et satisfaction.
3. Origine des clients aujourd'hui.
4. Objectif principal (appels, devis, image, recrutement).
5. Délai souhaité.
6. Budget envisagé (fourchette).
7. Décisionnaire et autres intervenants.
8. Contenus disponibles (textes, photos, logo).
9. Contraintes (nom de domaine, hébergement, outils existants).
10. Critères de choix d'un prestataire.

## 7. Composants réutilisés tels quels

Ils sont testés et indépendants de l'interface [V] :
- `src/domain/prospecting/**` ;
- `quotes.ts`, `invoices.ts`, `docCommon.ts`, `facturx.ts`, `signatures.ts`, `signedRevenue.ts`, `receiptsLedger.ts`, `micro.ts`, `catalog.ts`, `contracts.ts`, `agreements.ts`, `contractTemplate.ts`, `documents.ts`, `templates.ts`, `docgen.ts` ;
- `lib/money.ts`, `pdf/*` ;
- `companies.ts` (doublons, import CSV), `activities.ts`, `projects.ts`, `search.ts`, `notifications.ts`, `security.ts` ;
- tout le Rust (`net.rs`, `services.rs`, `mailbox.rs`, `backup.rs`, `files.rs`, `convert.rs`, `db.rs`).

**À restructurer sans réécrire :**
- `prospectStatus.ts` (relation et étape), `pipeline.ts` (probabilité unique, montant inconnu) ;
- `performance.ts` et `reports.ts`, fusionnés en un service d'indicateurs ;
- `settings.ts` (cache, clé PageSpeed vers le trousseau).

**À reconstruire :**
- la couche d'état de l'interface (`ui/core/app.tsx` : `useData` et `run`) ;
- les composants (`ui/components/*`) et toutes les pages.

## 12. Modules de gestion (ajout v1.3, phase 3.2)

Maquettes : `phase3/index.html`, routes listées dans `phase3/MOCKUP_INDEX.md` § 3.2. Principes communs : **une seule fiche entreprise** (prospect, opportunité et client sont des états de la même entité, jamais des copies) ; **provenance affichée** de chaque chiffre (Réel = calculé depuis des documents et paiements enregistrés ; Saisi = valeur entrée à la main ; Estimation = calcul, jamais un résultat garanti) ; **moteurs existants réutilisés** (devis, factures, avoirs, contrats, projets, livre des recettes, micro-entreprise, Factur-X, signatures).

### 12.1 Objectifs
Périodes mois, trimestre, année. Huit indicateurs : CA signé (devis acceptés), CA facturé (factures émises, avoirs déduits), CA encaissé (paiements datés), revenus récurrents (contrats actifs), nouveaux clients (premier devis accepté), RDV qualifiés (4 critères de la conclusion Sales Studio), devis envoyés, signatures. Historique sur 6 mois. **Calculateur d'effort** : objectif − déjà signé − pipeline pondéré (affaires « Offre envoyée » et « Négociation » prévues dans la période) → clients ÷ panier moyen → RDV ÷ taux RDV→signature → réponses ÷ taux réponse→RDV → messages ÷ taux de réponse positive → par jour ouvré. Chaque hypothèse indique sa source ; une valeur mesurée n'est proposée qu'au-delà de 10 observations. Le plafond de 20 nouveaux contacts par jour n'est jamais modifié : s'il est dépassé, des leviers sont proposés. Découpage hebdomadaire et quotidien. Nouvelle table `objectives` (période, indicateur, cible, hypothèses).

### 12.2 Clients
Liste filtrée sur la table entreprises existante (statut dérivé : client dès un devis accepté). Fiche 360° : faits (signé, facturé, encaissé, créances, récurrent), prochaines actions, projets, prestations souscrites, contacts, échéances, documents, activité, fidélisation (maintenance, avis, renouvellements). Aucune donnée recopiée : tout est lu depuis devis, factures, projets, activités.

### 12.3 Projets
Vues Kanban (statuts existants de `projects.ts`), liste, modèles. Fiche : jalons, tâches et sous-tâches (table `activities`, priorités et statuts existants), livrables, notes, documents, **temps saisi** (minuteur optionnel, nouvelle table `time_entries`), budget, rentabilité estimée puis réelle à la clôture, maintenance et renouvellements. Modèles existants réutilisés (« Création de site Internet », « Audit SEO », « Optimisation Google Business Profile ») ; leurs estimations d'heures sont à valider.

### 12.4 Facturation
Vue générale, devis et signatures, factures et avoirs, abonnements, paiements, échéances et retards, relances, aperçu, brouillons. **Transformation d'un devis accepté** : boîte de dialogue listant les actions (opportunité gagnée, projet depuis un modèle, facture d'acompte en brouillon, solde proposé au jalon, maintenance à proposer) ; le passage en client est automatique ; rien n'est émis ni envoyé. Invariants inchangés : numérotation chronologique, document émis non modifiable, correction par avoir, PDF figé et empreinte, journal.

### 12.5 Finances
Synthèse (CA signé, facturé, encaissé, créances, récurrent, dépenses, résultat indicatif), trésorerie (soldes saisis, rapprochement avec écart non expliqué affiché, projection en pointillés hors cotisations et retraits), micro-entreprise (déclaration, livre des recettes, seuils, échéances administratives), rentabilité par client et par projet (vide si le temps est incomplet), exports. **Aucune connexion bancaire.** Cotisations non estimées tant que le type d'activité n'est pas renseigné ; les taux de `micro.ts` restent des valeurs de référence à vérifier. Nouvelles tables `expenses`, `cash_snapshots`.

### 12.6 Paramètres
Onze catégories : Entreprise, Catalogue et tarifs, Documents et modèles, Messagerie et signatures, Agent de prospection, Intelligence artificielle, Automatisations, Intégrations, Apparence et préférences, Données et sauvegardes, Sécurité. Chaque page sépare « Essentiel » et « Avancé » (replié). Les 13 sections actuelles de `Settings.tsx` sont toutes reprises (correspondance dans `phase3/PHASE32_CONSISTENCY_REPORT.md` § 5).

### 12.7 Parcours de bout en bout
Prospect → Conversation → RDV → Opportunité → Sales Studio → Devis → Signature → Client → Projet → Facturation → Encaissement → Fidélisation. Nature de chaque transition (automatique, avec confirmation, manuelle) : `phase3/PHASE32_CONSISTENCY_REPORT.md` § 2 et écran « Parcours de référence ».

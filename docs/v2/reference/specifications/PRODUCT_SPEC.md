# Signal Desk 2.0 — Spécification produit

Phase 2 : conception fonctionnelle. Version 1.3 du 28/12/2026 (règle IA par fonction et modules de gestion, voir le § 12). Version 1.2 (cohérence alignée sur le raffinement des maquettes, voir le § 11). Version 1.1 du 27/12/2026. **Phase 2 validée par le fondateur, sous réserve des corrections intégrées dans cette version** (voir le § 10).

**Sources :**
- le cahier des charges V1.0 (noté **CDC**) ;
- les cinq audits de phase 1 : `AUDIT_PRODUIT`, `INVENTAIRE_FONCTIONNEL`, `AUDIT_TECHNIQUE`, `AUDIT_UX_UI`, `FAISABILITE_SALES_STUDIO`.

**Documents liés :**
- `FUNCTIONAL_ARCHITECTURE.md` (modèle et modules) ;
- `USER_FLOWS.md` ;
- `SCREEN_INVENTORY.md` ;
- `ACCEPTANCE_CRITERIA.md` ;
- `IMPLEMENTATION_ROADMAP.md`.

**Légende des niveaux de preuve :**
- **[V]** fait vérifié (code lu, test exécuté, rendu observé) ;
- **[H]** hypothèse ;
- **[R]** recommandation de conception ;
- **[D-n]** décision encore nécessaire (liste au § 9).

Aucun développement n'a été réalisé. Le code, la base, les campagnes, les dépendances et la version installée sont inchangés.

---

## 1. Vérification préalable de la branche de référence

| Contrôle | Résultat |
|---|---|
| Branche `claude/phase3-conversion` | HEAD local = distant = `a9ef5c91a91c` [V] |
| Arbre de travail | Propre [V] |
| Tests TypeScript (`vitest run`) | 233 réussis, 4 ignorés (réseau réel, exécutés en CI) [V, 27/12/2026] |
| Typage (`tsc --noEmit`) | Aucune erreur [V] |
| CI Windows et macOS sur `a9ef5c9` | Verte (run 52148294985) [V] |
| Version installée chez le fondateur | 0.13.1, compilée depuis `ddf2cc0` ; `a9ef5c9` n'est pas installée [V] |

La branche est **apte à servir de base à la V2**, sous réserve de la décision D-1 sur la stratégie de fusion.

## 2. Vision

Signal Desk 2.0 est le **système d'exploitation commercial** d'un dirigeant indépendant : simple en surface, puissant en profondeur.

Il répond chaque jour à trois questions, dans cet ordre :
1. **Que dois-je faire maintenant** pour signer et encaisser ? (Accueil, Messagerie)
2. **Où en sont mes affaires et mes objectifs ?** (Opportunités, Objectifs)
3. **Ma gestion est-elle à jour et sûre ?** (Facturation, Finances, Projets)

Le produit n'est **pas** un CRM généraliste. Toute fonctionnalité doit servir l'acquisition, la conversion, l'encaissement ou la réduction du temps administratif.

## 3. Indicateurs de réussite et règles de mesure

| Indicateur | Rang | Définition retenue [R] | Source existante | Statut |
|---|---|---|---|---|
| CA signé | Principal | Somme HT des devis acceptés et des contrats signés, dédupliquée | `signedRevenue.ts` [V] | Disponible |
| CA encaissé | Principal | Somme des paiements reçus (date de paiement) | `payments`, `micro.ts` [V] | Disponible |
| RDV qualifiés | Principal | RDV ayant une qualification enregistrée et un besoin confirmé | `meeting_qualifications` [V] | Disponible côté agent ; à étendre aux RDV hors agent |
| Réponses positives | Principal | Réponses classées « intéressé » ou « demande de RDV », avec correction manuelle prioritaire | `inbox_messages.category` [V] | Disponible |
| Taux de signature | Principal | Opportunités **gagnées ÷ opportunités clôturées** (gagnées et perdues), clôturées pendant la période | `opportunities.status` [V] | Calculable ; dénominateur affiché |
| Taux de conversion des RDV | Principal (dérivé) | **Opportunités gagnées ÷ opportunités ayant eu au moins un RDV qualifié**, ces RDV ayant eu lieu pendant la période. Indicateur **distinct** du taux de signature : il mesure l'efficacité des rendez-vous, et sert au calcul des objectifs | qualifications et opportunités | Calculable ; dénominateur affiché |
| Temps administratif | Principal | Temps saisi dans la catégorie « administratif » | Aucune [V] | **Nouveau.** Inconnu tant que rien n'est saisi (voir § 8, contradiction C-6) |
| Rentabilité des prestations | Principal | (CA encaissé ou facturé − dépenses affectées) ÷ temps réel, par projet et par prestation | Aucune [V] | **Nouveau.** Dépend du temps et des dépenses |
| Durée des parcours | Principal | Temps médian mesuré par les tests de parcours (laboratoire), sans télémétrie | Aucune | **Nouveau**, mesuré en recette uniquement (D-9) |
| Prospects détectés, emails envoyés | Secondaire | Compteurs | `commercialDashboard` [V] | Disponible, jamais mis en avant |

**Règles transverses de mesure :**
- Chaque taux affiche sa **période** et son **dénominateur**, par exemple « 3 / 12 sur 30 jours ».
- Une valeur **inconnue** s'affiche « — » avec la mention « inconnu », jamais « 0 ».
- Un montant d'opportunité non renseigné est **inconnu**. Il est exclu des sommes pondérées, et le nombre d'opportunités sans montant est signalé.
- « Délivré » n'est affiché que si une preuve existe. Aujourd'hui, Signal Desk ne connaît que « accepté par le serveur » et « rebond » [V], aucune preuve de remise au destinataire. L'interface parle donc d'« acceptés par le serveur ».

## 4. Utilisateur et contexte

- **Utilisateur :** un dirigeant seul, sur Mac (principal) et Windows, en local, sans serveur.
- **Rythme :** une revue le matin, du traitement au fil de l'eau (réponses), des rendez-vous (visio et présentiel), de l'administratif hebdomadaire et une échéance URSSAF trimestrielle.
- **Volume cible :** 20 nouveaux contacts par jour au maximum (plafond existant), des centaines d'entreprises et des dizaines de devis par an.

## 5. Périmètre de la V2

### 5.1 Inclus (CDC § 6 à 18)

Les 10 modules, avec leur contenu détaillé dans `FUNCTIONAL_ARCHITECTURE.md` :

| Groupe | Modules |
|---|---|
| Pilotage | Accueil, Objectifs |
| Acquisition et ventes | Prospection, Messagerie, Opportunités (dont Sales Studio) |
| Gestion | Clients, Projets, Facturation, Finances |
| — | Paramètres |

S'y ajoutent les éléments transverses : recherche universelle, palette de commandes, notifications, thèmes clair et sombre, raccourcis macOS et Windows.

### 5.2 Exclus

- Signal Intelligence transversal.
- Import et export PPTX.
- Analyses prédictives avancées.
- Nouvelles intégrations, connexion bancaire.
- Multi-utilisateur, Gantt, gestion des ressources.
- Éditeur libre de diapositives.
- Automatisation LinkedIn.
- Tout envoi autonome.

### 5.3 Optionnel (jamais bloquant pour la recette)

- Raccourcis avancés de liste (j/k).
- Vues enregistrées personnalisées au-delà des trois vues standards.
- Suggestions IA dans Sales Studio : sans clé, des modèles déterministes s'appliquent.
- Taux calculés automatiquement dans Objectifs (au départ, la saisie manuelle suffit).
- Choix de l'écran en mode présentateur.
- Minuteur de présentation configurable.

## 6. Principes produit (contraignants)

1. **Une action principale par écran**, toujours au même endroit (en haut à droite de l'en-tête de page).
2. **Aucune fonctionnalité dupliquée.** Chaque donnée a un écran « propriétaire » ; les autres écrans y renvoient.
3. **Aucune ressaisie.** Toute information connue (entreprise, contact, découverte, offre) pré-remplit l'étape suivante.
4. **Affichage progressif.** Les réglages essentiels sont visibles, les réglages avancés repliés, les actions destructrices isolées.
5. **Priorisation par valeur commerciale**, selon la règle unique de `FUNCTIONAL_ARCHITECTURE.md` § 4.
6. **Vérité des données.** Inconnu ≠ zéro ; chaque projection est marquée « estimation » ; aucune référence client inventée.
7. **Validation humaine.** Envoi, finalisation, signature, changement d'étape automatique, suppression : toujours confirmés.
8. **Rien de bloquant sans raison.** Pas de fenêtre de célébration bloquante : les succès s'affichent dans une notification discrète.
9. **Accessibilité.** Contraste AA, tout est utilisable au clavier, focus visible, aucun élément cliquable non interactif.
10. **Continuité.** La version 0.13.x reste utilisable pendant toute la refonte ; la V2 ne touche jamais la base de production avant la bascule validée.

## 7. Exigences non fonctionnelles

| Domaine | Exigence |
|---|---|
| Données | Migrations additives uniquement, sauvegarde automatique avant migration, restauration testée, aucune suppression de données existantes |
| Isolation du développement | Identifiant d'application distinct (`fr.signaldigital.signaldesk.dev`), donc dossier de données et service de trousseau distincts. Aujourd'hui, les deux valent `fr.signaldigital.signaldesk` [V, `tauri.conf.json`, `services.rs` `KEYRING_SERVICE`]. Ni SMTP, ni IMAP, ni tâches automatiques en développement (interrupteur côté Rust, non contournable depuis l'interface) |
| Performances [R] | Changement d'écran perçu en moins de 300 ms sur la base réelle ; aucune action utilisateur ne recharge toutes les données ; un module chargé à la demande |
| Sécurité | Préservation intégrale des protections existantes ; clé PageSpeed dans le trousseau ; durcissement progressif (accès aux fichiers et SQL), sans régression |
| Conformité | Aucune mention « certifié » ou « conforme » sans preuve. Facturation électronique et valeur probante des signatures : validation externe obligatoire |
| Coûts | Aucun abonnement nouveau. L'API IA reste facturée à l'usage avec son budget existant |
| Qualité | Tests de parcours d'interface en CI, en plus des 233 tests métier et des 25 tests Rust actuels |
| Versionnement | 0.13.x : production actuelle (correctifs seulement) ; 2.0.0-alpha.n : V2 en développement ; jamais deux applications avec le même identifiant |

## 8. Cohérence du périmètre et contradictions relevées

| # | Constat | Analyse | Résolution proposée |
|---|---|---|---|
| C-1 | « Ne pas créer d'opportunités à 0 € » alors que la base en contient déjà (`opportunities.is_auto = 1`, créées par `syncOpportunity`) [V] et que le schéma impose `amount_cents NOT NULL DEFAULT 0` [V] | Le zéro actuel signifie « inconnu » | [R] Ajouter `amount_known` (ou `amount_cents_v2` nullable). Les opportunités automatiques existantes sont **conservées** et reclassées en « piste sans affaire » dans l'affichage, sans suppression. **D-3** |
| C-2 | Le CDC demande d'abandonner deux échelles concurrentes, mais propose des étapes (« À qualifier », « Contact établi ») qui recouvrent les statuts commerciaux actuels (« à contacter », « contacté », « RDV ») [V, `prospectStatus.ts`] | Le recouvrement vient de ce que la prospection avant toute affaire est aujourd'hui modélisée comme une étape | [R] **Statut de relation** (entreprise) : Piste, Prospect, Client, Ancien client, Partenaire, plus l'indicateur « Ne plus contacter ». **Étape d'affaire** (opportunité) : à partir de « Contact établi ». « À qualifier » devient une étape d'opportunité **uniquement si une affaire est identifiée**. **D-2** |
| C-3 | Navigation à 10 entrées, mais « Appels du jour », « Rapports de l'agent », « Opposition et RGPD » et « Journal réseau » n'ont pas de place désignée | — | [R] Appels → Messagerie, vue « Appels ». Rapports → Prospection, Performances. Oppositions → Prospection, Performances (registre en lecture et ajout) et Paramètres, Prospection et IA (règles). Journal réseau → Paramètres, Diagnostics |
| C-4 | Diapositive « Réalisations vérifiées », alors qu'aucune réalisation client réelle n'existe (celles du site sont conceptuelles) [V, phase 3] | Risque d'affirmation non prouvée | [R] Type de bloc disponible mais **vide et masqué à la présentation** tant qu'aucune réalisation n'est marquée « vérifiée » (avec preuve : URL, accord du client). Pas de nouveau module : une liste dans Paramètres, Entreprise |
| C-5 | « Messages délivrés lorsque disponible » | Aucune donnée de remise n'existe | Libellé « acceptés par le serveur », plus les rebonds ; « délivrés » reste vide (inconnu) |
| C-6 | Indicateur principal « temps administratif », sans aucune saisie du temps hors projet | Il faudrait une saisie de temps générale, ce qui alourdit l'usage | [R] Le temps est saisi sur les tâches, avec une catégorie « Administratif » (tâche interne, sans client) ; affiché « inconnu » si rien n'est saisi. **D-4** (saisie manuelle acceptée ou indicateur différé) |
| C-7 | « Éviter les nouveaux abonnements » contre la recommandation de phase 1 de signer les binaires (certificat Apple : abonnement annuel) | Contradiction réelle | [R] Ne pas signer en V2.0 ; conserver l'installation actuelle. **D-8** |
| C-8 | « Maintenance » et « Renouvellements » demandés dans Projets **et** dans Facturation (facturation récurrente), et « Renouvellements » dans Clients | Risque de doublon | [R] **Contrat de maintenance** = facturation récurrente (propriétaire : Facturation, table `contracts`). Projets affiche les maintenances liées en lecture et crée les tâches de maintenance. Clients affiche les échéances de renouvellement en lecture |
| C-9 | Le mot « Contrat » désigne deux objets : `agreements` (contrats signés) et `contracts` (facturation récurrente) [V] | Confusion existante | [R] Vocabulaire de l'interface : « Contrats » = documents contractuels signés ; « Abonnements » ou « Facturation récurrente » = échéanciers. Les tables ne sont pas renommées |
| C-10 | Accueil « quatre indicateurs principaux », alors que le CDC liste huit indicateurs principaux | — | [R] Accueil : CA signé du mois, CA encaissé du mois, RDV qualifiés sur 30 jours, réponses positives sur 30 jours. Les quatre autres vont dans Objectifs et Finances |
| C-11 | Objectifs « calcul du nombre de prospects à contacter », et plafond de 20 par jour non modifiable | Le calcul peut dépasser le plafond | Conforme au CDC : afficher l'écart et proposer des leviers (taux, panier, segments, récurrent), sans jamais relever le plafond |
| C-12 | « Questionnaire configurable », alors que la qualification de phase 3 a des champs fixes (`meeting_qualifications`) [V] | — | [R] Les champs fixes sont conservés (rétrocompatibilité) ; les questions configurables s'y ajoutent (`discovery_answers`) |
| C-13 | La recette demande des tests de parcours, mais les fonctions réseau (agent, SMTP) n'existent pas dans le mode navigateur [V] | — | [R] Tests de parcours sur le mode démonstration, avec une plateforme simulée. Une recette manuelle sur l'application de développement isolée complète les fonctions réseau |

| C-14 | Le CDC demande de « masquer la tournée sans déclencher simultanément deux mécanismes concurrents ». Or la tournée (`runner.ts`) **est** le moteur qui exécute les campagnes, et elle lance aussi, à chaque passage, une recherche générale hors campagne (étape 3, `discoverCompanies`) [V] | Aujourd'hui, les deux mécanismes tournent ensemble dès qu'une campagne est active. On ne peut pas « masquer la tournée » sans masquer les campagnes | [R] Garder le moteur, désactiver uniquement la recherche générale quand une campagne existe (`legacy_discovery`), voir `FUNCTIONAL_ARCHITECTURE.md` § 5.3. **Point à vérifier sur la version en service** : la recherche générale s'est probablement exécutée en parallèle des pilotes le 27/12 si l'agent était activé [H]. **D-13** |

Les autres points du CDC sont jugés **cohérents** entre eux et avec les audits.

## 9. Décisions encore nécessaires

| # | Décision | Recommandation | Bloque |
|---|---|---|---|
| ~~D-1~~ | ✅ **Validée** : branche V2 indépendante depuis `a9ef5c9`, sans fusion. Création prévue au lot 0, donc pas encore faite. Ancienne formulation : stratégie de branche : créer `v2/main` depuis `a9ef5c9` sans fusionner dans la branche par défaut, ou fusionner d'abord les phases 1 à 3 dans `claude/focused-pascal-7du1tm` | Créer une branche V2 depuis `a9ef5c9`, sans fusion pour l'instant | Lot 0 |
| D-2 | Vocabulaire : statuts de relation (5 et un indicateur) et étapes d'affaire (7 et 1 ; voir C-2) | Celui proposé dans `FUNCTIONAL_ARCHITECTURE.md` § 3 | Lot 1 |
| D-3 | Sort des opportunités automatiques existantes à 0 € | Conservées, masquées du pipeline et visibles dans l'historique de l'entreprise | Lot 1 |
| D-4 | Saisie du temps : manuelle (minuteur facultatif) sur les tâches, catégorie administrative | Oui, manuelle, avec un minuteur facultatif | Lot 6 |
| D-5 | Probabilités : par étape (règle unique) ou ajustables par opportunité | Par étape uniquement ; une exception manuelle est tracée mais **exclue** des prévisions | Lot 3 |
| D-6 | Liste des questions de découverte par défaut | Proposition dans `FUNCTIONAL_ARCHITECTURE.md` § 6.4 | Lot 4 |
| D-7 | Remises maximales autorisées dans le configurateur | Remise maximale de 10 % sans confirmation, au-delà sur confirmation | Lot 5 |
| D-8 | Signature des binaires (abonnement) | Non pour la V2.0 | Lot 8 |
| D-9 | Mesure de la durée des parcours : en recette uniquement, sans télémétrie | En recette uniquement | Lot 0 |
| D-10 | Bascule de la production vers la V2 : critères, date, sauvegarde | Après la recette complète du lot 7, avec une sauvegarde chiffrée vérifiée et la 0.13.x conservée en secours | Lot 8 |
| D-11 | Adresse email sur les documents (`qarvo-digital.fr`) : vérification par le fondateur dans sa base réelle | À vérifier avant le prochain devis | Aucun (urgent, hors V2) |
| D-13 | Recherche générale hors campagne : la désactiver dès maintenant dans la 0.13.x (correctif de réglage), ou seulement en V2 | Seulement en V2 (gel des développements), mais à surveiller : quota `daily_candidates` visible dans les réglages actuels | Lot 2 |
| D-12 | Ordre des lots P1 : Messagerie avant Opportunités, ou l'inverse | Messagerie d'abord (réponses positives = priorité 1 de l'Accueil) | Lot 3 |


## 10. Validation de la phase 2 : décisions et corrections intégrées (v1.1)

### 10.1 Décisions du fondateur

| # | Décision validée | Intégration |
|---|---|---|
| D-1 | Branche V2 indépendante depuis `a9ef5c9`, sans fusion dans la branche principale | Lot 0. **Branche non créée** à ce stade (le lot 0 n'est pas autorisé) |
| D-2 | Statuts de relation et étapes commerciales proposés | `FUNCTIONAL_ARCHITECTURE.md` § 3 |
| D-3 | Opportunités automatiques historiques conservées ; seules celles qui ne représentent **aucune affaire réelle** sont masquées | Règle précise au § 10.2-3 et dans `FUNCTIONAL_ARCHITECTURE.md` § 2.4 |
| D-4 | Saisie manuelle du temps, minuteur facultatif | Lot 6 |
| D-5 | Probabilités par étape | `FUNCTIONAL_ARCHITECTURE.md` § 5.5 |
| D-6 | Questionnaire de découverte proposé, personnalisable | `FUNCTIONAL_ARCHITECTURE.md` § 6.4 |
| D-7 | Confirmation obligatoire au-delà de 10 % de remise | AC-SS-17 |
| D-8 | Aucun abonnement pour signer les binaires | Lot 8 |
| D-9 | Mesure des parcours en recette uniquement, sans télémétrie | Lot 8, F14 |
| D-10 | Bascule après recette complète, sauvegarde vérifiée **et autorisation explicite** | Lot 8 |
| D-11 | Adresse Qarvo vérifiée séparément | Hors V2 (fondateur) |
| D-12 | Messagerie avant Opportunités | Lot 3a, puis 3b |
| D-13 | Vérifier la recherche générale dans la version actuelle, sans correctif | **Vérification faite par lecture du code** (§ 10.3) ; aucun correctif |

### 10.2 Corrections fonctionnelles intégrées

| # | Correction demandée | Intégration |
|---|---|---|
| 1 | Distinguer le taux de signature et le taux de conversion des RDV | § 3 (deux indicateurs) ; Objectifs : la formule utilise le taux de conversion des RDV (`FUNCTIONAL_ARCHITECTURE.md` § 5.2) ; AC-OBJ-02 et AC-OBJ-11 |
| 2 | Objectifs restants calculés en tenant compte des résultats déjà obtenus | Calcul sur le **reste à faire** (cible − réalisé) et les jours restants ; AC-OBJ-03 et AC-OBJ-12 |
| 3 | Un montant nul n'est pas automatiquement une fausse opportunité | Seul le critère « aucune affaire réelle » masque une opportunité. Un montant de 0 € saisi manuellement est conservé et affiché ; AC-OPP-03 et AC-OPP-11 |
| 4 | Reprendre une session Sales Studio interrompue | Sauvegarde continue ; statut « en cours » ; reprise à la dernière étape et à la dernière diapositive ; AC-SS-31 |
| 5 | Navigation libre entre les étapes | Étapes non bloquantes, avec leur état de complétude affiché ; AC-SS-32 |
| 6 | Présentation hors connexion une fois les contenus préparés | Tous les contenus (images, polices, PDF importés, captures d'audit) sont stockés localement ; « Préparer hors ligne » vérifie qu'aucune ressource distante ne manque ; AC-SS-33 |
| 7 | Mode sécurisé sur un seul écran | Mode « un écran sécurisé » : aucune fenêtre présentateur, aucune note affichée, minuteur neutre ; notes disponibles uniquement en fiche imprimable préparée à l'avance ; AC-SS-34 |
| 8 | Ne jamais exposer les notes privées lors d'un partage d'écran | Trois barrières (`FUNCTIONAL_ARCHITECTURE.md` § 5.5) : notes jamais envoyées à la fenêtre publique ; fenêtre présentateur protégée contre la capture (option Tauri `contentProtected`, efficacité **à prouver** au prototype) ; mode sécurisé par défaut si un seul écran est détecté ; AC-SS-09, AC-SS-35 |
| 9 | Enregistrer les versions réellement présentées | Chaque projection crée un enregistrement : version figée du deck (empreinte), diapositives affichées avec leur horodatage, offre montrée ; AC-SS-14, AC-SS-36 |
| 10 | Démonstration et validation à chaque lot | Chaque lot se termine par une démonstration et une validation écrite du fondateur avant le lot suivant (`IMPLEMENTATION_ROADMAP.md` § 1 bis) |

### 10.3 D-13 : résultat de la vérification (lecture du code, sans exécution sur votre base)

**Faits vérifiés dans le code de la version installée** (`ddf2cc0` ; `runner.ts` est identique dans `a9ef5c9`) :

1. À chaque passage (manuel, ou automatique une fois par jour si `auto_daily_run`), `runDailyRound` exécute d'abord la **recherche générale** : étape 3, `discoverCompanies` dans `sirene.ts`, sur les secteurs et zones des réglages de l'agent.
   - Elle tourne dès que le quota restant (`daily_candidates`, **50 par défaut**, moins les analyses du jour) dépasse le nombre de pistes « nouvelles » en attente, toutes origines confondues.
   - **Elle ne dépend pas de l'existence de campagnes.**
2. Elle exécute **ensuite** la recherche de chaque campagne active (étape 3 bis, `discoverForCampaign`).
3. L'analyse (étape 4) et la rédaction (étape 5) traitent indistinctement les deux origines.
   - Les messages sont rédigés pour les meilleurs prospects qualifiés dans la limite de `daily_drafts`, triés par score, **qu'ils viennent d'une campagne ou non**.
   - Les pistes générales consomment donc une partie du budget quotidien d'analyse et de rédaction.
4. **À l'envoi** (`assertCanSend` dans `sendGuard.ts`), les messages hors campagne (`campaign_id` nul) sont soumis à :
   - la suspension globale ;
   - les plafonds 20 / 40 ;
   - le week-end et l'espacement ;
   - le validateur d'affirmations ;
   - la confirmation de l'adresse ;
   - la priorité aux relances.

   Ils **ne sont pas soumis** à la règle « campagne active » ni à la validation manuelle des pilotes (`pilotReviewBlock`), qui ne s'appliquent qu'aux messages rattachés à une campagne.
5. Aucun envoi n'est automatique : tout envoi part d'un clic de votre part (`sendDraftBySmtp`, `sendFollowUpBatch`), depuis l'interface.

**Conséquences pour la version en service :**
- Tant que la suspension globale est active, **aucun email ne peut partir**, qu'il vienne d'une campagne ou non.
- Si l'agent est activé, les pistes générales (hors pilotes) continuent d'être collectées, analysées et rédigées. Elles peuvent occuper la file « Messages » à côté des pilotes : c'est probablement une partie des 135 messages en attente observés le 27/12 [H, non vérifié sur votre base].
- Le jour où la suspension sera levée, un message hors campagne pourra être envoyé **sans la validation pilote**, par un simple clic. Cela reste un envoi manuel.

**Non vérifié :** les valeurs réelles de vos réglages (`enabled`, `auto_daily_run`, `daily_candidates`) et la répartition des 135 messages entre pilotes et hors campagne. Pour vérifier sans rien modifier : Agent → Vue d'ensemble, la phrase « La tournée cherche jusqu'à N entreprises par jour » ; Agent → Réglages → « Entreprises analysées par jour » ; Agent → Messages, en regardant la campagne de chaque message.

**Aucun correctif appliqué.** Options possibles, sur votre autorisation uniquement :
- (a) régler « Entreprises analysées par jour » au minimum autorisé. Le champ n'accepte pas 0 (`AgentPage.tsx:313`, bornes 1 à 500), donc la recherche générale serait réduite, mais pas supprimée. Attention : ce quota entre aussi dans le volume d'analyse du jour. C'est un simple réglage, sans code ;
- (b) correctif `legacy_discovery` dans la 0.13.x ;
- (c) attendre la V2.

Avant toute levée de la suspension, je recommande au minimum de ne valider **que des messages de campagne**.

## 11. Cohérence après le raffinement des maquettes (v1.2)

| Sujet | Règle retenue |
|---|---|
| RDV | « RDV planifié » (date fixée) et « RDV qualifié » (tenu, besoin et décideur confirmés) sont deux indicateurs distincts. Les objectifs se fixent en RDV **qualifiés** ; les RDV planifiés sont affichés à part et ne sont jamais déduits. |
| Envoi | Trois états : **approuvé** (votre accord sur le texte), **en file d'envoi** (attend le clic « Envoyer » et, pour la prospection, la levée de la suspension), **envoyé** (accepté par le serveur). |
| Piste suivante | On ne passe à la piste suivante qu'après avoir approuvé le premier message ou l'avoir explicitement reporté. |
| IA | Matrice par fonction (décision du 28/12/2026) : automatique pour recherche, analyse, score, classification, performances, recommandations ; configurable pour premiers messages et préparation des réponses ; sur demande pour préparation des RDV et présentations ; validation humaine non désactivable pour l'envoi commercial, les tarifs, engagements et documents. Moteur actuel conforme au réglage par défaut, non modifié. |
| Règles d'envoi | Pendant la suspension : premiers emails et relances bloqués ; réponses aux personnes qui ont écrit, confirmations et rappels de RDV possibles ; opposition et validateur toujours appliqués (`sendGuard.ts`). |
| Scores | Prioritaire ≥ 70, À explorer 50 à 69, Faible < 50, Bloqué = critère éliminatoire quel que soit le score. |
| Montants | « Montant inconnu » ≠ 0 €. Les inconnus sont exclus des totaux et du pondéré, et comptés à part. |

## 12. Phase 3.2 : modules restants et règle IA (ajout v1.3)

### 12.1 Règle IA par fonction

| Fonction | Mode | Réglage proposé | Moteur actuel (lu, non modifié) | Garde-fous conservés |
|---|---|---|---|---|
| Recherche de prospects | Automatique | — | Conforme pour les campagnes actives ; recherche générale désactivée | Plafonds, horaires, liste d'opposition |
| Analyse et enrichissement | Automatique | — | Conforme | Aucune affirmation sans source ; donnée non mesurée = « inconnue » |
| Qualification et score | Automatique | — | Conforme | Prioritaire ≥ 70 ; critères éliminatoires |
| Premiers messages | Automatique, **configurable** | Modèles de campagne (défaut) ou IA | Campagnes : modèles ; hors campagne : IA si activée (`candidates.ts`) | Validateur d'affirmations ; approbation de chaque message |
| Classification des réponses | Automatique | — | Conforme | Catégorie toujours corrigeable |
| Préparation des réponses | **Configurable** | Automatique (défaut, = moteur actuel) ou sur demande | Brouillon IA au relevé si l'IA est activée (`inbox.ts`) | Brouillon seulement, jamais envoyé |
| Envoi commercial | **Validation humaine** (non désactivable) | — | Conforme : envoi au clic uniquement | Suspension, plafonds, opposition, validateur (`sendGuard.ts`) |
| Préparation des RDV | Sur demande | — | Nouveau (Sales Studio) | Sources affichées, inconnues signalées |
| Présentations | Sur demande | — | Nouveau (Sales Studio) | Suggestions acceptées une par une |
| Analyse des performances | Automatique | — | Conforme (rapports de l'agent) | Taux avec dénominateur, seuil de fiabilité |
| Recommandations | Automatique (proposées) | — | Nouveau | Jamais appliquées seules |
| Tarifs, engagements, documents commerciaux | **Validation humaine** (non désactivable) | — | Conforme | Aucune modification sans confirmation |

Cette règle est documentée **sans modifier le moteur** : le comportement actuel correspond aux réglages par défaut. Les protections de l'agent issues des phases de fiabilisation restent toutes en place : validation de chaque piste, approbation de chaque premier message, validateur d'affirmations, liste d'opposition, plafonds (20 nouveaux contacts, 40 envois par jour), envois en semaine et espacés, suspension, arrêt des relances après réponse, opposition ou rebond.

### 12.2 Modules
Objectifs, Clients, Projets, Facturation, Finances et Paramètres sont décrits dans `FUNCTIONAL_ARCHITECTURE.md` § 12 et maquettés dans `phase3/index.html`. Règles de produit transversales :
- une estimation n'est jamais présentée comme un résultat garanti, et porte toujours l'étiquette « Estimation » ;
- données réelles, saisies et estimations sont distinguées visuellement partout ;
- aucun taux de cotisation ni règle fiscale n'est inventé ; Signal Desk ne remplace pas un expert-comptable ;
- aucune donnée n'est dupliquée entre prospects, opportunités et clients ;
- les projets restent légers : pas de diagramme de Gantt, de ressources multiples ni de dépendances entre tâches.

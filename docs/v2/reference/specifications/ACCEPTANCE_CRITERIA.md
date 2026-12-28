# Signal Desk 2.0 — Critères d'acceptation

Version 1.3 du 28/12/2026 : règle IA par fonction, critères des modules de gestion (fin du document). Version 1.2 : cohérence alignée sur le raffinement des maquettes (RDV planifiés et qualifiés, approbation, file et envoi, piste suivante, règle IA, chiffres). Version 1.1 : phase 2 validée, corrections intégrées. **Chaque lot se termine par une démonstration et une validation écrite du fondateur** (critère AC-LOT-01).

## Comment ces critères sont vérifiés

Chaque critère est **testable**. Il indique comment il sera vérifié :

| Code | Mode de vérification |
|---|---|
| **[U]** | Test unitaire ou de domaine (vitest et `node:sqlite`), comme les 233 tests actuels |
| **[P]** | Test de parcours d'interface (Playwright sur le mode démonstration, plateforme simulée), en CI |
| **[R]** | Test Rust |
| **[M]** | Recette manuelle sur l'application de développement isolée, macOS et Windows, avec une procédure écrite et une capture |

Pour être accepté, un lot doit remplir trois conditions :
- 100 % de ses critères vérifiés ;
- tous les tests existants verts (non-régression) ;
- aucune modification non validée des protections de l'agent ni de la facturation.

---

## 0. Non-régression et sécurité (obligatoires à chaque lot)

| ID | Critère | Vérification |
|---|---|---|
| AC-NR-01 | Les 233 tests TypeScript et les 25 tests Rust existants passent sans modification de leurs assertions. Toute modification doit être justifiée et validée | [U] [R] CI |
| AC-NR-02 | Les tests réseau réels (annuaire, OpenStreetMap, audit) passent en CI Windows | CI |
| AC-NR-03 | Une base 0.13.1 réelle anonymisée (ou la base de démonstration enrichie) est migrée vers la V2 : **même nombre de lignes** dans chaque table préexistante, mêmes montants, mêmes numéros de factures, mêmes empreintes | [U] |
| AC-NR-04 | Avant toute migration, une sauvegarde est créée et vérifiable (`backup_verify`). La restauration de cette sauvegarde rend la base identique à l'état précédent | [U] [R] |
| AC-NR-05 | L'application de développement utilise un identifiant, un dossier de données et un service de trousseau distincts de la production | [M] puis [U] sur la configuration |
| AC-NR-06 | En build de développement, `smtp_send` refuse tout envoi (erreur explicite), et ni IMAP ni les tâches automatiques ne démarrent | [R] [M] |
| AC-NR-07 | Les protections de l'agent sont toutes couvertes par au moins un test nommé (liste dans `FUNCTIONAL_ARCHITECTURE.md` § 5.3), et ces tests passent | [U] |
| AC-NR-08 | Plafonds : 21ᵉ premier contact et 41ᵉ envoi du jour refusés ; envoi hors horaires refusé ; espacement respecté | [U] (existant, à conserver) |
| AC-NR-09 | Suspension globale active : aucun premier email ni aucune relance de prospection ne peut partir, quel que soit l'écran d'origine | [U] [P] |
| AC-NR-10 | Une facture émise ne peut être ni modifiée ni supprimée, et son numéro ne change pas, y compris depuis les nouveaux écrans | [U] (déclencheurs existants) [P] |
| AC-NR-11 | La clé PageSpeed, après migration, n'est plus présente en clair dans `settings` ni dans une sauvegarde non chiffrée, et reste fonctionnelle | [U] [M] |
| AC-NR-12 | Aucun secret n'apparaît dans les journaux, les exports ni les rapports | [U] (recherche de motifs dans les sorties) |

## 1. Navigation et coquille

| ID | Critère | Vérification |
|---|---|---|
| AC-NAV-01 | Le menu comporte exactement 10 entrées, dans l'ordre du CDC, sans rubrique « Plus » | [P] |
| AC-NAV-02 | ⌘1 à ⌘9 et ⌘, (macOS), Ctrl+1 à 9 et Ctrl+, (Windows) ouvrent le module correspondant | [P] |
| AC-NAV-03 | ⌘K / Ctrl+K ouvre la palette ; la saisie d'un nom d'entreprise, d'un numéro de devis ou de facture, d'une piste ou d'un réglage les trouve | [P] |
| AC-NAV-04 | Chaque ancienne route (`/prospects`, `/agent`, `/pipeline`, `/devis`, `/factures`…) redirige vers son nouvel emplacement | [P] |
| AC-NAV-05 | Le fil d'Ariane correspond toujours au module actif du menu | [P] |
| AC-NAV-06 | Chaque page a au plus une action principale (bouton de style principal) | [P] (comptage) |
| AC-NAV-07 | Aucune fenêtre modale ne s'ouvre sans action de l'utilisateur, sauf les confirmations de sécurité et le verrouillage. Les succès n'interceptent aucun clic | [P] |
| AC-NAV-08 | Thèmes clair et sombre : chaque écran passe un contrôle de contraste AA (axe-core) dans les deux thèmes | [P] |
| AC-NAV-09 | Tous les éléments interactifs sont atteignables au clavier, avec un focus visible ; aucun `div` ni `tr` cliquable sans rôle ni gestion du clavier | [P] (axe-core et analyse statique) |
| AC-NAV-10 | Chaque module n'est chargé qu'à sa première ouverture (chargement différé vérifié par le découpage du bundle) | [U] (analyse du build) |
| AC-NAV-11 | Une action dans un module n'entraîne pas le rechargement des requêtes des autres modules (invalidation ciblée) | [U] (compteur de requêtes) |
| AC-NAV-12 | Chaque liste ou fiche affiche un squelette au chargement, un état vide avec une action, et un état d'erreur avec « Réessayer » | [P] |

## 2. Accueil

| ID | Critère | Vérification |
|---|---|---|
| AC-ACC-01 | L'Accueil affiche l'état réel de l'agent (désactivé, suspendu, actif, en erreur), cohérent avec les réglages et le dernier `agent_runs` | [U] [P] |
| AC-ACC-02 | Les 4 indicateurs (CA signé du mois, encaissé du mois, RDV qualifiés sur 30 jours, réponses positives sur 30 jours) égalent les valeurs des modules sources | [U] |
| AC-ACC-03 | Les actions prioritaires (7 au maximum) respectent l'ordre des rangs 1 à 6 ; une exception critique (URSSAF échue) est classée au rang 1 | [U] (jeu de données couvrant chaque rang) |
| AC-ACC-04 | Chaque action ouvre directement l'écran et l'élément concernés, sans étape intermédiaire | [P] |
| AC-ACC-05 | Une action traitée disparaît de l'Accueil après retour, sans rechargement manuel | [P] |
| AC-ACC-06 | Une donnée inconnue s'affiche « — » avec l'info-bulle « inconnu », jamais « 0 » | [U] [P] |

## 3. Objectifs

| ID | Critère | Vérification |
|---|---|---|
| AC-OBJ-01 | On peut créer un objectif mensuel, trimestriel et annuel pour le CA signé, le CA encaissé et le revenu récurrent | [U] [P] |
| AC-OBJ-02 | Sans aucun résultat encore obtenu, pour un objectif de 15 000 €, un panier de 1 500 €, une **conversion des RDV** de 25 %, un passage réponse → RDV de 50 % et une réponse positive de 3 % : 10 clients, 40 RDV, 80 réponses, 2 667 contacts (arrondis supérieurs) | [U] |
| AC-OBJ-03 | Le rythme quotidien est calculé sur les jours travaillés **restants** de la période | [U] |
| AC-OBJ-11 | Taux de signature (gagnées ÷ clôturées) et taux de conversion des RDV (gagnées ÷ opportunités avec RDV qualifié) sont deux indicateurs distincts, chacun avec son dénominateur. Le calcul de l'objectif utilise le second | [U] [P] |
| AC-OBJ-12 | Même objectif de 15 000 €, avec 6 000 € déjà signés, 2 RDV planifiés et aucune opportunité ouverte : reste 9 000 €, soit 6 clients et 24 RDV **qualifiés** ; les 2 RDV planifiés sont affichés à part (« dont 2 planifiés, pas encore qualifiés ») et ne sont décomptés qu'une fois qualifiés ; rythme calculé sur les jours restants ; objectif dépassé ⇒ « Objectif atteint » et aucune valeur négative | [U] |
| AC-OBJ-04 | Si le rythme dépasse 20 nouveaux contacts par jour, l'encadré « non atteignable à plafond constant » et ses leviers s'affichent ; **aucun réglage de plafond n'est modifié** | [U] [P] |
| AC-OBJ-05 | Chaque hypothèse affiche sa source (« saisie » ou « calculée : N, période ») | [P] |
| AC-OBJ-06 | Un taux calculé n'est proposé qu'au-delà du seuil de fiabilité et ne remplace la saisie qu'après acceptation | [U] [P] |
| AC-OBJ-07 | La projection de fin de période porte la mention « estimation » | [P] |
| AC-OBJ-08 | Objectif, réalisé et écart sont exacts sur un jeu de données de référence | [U] |
| AC-OBJ-09 | L'historique conserve les périodes clôturées avec leur cible d'origine (aucune réécriture) | [U] |
| AC-OBJ-10 | Les objectifs quotidiens existants (`goals`) sont repris sans perte | [U] |

## 4. Prospection

| ID | Critère | Vérification |
|---|---|---|
| AC-PRO-01 | La vue Prospection ne propose que 3 vues (Campagnes, Prospects, Performances) ; le mot « tournée » n'apparaît nulle part dans l'interface | [P] |
| AC-PRO-02 | Lorsqu'au moins une campagne existe et que `legacy_discovery` est faux, l'exécution quotidienne n'appelle pas `discoverCompanies` (recherche générale) | [U] |
| AC-PRO-03 | L'assistant de campagne crée une campagne **en brouillon** ; son activation exige une confirmation qui rappelle l'état de la suspension | [P] |
| AC-PRO-04 | La fiche piste affiche **un seul** score (commercial v3) et ses raisons ; le score V1 n'apparaît pas | [P] |
| AC-PRO-05 | Faits vérifiés, indices et inconnus sont visuellement distincts et chacun indique sa source | [P] |
| AC-PRO-06 | Les blocages empêchent l'approbation du premier message, avec leur explication | [U] (existant) [P] |
| AC-PRO-07 | Lors de la validation d'une piste dont l'entreprise existe (SIREN ou domaine), le choix « Rattacher » est proposé ; aucun doublon n'est créé | [U] [P] |
| AC-PRO-08 | Après rattachement, la fiche entreprise affiche les observations, le score et les messages de la piste | [P] |
| AC-PRO-09 | Le premier message s'affiche dans le panneau de la piste avec le résultat du validateur d'affirmations ; un message qui contient une affirmation non prouvée ne peut pas être approuvé | [U] (existant) [P] |
| AC-PRO-10 | Valider la piste et approuver le message se font sans quitter l'écran Prospects | [P] |
| AC-PRO-11 | « Exclure » exige un motif et retire la piste des files | [P] |
| AC-PRO-12 | Les pistes sans campagne restent consultables (filtre « Sans campagne (historique) ») | [P] |
| AC-PRO-13 | Les Performances affichent chaque taux avec son dénominateur et sa période | [P] |
| AC-PRO-14 | « Délivrés » n'est jamais affiché sous forme de nombre en l'absence de donnée ; on affiche « acceptés par le serveur » et « rebonds » | [P] |
| AC-PRO-15 | Le CA attribuable à une campagne = somme des devis acceptés liés aux opportunités dont `source_campaign_id` correspond à cette campagne | [U] |
| AC-PRO-17 | La catégorie dérive du score : Prioritaire ≥ 70, À explorer 50 à 69, Faible < 50 ; « Bloqué » l'emporte. Aucun score < 70 n'est affiché « Prioritaire » | [U] [P] |
| AC-PRO-18 | Une piste bloquée ou en doublon non résolu ne peut pas être validée, y compris en validation par lot (le lot ne valide que les pistes éligibles et l'indique) | [U] [P] |
| AC-PRO-19 | Aucune lenteur de site n'est affirmée sans mesure ; sans mesure, la vitesse est un « inconnu » | [U] [P] |
| AC-PRO-20 | Les compteurs et la sélection respectent les filtres actifs | [P] |
| AC-PRO-21 | La piste suivante n'est proposée qu'une fois le premier message approuvé ou reporté | [P] |
| AC-PRO-16 | Le registre des oppositions est consultable, et une entrée ajoutée bloque immédiatement tout envoi vers cette adresse ou ce domaine | [U] (existant) [P] |

## 5. Messagerie

| ID | Critère | Vérification |
|---|---|---|
| AC-MSG-01 | Les files (Prioritaires, Réponses reçues, À approuver, Relances, Appels, Reportées, Traitées, Historique) affichent des compteurs exacts | [U] [P] |
| AC-MSG-02 | Un fil regroupe, par entreprise et par contact, emails envoyés, réponses, appels, RDV et notes, dans l'ordre chronologique | [U] (`v_interactions`) [P] |
| AC-MSG-03 | La réponse reçue et l'éditeur de réponse sont visibles simultanément | [P] |
| AC-MSG-04 | La catégorie d'une réponse peut être corrigée ; la correction est conservée et prioritaire sur un reclassement automatique | [U] [P] |
| AC-MSG-05 | Un brouillon (IA automatique ou sur demande selon le réglage, modèle sinon) est modifiable, marqué selon son origine, et rien n'est envoyé sans clic sur « Envoyer » | [P] |
| AC-MSG-06 | Tout envoi depuis la Messagerie passe par `sendGuard` (test : suspension active ⇒ envoi de prospection refusé) | [U] |
| AC-MSG-07 | « Créer un RDV » depuis un fil crée l'activité RDV (mode, lieu ou lien) et crée ou rattache l'opportunité, en ≤ 2 écrans | [P] |
| AC-MSG-08 | « Opposition » arrête toutes les relances programmées de l'entreprise et l'inscrit au registre | [U] |
| AC-MSG-09 | Une réponse reçue arrête les relances programmées pour ce contact (règle existante) | [U] (existant) |
| AC-MSG-11 | Reporter une conversation à une date choisie la retire des files et la fait revenir dans « Prioritaires » à cette date | [U] [P] |
| AC-MSG-12 | « Marquer traitée » (E) déplace la conversation dans « Traitées », avec annulation possible | [P] |
| AC-MSG-13 | La recherche porte sur les conversations de la file active ; « / » y place le curseur | [P] |
| AC-MSG-14 | Un RDV détecté dans une réponse n'est créé qu'après clic explicite sur « Créer le rendez-vous » | [P] |
| AC-MSG-15 | Aucun appel IA n'est fait sans action explicite de l'utilisateur (cible V2 ; écart actuel du moteur documenté, décision requise) | [U] |
| AC-MSG-16 | Pendant la suspension, une réponse à un message reçu reste envoyable ; un premier email ou une relance est refusé ; opposition et validateur s'appliquent dans les deux cas | [U] (existant) |
| AC-MSG-10 | La file « Appels » propose au plus 10 appels par jour (réglable), triés selon la règle unique | [U] [P] |

## 6. Opportunités

| ID | Critère | Vérification |
|---|---|---|
| AC-OPP-01 | Aucune opportunité n'est créée automatiquement lors de la détection, de la validation d'une piste ou d'un changement de statut | [U] |
| AC-OPP-02 | Une opportunité peut avoir un montant **inconnu**, affiché « inconnu » ; elle est exclue des montants pondérés et comptée dans « sans montant » | [U] [P] |
| AC-OPP-03 | Une opportunité n'est masquée que si les 6 conditions de « aucune affaire réelle » sont réunies (`FUNCTIONAL_ARCHITECTURE.md` § 2.4) ; les masquées restent en base, sont consultables et rétablissables | [U] [P] |
| AC-OPP-11 | Une opportunité à 0 € saisie manuellement, ou automatique mais liée à un devis, un RDV ou une activité, **reste visible** dans le pipeline | [U] |
| AC-OPP-12 | Avant activation de la règle de masquage, un rapport en lecture seule (nombre, exemples) est produit et validé par le fondateur | [M] |
| AC-OPP-13 | Chaque colonne affiche son total connu et son total pondéré ; les montants inconnus en sont exclus et comptés à part (« 2 inconnus »), un montant saisi à 0 € reste 0 € | [U] [P] |
| AC-OPP-14 | Une opportunité sans activité depuis 14 jours est signalée (« Sans activité · n j ») | [U] [P] |
| AC-OPP-15 | Toute carte peut changer d'étape au clavier (← →, avec confirmation) ou par « Déplacer vers… » (M), sans glisser-déposer | [P] |
| AC-OPP-04 | La probabilité utilisée pour les prévisions est toujours celle de l'étape (`default_probability`) | [U] |
| AC-OPP-05 | Les prévisions par mois = Σ (montant connu × probabilité de l'étape), avec le nombre sans montant et sans date | [U] |
| AC-OPP-06 | Le glisser-déposer d'une carte change l'étape, et cette modification est historisée | [P] |
| AC-OPP-07 | « Perdue » exige un motif | [P] |
| AC-OPP-08 | « Gagnée » propose la création d'un projet pré-rempli (nom, client, devis, montant, prestations) sans ressaisie | [P] |
| AC-OPP-09 | Le statut de relation de l'entreprise passe à « Client » à la première affaire gagnée | [U] |
| AC-OPP-10 | La migration des 9 statuts commerciaux suit la table de `FUNCTIONAL_ARCHITECTURE.md` § 3.3, et les anciennes valeurs restent lisibles | [U] |

## 7. Sales Studio

| ID | Critère | Vérification |
|---|---|---|
| AC-SS-01 | Sales Studio est accessible depuis chaque opportunité, et depuis une fiche entreprise par la sélection ou la création d'une opportunité | [P] |
| AC-SS-02 | Le briefing n'affiche que des informations issues de la base, chacune avec sa source ; il ne contient aucune référence client inventée | [U] |
| AC-SS-03 | Le questionnaire de découverte sauvegarde automatiquement ; un rechargement ne perd aucune réponse | [P] |
| AC-SS-04 | Les champs fixes de la phase 3 (`meeting_qualifications`) restent alimentés et lisibles | [U] |
| AC-SS-05 | L'éditeur propose les 12 types de blocs du CDC ; on peut ajouter, supprimer, dupliquer et réordonner les diapositives | [P] |
| AC-SS-06 | La diapositive « Réalisations vérifiées » est exclue de la présentation si aucune réalisation n'est marquée vérifiée | [U] [P] |
| AC-SS-07 | Une suggestion IA est marquée « suggestion », affiche ses sources, passe par le validateur, et n'entre dans le deck qu'après acceptation | [U] [P] |
| AC-SS-08 | « Présenter » ouvre une fenêtre publique et une fenêtre présentateur distinctes | [M] |
| AC-SS-09 | **Les notes privées ne sont jamais transmises à la fenêtre publique** : test sur le contenu des événements émis vers cette fenêtre, et inspection du DOM de la fenêtre publique | [U] [M] |
| AC-SS-10 | La navigation au clavier (→, ←, espace, Échap, numéro + Entrée) fonctionne dans les deux fenêtres et reste synchronisée | [P] [M] |
| AC-SS-11 | La fenêtre présentateur affiche la diapositive courante, la suivante, les notes et le minuteur | [M] |
| AC-SS-12 | **Prototype validé** : partage de la seule fenêtre publique dans Google Meet, Teams et Zoom, sous macOS et sous Windows | [M] (procédure et captures) |
| AC-SS-13 | Import PDF : chaque page devient une diapositive ; export PDF : une page par diapositive, **sans les notes** | [U] [P] |
| AC-SS-14 | À la première projection, un instantané (deck rendu et empreinte SHA-256) est enregistré et n'est plus modifiable | [U] |
| AC-SS-15 | Le configurateur ne liste que des prestations du catalogue et des offres validées | [U] |
| AC-SS-16 | Le total HT, la TVA (ou la franchise) et le TTC sont identiques au calcul de `quotes.ts` sur les mêmes lignes | [U] |
| AC-SS-17 | Une remise au-delà de la limite autorisée exige une confirmation | [P] |
| AC-SS-18 | Les prestations récurrentes sont présentées à part (mensualité) et reprises dans le devis selon les règles existantes | [U] |
| AC-SS-19 | Acompte et modalités sont repris dans le brouillon | [U] |
| AC-SS-20 | « Préparer le devis » crée un **brouillon** dont client, contact, objet, lignes, quantités, prix, remises et acompte proviennent de la session, sans aucune saisie | [U] [P] |
| AC-SS-21 | Les contrôles de `checkBeforeIssue` s'affichent avant la finalisation | [P] |
| AC-SS-22 | Finalisation et envoi sont manuels et confirmés | [P] |
| AC-SS-23 | Le devis est lié à l'opportunité et à la session | [U] |
| AC-SS-24 | L'instantané de l'offre montrée est enregistré dans la session | [U] |
| AC-SS-25 | La conclusion enregistre compte rendu, objections, décisions et prochaines étapes | [U] [P] |
| AC-SS-26 | Les relances saisies créent des activités datées, visibles dans Messagerie, Relances et sur l'Accueil le jour venu | [U] [P] |
| AC-SS-27 | Le changement d'étape proposé n'est appliqué qu'après confirmation | [P] |
| AC-SS-28 | Le brouillon récapitulatif apparaît dans la Messagerie et n'est jamais envoyé sans clic | [P] |
| AC-SS-29 | Une session terminée reste consultable depuis l'opportunité et dans l'activité de l'entreprise | [P] |
| AC-SS-30 | Sans clé IA, toutes les étapes restent utilisables (modèles déterministes) | [P] |
| AC-SS-31 | Une session interrompue (fermeture forcée de l'application pendant la découverte puis pendant une projection) est reprise à la même étape, à la même diapositive, avec 100 % des saisies | [P] [M] |
| AC-SS-32 | Les 6 étapes sont accessibles dans n'importe quel ordre ; aucune ne bloque l'accès aux autres ; « Préparer le devis » sans ligne d'offre affiche ce qui manque | [P] |
| AC-SS-33 | Réseau coupé (mode avion), un deck préparé se présente intégralement : aucune image manquante, police Inter rendue, aucune requête réseau émise pendant la présentation | [M] [U] (journal réseau vide) |
| AC-SS-34 | Mode un écran sécurisé : aucune fenêtre présentateur n'est ouverte et aucune note n'est présente dans le DOM d'aucune fenêtre ; il est activé par défaut quand un seul écran est détecté | [U] [P] [M] |
| AC-SS-35 | Partage d'écran entier en mode deux écrans, testé dans Meet, Teams et Zoom sous macOS et Windows : la fenêtre présentateur n'apparaît pas chez le participant **ou**, si la protection est inopérante sur une plateforme, le mode deux écrans y affiche un avertissement bloquant et le mode sécurisé y devient le seul proposé par défaut | [M] |
| AC-SS-36 | Chaque projection crée un enregistrement non modifiable : version du deck et empreinte, diapositives affichées horodatées, mode, offre montrée. Une modification ultérieure du deck crée une nouvelle version | [U] |
| AC-SS-37 | Débrancher l'écran externe pendant une projection ferme la fenêtre présentateur et bascule en mode sécurisé sans afficher de note | [M] |
| AC-SS-38 | La synthèse de l'offre sépare prestations ponctuelles, remises, acompte, solde et mensualités, et affiche l'engagement initial total ; tous les montants viennent du moteur de devis existant | [U] [P] |
| AC-SS-39 | La vue client n'affiche aucune note privée, limite de remise, catalogue ni information interne | [P] |
| AC-SS-40 | La protection contre la capture est affichée « non vérifiée » tant qu'elle n'a pas été prouvée sur la machine | [M] |
| AC-SS-41 | Une perte de synchronisation de la fenêtre publique est signalée dans les 10 s, avec « Rétablir », « Écran noir » et « Mode un écran sécurisé » ; aucune note n'est envoyée | [M] |

## 8. Clients

| ID | Critère | Vérification |
|---|---|---|
| AC-CLI-01 | Une seule liste d'entreprises, avec 5 vues enregistrées ; chaque entreprise apparaît dans les vues correspondant à son statut, sans duplication | [U] [P] |
| AC-CLI-02 | La fiche relation comporte au plus 5 onglets | [P] |
| AC-CLI-03 | L'onglet Activité contient l'historique de la piste d'origine (détection, observations, score, messages) | [P] |
| AC-CLI-04 | CA signé, encaissé et créances de la fiche égalent les sommes de Facturation et de Finances pour cette entreprise | [U] |
| AC-CLI-05 | Import et export CSV, détection et fusion des doublons fonctionnent comme aujourd'hui | [U] (existant) |
| AC-CLI-06 | Une entreprise marquée « Ne plus contacter » ne peut recevoir aucun email de prospection | [U] |
| AC-CLI-07 | Les renouvellements (échéances d'abonnement, fin de contrat) s'affichent sur la vue d'ensemble | [P] |

## 9. Projets

| ID | Critère | Vérification |
|---|---|---|
| AC-PRJ-01 | Un projet créé depuis une opportunité gagnée reprend client, devis, montant et prestations | [U] [P] |
| AC-PRJ-02 | Le modèle « Site vitrine » crée ses jalons, ses tâches et ses livrables | [U] |
| AC-PRJ-03 | Une prestation récurrente propose la création de l'abonnement de maintenance | [P] |
| AC-PRJ-04 | Les tâches gèrent un niveau de sous-tâches, la priorité et l'échéance | [U] [P] |
| AC-PRJ-05 | Les vues Liste et Kanban affichent les mêmes projets | [P] |
| AC-PRJ-06 | Temps estimé et temps réel sont sommés par projet ; une saisie catégorisée « administratif » alimente l'indicateur dédié | [U] |
| AC-PRJ-07 | La rentabilité indicative = (facturé HT − dépenses affectées) ÷ heures réelles ; elle est vide si le temps est inconnu, et porte la mention « indicatif » | [U] [P] |

## 10. Facturation

| ID | Critère | Vérification |
|---|---|---|
| AC-FAC-01 | Numérotation continue par série et par année : aucun trou ni doublon sur 100 émissions concurrentes simulées | [U] (existant, étendu) |
| AC-FAC-02 | Facture d'acompte, de solde et avoir depuis les nouveaux écrans, avec des résultats identiques aux fonctions existantes | [U] [P] |
| AC-FAC-03 | Les contrôles avant émission bloquent comme aujourd'hui (paramètres manquants, adresse client, franchise de TVA) | [U] (existant) |
| AC-FAC-04 | Les PDF générés sont identiques, à la date près, à ceux de la 0.13.1 pour un même document (non-régression visuelle) | [U] (comparaison de texte et d'empreinte du contenu) |
| AC-FAC-05 | Paiement partiel : le restant dû et le statut sont exacts | [U] (existant) |
| AC-FAC-06 | La relance de paiement est **préparée** pour une facture échue, et jamais envoyée sans clic | [U] [P] |
| AC-FAC-07 | En franchise de TVA, l'interface affiche « Net à payer » et « TVA non applicable », comme le PDF | [P] |
| AC-FAC-08 | Les contrats signés et les abonnements sont dans des vues distinctes, avec des libellés distincts | [P] |
| AC-FAC-09 | La trame de contrat produit un texte identique à la 0.13.1 pour les mêmes données | [U] |
| AC-FAC-10 | La signature locale fonctionne comme aujourd'hui (fenêtre isolée, journal, empreinte) | [U] (existant) [M] |
| AC-FAC-11 | Aucun écran ne contient les mots « certifié » ou « conforme » appliqués à Signal Desk | [U] (recherche dans les textes de l'interface) |
| AC-FAC-12 | Le journal d'audit enregistre chaque émission, paiement et avoir effectués depuis la V2 | [U] |

## 11. Finances

| ID | Critère | Vérification |
|---|---|---|
| AC-FIN-01 | CA signé, facturé et encaissé sont trois montants distincts, avec leurs définitions en info-bulle | [P] |
| AC-FIN-02 | Ces montants égalent ceux des modules sources sur un jeu de référence | [U] |
| AC-FIN-03 | Une dépense peut être saisie avec un justificatif (stocké dans `documents`) et rattachée à un projet | [U] [P] |
| AC-FIN-04 | La trésorerie distingue visuellement le réel (solde renseigné) et la projection | [P] |
| AC-FIN-05 | La projection d'encaissements = factures émises non payées et échéances d'abonnements, à leur date d'échéance | [U] |
| AC-FIN-06 | **Si le type d'activité (BNC/BIC) est inconnu, aucune estimation de cotisations n'est affichée** ; un lien vers le réglage la remplace | [U] [P] |
| AC-FIN-07 | Les échéances URSSAF et le livre des recettes sont identiques à la 0.13.1 | [U] (existant) |
| AC-FIN-08 | Le revenu récurrent mensuel = somme des abonnements actifs ramenés au mois | [U] |
| AC-FIN-09 | La mention « Signal Desk ne remplace pas un expert-comptable » figure dans la vue Micro-entreprise | [P] |
| AC-FIN-10 | Aucune connexion bancaire n'est requise pour utiliser le module | [M] |

## 12. Paramètres

| ID | Critère | Vérification |
|---|---|---|
| AC-PAR-01 | 11 sections dans une navigation latérale, et la recherche trouve un réglage par son libellé | [P] |
| AC-PAR-02 | Chaque section sépare Essentiel et Avancé (replié par défaut) | [P] |
| AC-PAR-03 | Tous les réglages de l'agent existants (90 champs) restent accessibles et conservent leur valeur après migration | [U] [P] |
| AC-PAR-04 | Les actions destructrices se trouvent uniquement dans la zone de danger, avec double confirmation et sauvegarde préalable automatique | [P] |
| AC-PAR-05 | Modifier un plafond d'envoi exige une confirmation explicite, et le maximum reste 20 / 40 sauf décision écrite du fondateur | [U] [P] |
| AC-PAR-06 | La section Entreprise affiche un avertissement si l'email de l'émetteur est sur un domaine différent du domaine d'envoi SMTP | [U] [P] |
| AC-PAR-07 | Le catalogue et les modèles sont accessibles depuis Paramètres **et** depuis les sélecteurs contextuels (configurateur, éditeur de lignes) | [P] |


## 13. Démonstration et validation de lot

| ID | Critère | Vérification |
|---|---|---|
| AC-LOT-01 | Chaque lot se termine par une démonstration au fondateur (version de développement isolée ou mode démonstration, données fictives), sur la base d'une liste de parcours écrite à l'avance | [M] |
| AC-LOT-02 | Le lot suivant ne démarre qu'après la validation écrite du fondateur ; les réserves sont consignées et traitées | [M] |
| AC-LOT-03 | Chaque démonstration présente aussi l'état des critères du lot (vérifiés, non vérifiés, écarts) | [M] |

## Phase 3.2 : modules de gestion (ajout v1.3)

| Code | Critère | Type |
|---|---|---|
| AC-IA-01 | Paramètres › IA affiche les 12 fonctions avec leur mode ; l'envoi commercial et les tarifs, engagements, documents sont verrouillés en « Validation humaine » | [P] |
| AC-IA-02 | Passer « Préparation des réponses » sur « sur demande » empêche tout appel IA au relevé ; le bouton « Proposer avec l'IA » reste disponible | [T] |
| AC-IA-03 | Aucune modification de réglage IA ne désactive le validateur, la liste d'opposition, les plafonds ou la suspension | [T] |
| AC-OBJ-20 | Chaque indicateur d'objectif affiche sa provenance (Réel, Saisi, Estimation) et le détail de son calcul | [P] |
| AC-OBJ-21 | Le calculateur d'effort déduit le pipeline pondéré et affiche chaque étape ; une valeur mesurée sur moins de 10 observations n'est pas proposée | [T] |
| AC-OBJ-22 | Si l'effort dépasse 20 nouveaux contacts par jour, le plafond n'est pas modifié et des leviers sont proposés | [T] |
| AC-CLI-01 | Une entreprise n'existe qu'une fois : passer de prospect à client ne crée aucune copie | [T] |
| AC-CLI-02 | La fiche client 360° additionne exactement les devis acceptés, factures émises (avoirs déduits) et paiements | [T] |
| AC-PRJ-01 | Un devis accepté propose un projet depuis un modèle ; la création demande une confirmation | [P] |
| AC-PRJ-02 | Le temps se saisit à la main ; le minuteur est optionnel et ne démarre jamais seul | [P] |
| AC-PRJ-03 | La rentabilité est marquée « Estimation » tant que le projet n'est pas clos, et n'est pas calculée si le temps est incomplet | [P] |
| AC-FAC-01 | La transformation d'un devis accepté ne crée que des brouillons ; rien n'est émis ni envoyé | [T] |
| AC-FAC-02 | Les invariants existants (numérotation chronologique, non-modification après émission, avoir référencé) sont couverts par les tests actuels, qui passent sans modification | [T] |
| AC-FAC-03 | Une relance est préparée automatiquement et n'est envoyée qu'au clic | [P] |
| AC-FIN-01 | Les cotisations ne sont pas estimées tant que le type d'activité n'est pas renseigné | [P] |
| AC-FIN-02 | Le rapprochement de trésorerie affiche l'écart non expliqué sans le répartir | [P] |
| AC-FIN-03 | La projection de trésorerie liste ce qu'elle exclut | [P] |
| AC-SET-01 | Les 13 sections actuelles des paramètres sont toutes accessibles dans les 11 catégories | [P] |

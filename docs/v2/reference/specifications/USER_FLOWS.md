# Signal Desk 2.0 — Parcours utilisateurs

Version 1.3 du 28/12/2026 : écrans et parcours de la phase 3.2. Version 1.2 du 28/12/2026 : cohérence alignée sur le raffinement des maquettes (RDV planifiés et qualifiés, approbation, file et envoi, piste suivante, règle IA, chiffres). Version 1.1 : phase 2 validée, corrections intégrées (Sales Studio : reprise, navigation libre, hors connexion, mode sécurisé, versions présentées).

Chaque parcours indique :
- le **déclencheur** ;
- les **étapes** (écran → action) ;
- les **règles** (protections, confirmations) ;
- le **résultat** ;
- la **comparaison avec l'actuel**. Le nombre d'écrans actuel a été relevé dans l'audit UX : [V] = observé, [H] = estimé ;
- le **critère** qui s'y rattache dans `ACCEPTANCE_CRITERIA.md`.

**Convention.** « ⇢ » signifie que le contexte s'ouvre directement : sans passer par un menu et sans ressaisie.

---

## F1. Démarrer la journée

**Déclencheur :** ouverture de Signal Desk le matin.

1. **Accueil.** Salutation, état de l'agent (« Actif · 4 / 20 nouveaux contacts aujourd'hui · suspension désactivée »), 4 indicateurs et progression mensuelle.
2. Lecture des **actions prioritaires**, 7 au maximum, triées selon la règle unique.
3. Clic sur une action ⇢ son contexte exact :
   - une réponse positive ouvre la Messagerie, sur le fil concerné ;
   - un RDV ouvre Sales Studio, à l'étape Préparation ;
   - une facture échue ouvre la facture, avec la relance proposée.
4. Retour à l'Accueil (⌘1, ou bouton « Retour »). L'action traitée a disparu de la liste.

**Résultat :** les priorités du jour se lisent sur un seul écran.

**Comparaison :** aujourd'hui, 4 écrans (Aujourd'hui, l'agent avec ses Messages et ses Appels, Activités, la cloche) [V]. En V2, 1 écran et un clic par action.

**Critères :** AC-ACC-01 à 06.

## F2. Traiter une réponse commerciale

**Déclencheur :** réponse reçue, relevée par IMAP toutes les 15 minutes (mécanisme existant).

1. Accueil (rang 1), ou **Messagerie → Prioritaires**.
2. Le fil s'ouvre à droite. On y voit :
   - l'historique (premier email, relances, réponse) ;
   - le contexte (score, observations vérifiées, opportunité éventuelle) ;
   - la catégorie proposée (par exemple « Demande de RDV »).
3. Facultatif : **corriger la catégorie**. La correction est enregistrée et prioritaire sur le classement automatique.
4. **Répondre** dans le même écran. Un brouillon issu d'un **modèle** est proposé (menu « Modèles », signature ajoutée à l'envoi). L'IA n'intervient que si l'on clique « Proposer avec l'IA ». On le modifie, puis on clique « Envoyer », avec une confirmation si le texte vient de l'IA et n'a pas été modifié. Une réponse reste envoyable pendant la suspension de la prospection ; liste d'opposition et validateur toujours vérifiés.
5. Actions dans le même panneau, au choix :
   - **Créer un RDV** : si un créneau est détecté dans le message, il est **proposé** (« détecté · à confirmer ») ; rien n'est créé sans clic sur « Créer le rendez-vous ». Date, mode (visio ou physique), lieu ou lien. Une opportunité est créée en « RDV planifié » ou rattachée, au choix ;
   - **Reporter** à une date choisie, ou **Marquer traitée** (raccourci E, annulable) ;
   - **Créer ou rattacher une opportunité** : le montant reste « inconnu » par défaut ;
   - **Opposition / Exclure** : confirmation. Le registre est mis à jour, et toutes les relances de l'entreprise s'arrêtent.
6. Les relances automatiques prévues pour ce contact sont **arrêtées** (règle existante : arrêt en cas de réponse).

**Règles :**
- aucun envoi autonome ;
- les envois passent par `sendGuard` ;
- opposition appliquée partout.

**Résultat :** une réponse traitée sans changer de module.

**Comparaison :** aujourd'hui, 3 à 4 écrans (notification → agent → Messages → Réponses → brouillon dans une autre liste) [V]. En V2, 1 écran.

**Critères :** AC-MSG-01 à 10.

## F3. Valider un prospect et son premier message

**Déclencheur :** une campagne a préparé des pistes.

1. **Prospection → Prospects**, filtre « À valider » et campagne. Tri par score commercial décroissant.
2. Clic sur une piste : le panneau latéral affiche :
   - **un seul score**, avec ses raisons ;
   - les faits vérifiés, les indices et les inconnus ;
   - les blocages ;
   - la source et sa date ;
   - le site, avec les boutons de confirmation existants.
3. Rattachement : si un doublon est détecté, choisir entre « Rattacher à [Entreprise existante] » et « Créer une nouvelle entreprise ».
4. **Valider**, ou **Exclure** avec un motif.
5. Une fois la piste validée, le **premier message** s'affiche dans le même panneau (onglet Message), avec le résultat du validateur d'affirmations. Il peut être modifié. On clique alors **Approuver le message**.
6. Le message approuvé rejoint la **file d'envoi** : il n'est pas envoyé. Il part au clic « Envoyer », seulement si la campagne est active, la suspension levée, les plafonds, les horaires et l'espacement respectés : tout le moteur existant s'applique. Il est alors « envoyé (accepté par le serveur) ».
7. Passage à la piste suivante **seulement** une fois le premier message approuvé ou explicitement **reporté** (« Reporter… »). Une piste bloquée ou en doublon non résolu ne peut pas être validée, ni seule ni en lot.

**Règles :** double validation (prospect, puis message), conformément à la phase 3 (`reviewCandidate`, `approveFirstEmail`) [V].

**Résultat :** un parcours continu pour la piste et son message.

**Comparaison :** aujourd'hui, l'onglet Campagnes, puis l'onglet Prospects détectés, puis l'onglet Messages [V]. En V2, un écran et un panneau.

**Critères :** AC-PRO-04 à 12.

## F4. Créer et piloter une campagne

1. **Prospection → Campagnes** → « Nouvelle campagne ». Assistant en 5 étapes :
   1. **Segment** : secteurs NAF, direct ou partenaire.
   2. **Zone** : départements ou rayon autour d'une ville.
   3. **Offre associée** : depuis les offres validées.
   4. **Critères** : seuils de score, blocages.
   5. **Limites** : nouveaux contacts par jour, plafonnés par les limites globales de 20 et 40.
2. Récapitulatif. La campagne est créée **en brouillon**.
3. « Activer » ouvre une confirmation qui rappelle l'état de la suspension globale. Tant que la suspension est active, l'encadré « Aucun email ne partira » reste affiché.
4. La fiche campagne affiche : résultats, entonnoir, comparaison A/B (avec les dénominateurs), diagnostic de délivrabilité.
5. Suspension de la campagne : un clic, sans confirmation (c'est une action de sécurité).

**Critères :** AC-PRO-01 à 03, AC-PRO-13 à 16.

## F5. Préparer et conduire un rendez-vous (Sales Studio)

**Déclencheur :** un RDV dans moins de 24 heures (Accueil, rang 2), ou bien l'ouverture de l'opportunité.

1. **Opportunité → Sales Studio → 1. Préparation.**
   - Le briefing affiche les faits vérifiés (avec leur source), l'historique des échanges, l'audit du site (PDF disponible), les questions recommandées, les arguments et les objections.
   - On choisit ensuite le **deck** : modèle par segment, dupliqué pour cette opportunité.
2. **Personnaliser le deck** (facultatif, avant le RDV).
   - L'éditeur par blocs permet de réordonner les diapositives et de modifier leurs contenus.
   - Les suggestions IA portent la mention « suggestion » et affichent leurs sources. Elles passent par le validateur et doivent être **acceptées** une par une.
   - La diapositive « Réalisations vérifiées » n'est proposée que si des réalisations vérifiées existent.
3. **Le jour J, en visio :**
   - « Présenter » ouvre deux fenêtres : la **fenêtre publique** (les diapositives seules) et la **fenêtre présentateur** (diapositive courante, diapositive suivante, notes privées, minuteur) ;
   - dans l'outil de visio, on partage **uniquement la fenêtre publique** ;
   - la navigation se fait au clavier (→, ←, espace, Échap, numéro + Entrée).
4. **En présentiel :** un seul écran en plein écran, ou deux écrans (public sur l'écran externe).
5. **2. Découverte**, pendant le RDV ou en passant d'une diapositive « question » à l'onglet. On remplit le questionnaire : champs fixes et questions configurables. La sauvegarde est automatique.
6. Chaque projection enregistre la **version présentée** : deck figé et empreinte, diapositives affichées avec leur horodatage, mode d'affichage.
7. **Mode un écran sécurisé** (un seul écran, ou par choix) : la fenêtre publique passe en plein écran ; aucune fenêtre présentateur, aucune note à l'écran. Les notes ont été imprimées ou exportées avant le RDV (« Fiche présentateur PDF »).
8. **Hors connexion** : la veille, « Préparer pour présenter » vérifie que tout est local. Le jour J, la présentation fonctionne sans réseau.
9. **Interruption** (fermeture, coupure, plantage) : on rouvre l'opportunité et on clique « Reprendre la session ». On revient à la même étape et à la même diapositive, sans perte.
10. **Navigation libre** : les 6 étapes restent accessibles à tout moment, dans n'importe quel ordre (par exemple Découverte → Offre → retour à la Présentation).

**Règles :**
- les notes privées ne sont jamais transmises à la fenêtre publique ;
- aucune référence client inventée ;
- aucune suggestion IA présentée sans validation.

**Comparaison :** aujourd'hui, il existe un briefing (repliable) dans l'agent, mais rien pour présenter [V].

**Critères :** AC-SS-01 à 14, AC-SS-31 à 36.

## F6. Configurer l'offre et générer le devis sans ressaisie

1. **Sales Studio → 4. Offre.**
   - Les prestations du catalogue et les offres sont pré-sélectionnées selon le besoin de la découverte (proposition).
   - Les options et les quantités se règlent ; le total HT, la TVA (ou la franchise) et le TTC se mettent à jour en direct (`lib/money.ts`).
   - Une remise au-delà de la limite autorisée demande une confirmation (D-7).
   - Une prestation récurrente (maintenance) est affichée à part, en mensualité.
   - On renseigne l'acompte et les modalités de paiement.
2. **5. Devis** → « Préparer le devis ».
   - Un **brouillon** est créé : client, contact, objet, lignes, acompte, conditions et lien avec l'opportunité et la session.
   - Les contrôles de `checkBeforeIssue` s'affichent : manques bloquants et avertissements.
   - L'aperçu PDF est intégré.
3. **Finaliser** (manuel, avec confirmation). La version est figée et son empreinte calculée : mécanisme existant.
4. **Envoyer** (manuel, depuis le compositeur d'email), ou **Faire signer** (fenêtre de signature existante, ou lien).
5. L'opportunité passe en « Offre envoyée » : c'est une **proposition**, confirmée en un clic.
6. L'instantané de l'offre montrée est enregistré dans la session.

**Résultat :** entre la découverte et le devis, **aucun champ n'est ressaisi** (entreprise, contact, prestations, quantités, prix, acompte).

**Comparaison :** aujourd'hui, Devis → Nouveau → choix du client → saisie des lignes [V].

**Critères :** AC-SS-15 à 24.

## F7. Conclure le RDV

1. **Sales Studio → 6. Conclusion.**
   - On rédige le compte rendu (une suggestion IA peut être proposée, à relire), puis on note les objections rencontrées, les décisions et les prochaines étapes.
   - Les **relances** sont créées (activités datées).
   - Une **proposition** de changement d'étape est affichée, par exemple « Besoin qualifié → Offre envoyée ». On peut la confirmer ou l'ignorer.
   - Un **brouillon d'email récapitulatif** est préparé pour la Messagerie. L'envoi reste manuel.
2. La session est marquée terminée. Elle reste consultable dans l'historique de l'opportunité et de l'entreprise.

**Critères :** AC-SS-25 à 30.

## F8. Gagner une opportunité et créer le projet

1. Opportunité → « Marquer gagnée » ; une confirmation s'affiche.
   - Elle peut aussi être déclenchée par l'acceptation d'un devis, sous forme de proposition.
2. Une proposition s'affiche : « Créer le projet ».
   - Le modèle est pré-sélectionné (par exemple « Site vitrine »).
   - Le nom, le client, le devis, le montant et les prestations sont repris.
   - La date de début est proposée.
3. Le projet est créé avec ses jalons, ses tâches et ses livrables. Le statut de relation de l'entreprise passe à « Client ».
4. Si le devis contient une prestation récurrente : proposition de créer l'**abonnement** (facturation récurrente).

**Comparaison :** `confirmWon` existe déjà [V]. Le parcours est conservé et enrichi (abonnement, jalons).

**Critères :** AC-OPP-08 à 10, AC-PRJ-01 à 03.

## F9. Facturer et enregistrer un paiement

1. Devis accepté → « Facturer » : choix entre une facture d'acompte, de solde ou totale (mécanisme existant).
2. Brouillon de facture : les contrôles s'affichent, puis on clique « Émettre ». Une confirmation s'affiche ; le numéro est attribué et le document devient immuable.
3. Envoi manuel.
4. Le paiement est reçu : « Enregistrer un paiement » (montant, date, moyen). Le restant dû est recalculé.
5. En cas de retard : l'action prioritaire « Relancer » s'affiche, avec un email de relance **préparé**. On l'envoie manuellement, et la relance est historisée.

**Règles :** numérotation, immuabilité, contrôles et empreintes inchangés [V].

**Critères :** AC-FAC-01 à 12.

## F10. Suivre ses objectifs

*Correction v1.1 : le calcul porte sur le **reste à faire** (cible − réalisé pendant la période), sur les jours **restants**, et déduit le pipeline en cours. Il utilise le **taux de conversion des RDV**, distinct du taux de signature.*

1. **Objectifs → Plan.** On choisit la période (par exemple T1 2027), puis on saisit l'objectif de CA signé (15 000 €), les jours travaillés et les hypothèses : panier moyen, taux.
2. Le calcul affiche successivement : clients nécessaires, RDV nécessaires, réponses positives nécessaires, contacts nécessaires, contacts par jour.
3. Si le rythme dépasse 20 contacts par jour, l'encadré « Non atteignable à plafond constant » s'affiche avec ses leviers. Le plafond reste inchangé.
4. **Suivi :** le réalisé, l'écart et une projection marquée « estimation ».
5. Lorsque des données suffisantes existent, un **taux calculé** est proposé (par exemple « 18 % sur 22 RDV en 90 jours »). Il faut l'accepter pour qu'il remplace la valeur saisie.

**Critères :** AC-OBJ-01 à 10.

## F11. Comprendre sa situation financière

1. **Finances → Synthèse.** Le CA signé, facturé et encaissé est affiché en trois montants distincts, avec les créances, les impayés, le récurrent et les dépenses du mois.
2. **Trésorerie.** On renseigne le solde du jour. La courbe affiche le réel (trait plein) et la projection (pointillé : encaissements attendus, dépenses prévues, cotisations estimées).
3. **Micro-entreprise.** On consulte l'échéance URSSAF, le CA à déclarer et les plafonds. L'estimation des cotisations est masquée tant que le type d'activité n'est pas renseigné.
4. Saisie d'une dépense : montant, catégorie, justificatif, projet (facultatif).

**Critères :** AC-FIN-01 à 10.

## F12. Retrouver l'historique complet d'une entreprise

1. ⌘K → on tape le nom → l'entreprise s'ouvre.
2. **Vue d'ensemble.** Statut de relation, contacts, CA signé, encaissé et créances, prochaines actions.
3. **Activité.** La chronologie unique couvre :
   - pour la piste d'origine : la détection (date, source), les observations vérifiées, le score ;
   - les emails et les réponses ;
   - les appels, les RDV et les sessions Sales Studio ;
   - les devis, les factures et les paiements ;
   - les changements d'étape et le journal d'audit.

**Critères :** AC-CLI-01 à 07.

## F13. Parcours d'exception

| Situation | Comportement attendu |
|---|---|
| Agent en erreur (réseau, rebonds anormaux) | Pastille rouge dans la barre et sur l'Accueil, explication, lien vers le diagnostic. Aucun envoi tant que l'erreur bloquante persiste (règles existantes) |
| Suspension globale active | Encadré permanent dans Prospection et Messagerie, file « À valider » : « Aucun email de prospection ne partira ». Les réponses aux prospects qui ont écrit et les confirmations de RDV suivent les règles existantes |
| Plafond du jour atteint | Le message reste en file « Programmé demain », avec l'explication |
| IA sans clé ou budget atteint | Modèles déterministes, avec la mention « Rédigé sans IA » |
| Opposition reçue | Arrêt immédiat de toutes les relances de l'entreprise, inscription au registre, entreprise marquée « Ne plus contacter » |
| Doublon détecté à la validation | Choix entre rattacher et créer ; jamais de fusion automatique |
| Échec d'une migration en V2 | Restauration automatique de la sauvegarde préalable, message clair, application en lecture seule (mécanisme existant à vérifier en recette) |
| Fenêtre publique fermée pendant une présentation | La fenêtre présentateur continue ; bouton « Rouvrir la fenêtre publique » |
| Écran externe débranché pendant une présentation | Bascule immédiate en mode un écran sécurisé : la fenêtre présentateur se ferme, aucune note ne s'affiche sur l'écran restant |
| Partage de l'écran entier détecté ou suspecté | Impossible à détecter de façon fiable : le rappel « partager la fenêtre » s'affiche avant chaque présentation, et le mode un écran sécurisé reste proposé |
| Session Sales Studio interrompue | Reprise à l'identique (étape, diapositive, saisies) |

## F14. Rythme et temps cibles (mesurés en recette, D-9)

| Parcours | Objectif V2 [R] | Référence actuelle |
|---|---|---|
| F1 : identifier la première action | ≤ 10 s, 0 navigation | 4 écrans [V] |
| F2 : traiter une réponse positive jusqu'au RDV créé | ≤ 2 min, 1 écran | 3 à 4 écrans [V] |
| F3 : valider une piste et son message | ≤ 45 s par piste, 1 écran | 3 onglets [V] |
| F6 : de la découverte au devis prêt à finaliser | ≤ 3 min, 0 ressaisie | Saisie complète [V] |
| F8 : de l'opportunité gagnée au projet créé | ≤ 30 s | Existant (non mesuré) |
| F9 : enregistrer un paiement | ≤ 20 s | Existant (non mesuré) |

Ces durées sont des **cibles de conception**, à confirmer sur des maquettes puis en recette. Ce ne sont pas des mesures.

## Parcours phase 3.2 (ajout v1.3)

**F-32-1 Devis accepté → projet et factures.** Le devis D-2026-0027 est accepté (signature à l'écran) → l'entreprise passe automatiquement en client → une boîte de dialogue propose : opportunité « Gagnée », projet depuis « Création de site Internet », facture d'acompte de 30 % en brouillon ; le solde est proposé au jalon « Mise en ligne » et la maintenance à proposer → vous confirmez (« Confirmer 3 actions ») → aucun document n'est émis ni envoyé.

**F-32-2 Relance d'une facture échue.** F-2026-0014 échue depuis 12 jours → la relance 1 est préparée depuis le modèle « Facture échue » (sans IA) → elle apparaît dans « À faire » (Accueil, Facturation, fiche client) → vous la relisez et l'envoyez → le journal l'enregistre.

**F-32-3 Plan mensuel.** Objectifs › Plan et effort → vous saisissez les cibles → le calculateur déduit le pipeline pondéré et remonte jusqu'aux messages par jour → vous ajustez les hypothèses (sources affichées) → vous enregistrez → le suivi quotidien et hebdomadaire s'appuie sur ce plan.

**F-32-4 Conclusion d'un RDV.** Sales Studio › Conclusion → compte rendu pré-rempli depuis la découverte (sans IA ; résumé IA sur demande) → 4 critères de qualification → « RDV qualifié » compté dans l'objectif → propositions (étape, montant) confirmées une par une → enregistrement.

**F-32-5 Temps et rentabilité.** Fiche projet → saisie manuelle ou minuteur → la rentabilité estimée se met à jour → à la clôture, la rentabilité réelle remplace l'estimation.

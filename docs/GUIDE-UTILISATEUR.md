# Guide utilisateur

## Prise en main

- **Menu** : l'essentiel au quotidien — **Aujourd'hui**, **Prospection** (Prospects, Pipeline, Agent de prospection), **Ventes** (Contrats et signatures, Devis, Factures), **Gestion** (Clients, Projets, Catalogue, Modèles). Les autres rubriques (Tableau de bord, Entreprises et contacts, Activités et relances, Paiements, Contrats récurrents, Documents, Rapports) sont sous **« Plus »** : rien n'a été supprimé.
- **Aujourd'hui** (page d'accueil) : vos **objectifs** (prises de contact du jour, rendez-vous de la semaine, devis et chiffre signé du mois) avec leur progression, **ce qu'il faut faire maintenant** (prospects à valider, messages à envoyer, relances, signatures en attente, factures en retard), vos rendez-vous et vos statistiques sur 30 jours. Bouton **« Mes objectifs »** pour les régler.
- **Célébrations** : objectif atteint, rendez-vous décroché, devis signé — une seule fois, désactivables dans « Mes objectifs ».
- **Recherche globale** : `Ctrl+K` (ou `Cmd+K` sur Mac).
- **Bouton « Créer »** et raccourcis : `Ctrl+Alt+P` prospect, `Ctrl+Alt+D` devis, `Ctrl+Alt+F` facture, `Ctrl+Alt+A` activité.
- **Cloche** : notifications calculées (relances en retard, factures échues, devis qui expirent, sauvegarde ancienne…).
- **Thème** clair / sombre : icône lune/soleil, ou Paramètres → Apparence.

## Contrats et signatures

Ventes → **Contrats et signatures** réunit les **devis à faire signer** et vos **contrats de prestation** :
- **Devis** : « Faire signer sur place » ouvre l'écran de signature (le client signe sur votre ordinateur ou tablette).
- **Contrats depuis la trame** : « Nouveau contrat » → choisissez le client (coordonnées reprises de sa fiche), une **offre enregistrée** (ex. « Accompagnement complet »), le type **Abonnement récurrent** (facturation, durée d'engagement, reconduction tacite, préavis) ou **Paiement unique** (prix total, acompte, délai), le prix et la date d'effet ; modifiez, ajoutez ou supprimez les **lignes de prestations** et d'engagements ; ajoutez des conditions particulières si besoin. L'aperçu PDF se met à jour en direct ; les cases manquantes sont surlignées. « Enregistrer comme offre » mémorise ce paramétrage pour les prochains contrats. Le texte des articles est celui de votre contrat relu par votre avocat ; les passages ajoutés pour les variantes (paiement unique, durée fixe…) sont signalés à l'écran pour relecture.
- **Contrat déjà prêt** : « Importer un PDF » → titre, client, devis lié (facultatif), PDF, signataire. Puis « Envoyé » quand vous l'avez transmis, et « Signé » en joignant le PDF signé : il est conservé et verrouillé, le devis lié peut passer à « Accepté » (le prospect devient client) et, pour un abonnement, la **facturation récurrente** est préparée automatiquement dans « Contrats récurrents ».
- **Signature à distance par DocuSign** : en préparation (voir RAPPORT.md).

## Le parcours complet, du prospect au paiement

1. **Créer le prospect** : Créer → Prospect. Saisissez l'entreprise, le contact, le site, l'URL Google Business Profile, la source, le potentiel. Les **doublons potentiels** (nom, email, domaine, téléphone, site, SIRET) sont signalés pendant la saisie.
2. **Suivre les échanges** : sur la fiche, « Relance » planifie une action datée (rappel Windows possible) ; « Créer → Note » consigne un appel ou un échange. Tout apparaît dans la **chronologie** de la fiche. La prochaine action de la fiche se met à jour automatiquement.
3. **Opportunité** : Créer → Opportunité (montant, probabilité, date de clôture). Dans le **Pipeline**, faites glisser la carte d'une étape à l'autre.
4. **Devis** : depuis la fiche, Créer → Devis. Les coordonnées sont reprises automatiquement. Ajoutez des prestations du **catalogue** en un clic ou des lignes libres, sections et textes, sans limite de nombre. Le brouillon s'enregistre automatiquement.
5. **Finaliser** : « Finaliser » fige le devis (version, empreinte SHA-256, PDF définitif). Pour toute modification ultérieure : Actions → **Nouvelle version** (l'ancienne est conservée).
6. **Signature** : « Faire signer » ouvre une fenêtre séparée réservée au document. Le client saisit son nom, recopie « Bon pour accord », signe au doigt / stylet / souris et coche le consentement. Le devis passe à **Accepté**, le prospect devient **client** (même fiche) et Signal Desk propose de créer le **projet**.
7. **Facturer** : sur le devis accepté, « Facturer » : facture totale, facture d'acompte (% ou montant) ou facture de solde (acomptes déduits automatiquement par taux de TVA). Vérifiez le brouillon puis **Émettre** : le numéro définitif est attribué à ce moment.
8. **Paiements** : « Enregistrer un paiement » (plusieurs paiements possibles). Le solde restant dû et le statut (partiellement payée, payée, en retard) se mettent à jour.
9. **Relances** : « Relancer » prépare le rappel avant échéance, la première relance ou la relance finale, à copier ou ouvrir dans votre messagerie.
10. **Tableau de bord et rapports** : facturé, encaissé, restant dû et prévisionnel sont toujours présentés séparément.

## Statut des prospects

Chaque prospect a un statut qui suit le parcours de vente : **Nouveau → À contacter → Contacté → RDV / audit → Devis en préparation → Devis envoyé → Gagné**, plus deux sorties : **À recontacter** et **Perdu**.

- **Changer en un clic** : cliquez sur la pastille de statut dans la liste des prospects ou en haut de la fiche, ou cliquez sur une étape de la frise de la fiche.
- **Vue Tableau** (page Prospects, bouton « Tableau ») : une colonne par statut ; faites glisser une fiche d'une colonne à l'autre.
- **Filtres** : les pastilles au-dessus de la liste filtrent par statut et affichent le nombre de fiches.
- **Prospects perdus masqués** : ils disparaissent de la liste (filtre « En cours ») et du pipeline pour plus de lisibilité, sans être supprimés. Retrouvez-les avec le filtre **« Perdu »** (liste) ou le bouton **« Afficher les perdues »** (pipeline).
- **« Perdu »** demande un motif (budget, concurrent, pas de réponse…) ; **« À recontacter »** demande une date et crée la relance correspondante.
- **Pipeline commercial synchronisé** : chaque prospect a une carte dans le pipeline, placée dans l'étape correspondant à son statut. Changer le statut déplace la carte ; déplacer la carte change le statut (« Client gagné » demande toujours une confirmation). La première opportunité que vous créez pour un prospect remplace sa carte automatique ; si un prospect a plusieurs affaires, chacune suit son propre devis. Le lien étape ↔ statut se règle dans Paramètres → Pipeline.
- **Mises à jour automatiques** (sans jamais faire reculer un statut) : appel ou email réalisé → Contacté ; rendez-vous ou audit réalisé → RDV / audit ; devis créé → Devis en préparation ; devis finalisé → Devis envoyé ; devis accepté ou signé → Gagné (la fiche devient client) ; devis refusé (et aucun autre en cours) → Perdu ; devis expiré → À recontacter. Chaque changement est inscrit dans la chronologie de la fiche.

## Agent de prospection

Commercial → **Agent de prospection** (mode d'emploi complet : AGENT-PROSPECTION.md).

1. **Réglages** : activez l'agent, vérifiez cibles, présentation, offre et lien de rendez-vous.
2. **Vue d'ensemble** : « Lancer la tournée maintenant » (ensuite automatique chaque jour à l'ouverture).
3. **Prospects détectés** : ouvrez les fiches qualifiées, lisez l'audit et le score, **Valider et ajouter au CRM** ou **Écarter**.
4. **Messages** : relisez, envoyez vous-même (messagerie, LinkedIn, téléphone), confirmez l'envoi : relances planifiées automatiquement.
5. Avec « Lecture des réponses » activée (Réglages → Services connectés), les réponses arrivent dans **Messages → Réponses** : STOP appliqués automatiquement, relances suspendues dès qu'un prospect répond. Sinon, indiquez la **réponse** sur la fiche (intéressé, rendez-vous pris, pas intéressé, STOP).
   - **Relances du jour** : en haut de Messages → À envoyer, cochez et envoyez-les en une fois.
   - **Audit offert** : bouton « Audit offert (PDF) » sur la fiche ; case « Joindre l'audit » sur le premier email.
   - **Ciblage** : Réglages → Cibles (secteurs, rayon autour d'une ville, mots exclus).
6. **Appels du jour** : un prospect à la fois, son numéro (cliquable), les points de l'audit à citer et le script. Après l'appel, un clic : **RDV pris**, **À rappeler**, **Pas joignable** (nouvel essai 2 jours ouvrés plus tard, 3 essais au maximum), **Pas intéressé**, **Ne plus contacter**. La fiche du CRM, le pipeline et les relances sont mis à jour.
   - **Séquence mixte** : quand le premier email part, les relances sont planifiées par email (J+4, J+10) et par téléphone (J+2, J+7, jours ouvrés). Réglages → Rythme pour changer ces jours.
   - **Rendez-vous** : une confirmation écrite (à valider dans Messages) et un rappel la veille (dans les relances du jour) sont préparés. Rendez-vous pris via votre lien de réservation : seul le rappel est préparé (l'outil de réservation envoie déjà la confirmation).
7. **Rapports** : le bilan de chaque jour.

## Ce qui compte dans le « chiffre signé »

Chaque signature compte une seule fois : **devis accepté**, **contrat signé** (trame de contrat ou
contrat importé — paiement unique : prix total, le jour de la signature ; récurrent : **chaque échéance
à sa date**, pendant la durée d'engagement, à partir de la date de début du contrat — un contrat à
149 €/mois compte 149 € dans le chiffre signé de chaque mois, pas 149 € × 12 d'un coup), ou **affaire
gagnée** sans devis ni contrat (ci-dessous). Le nombre de signatures, lui, ne compte le contrat qu'une fois.

## Client signé sans devis Signal Desk

Choisissez le statut **« Gagné — client »** sur la fiche : Signal Desk demande le **montant signé (HT)**.
La fiche devient client, l'affaire passe en « Client gagné » dans le pipeline, et le montant compte
dans le **chiffre signé du mois** (Aujourd'hui → objectifs) et le **tableau de bord**. Pour corriger le
montant, choisissez à nouveau « Gagné ». Un devis accepté dans Signal Desk est compté automatiquement
(pas de double comptage). L'objectif de la semaine porte sur les **rendez-vous obtenus**.

## Ma micro-entreprise

Gestion → **Ma micro-entreprise** : chiffre d'affaires encaissé (base de la déclaration URSSAF), déclaration à faire avec son échéance (bouton « J'ai déclaré »), cotisations estimées, plafonds micro et TVA. Dans **Réglages**, choisissez votre type d'activité (BNC ou BIC) et votre rythme de déclaration ; les taux sont des valeurs de référence 2026 à vérifier sur autoentrepreneur.urssaf.fr. Le calcul repose sur les paiements enregistrés dans Signal Desk.

**Livre des recettes** (obligatoire en micro-entreprise), en bas de la même page : choisissez l'année ; les
encaissements enregistrés dans la page Paiements apparaissent dans l'ordre chronologique, numérotés, avec
la date, le client, la nature de l'opération, la facture correspondante, le mode et la référence du
règlement et le montant, puis les totaux par mois et le total de l'année. Boutons **PDF** (A4 paysage, à
conserver ou imprimer) et **CSV** (Excel). Le livre est construit à partir de vos paiements : pensez à
enregistrer chaque encaissement (Paiements → Enregistrer un paiement).

**Enregistrer un paiement** (page Paiements) : un paiement est toujours rattaché à une facture émise.
La liste propose les factures émises en attente, les factures en **brouillon** (Signal Desk les émet
d'abord, après confirmation) et la **prochaine échéance de chaque contrat récurrent** pas encore
facturée (par exemple un client mensuel qui paie sa première échéance avant la date de facturation
prévue) : Signal Desk crée la facture de la période, l'émet, puis vous enregistrez le paiement.

## Points clés

- **Une facture émise ne se modifie pas et ne se supprime pas** : utilisez Actions → **Créer un avoir** (total ou partiel). Un avoir total passe la facture en « Annulée (avoir) ».
- Un **brouillon de facture** n'a pas de numéro : le supprimer ne crée pas de trou dans la numérotation.
- Les **coordonnées** du client et de votre entreprise sont **figées** dans chaque document émis.
- Le **catalogue** n'est jamais modifié par un devis, et inversement.
- **Archiver** une fiche la masque des listes sans rien supprimer.
- **Fusionner** deux fiches : Entreprises → Doublons. Tout l'historique est rattaché à la fiche conservée.
- **Import / export CSV** : Prospects → Importer CSV (association des colonnes, doublons ignorés par défaut) ; Exporter CSV (séparateur « ; », compatible Excel).

## Devis réalisés en dehors de Signal Desk

Devis → **Devis externes** (ou, depuis une fiche client, Créer → Devis externe) :
- **Enregistrer un devis externe** : client, référence d'origine, date, objet, statut (envoyé, en attente de signature, accepté, refusé, expiré), montant(s) HT avec leur taux de TVA — sans ressaisir le détail des lignes —, PDF d'origine (facultatif, conservé verrouillé), note.
- **Importer plusieurs devis (CSV / Excel)** : colonnes Client, Référence, Date, Montant HT (obligatoires), Taux TVA, Désignation, Objet, Validité, Statut, Date d'acceptation, Email, Adresse, Code postal, Ville. Un modèle de fichier est téléchargeable. Plusieurs lignes avec le même client et la même référence forment un seul devis. Les clients sont retrouvés par leur nom (sinon une fiche est créée) ; un devis déjà enregistré n'est jamais importé deux fois. Depuis Excel : « Enregistrer sous » → « CSV (séparateur : point-virgule) ».

Le devis reçoit un numéro interne, garde sa référence d'origine (affichée, recherchable, citée sur les factures), compte dans le tableau de bord, les rapports et le pipeline, et se facture comme un autre devis (totale, acompte, solde). Un devis accepté convertit le prospect en client. Signal Desk ne génère jamais de PDF à sa place : pour le faire signer dans Signal Desk, joignez d'abord son PDF d'origine.

## Projets et contrats

- **Projets** : statuts configurables, tâches avec échéances, fichiers, devis et factures liés. Les **modèles de projet** (Paramètres → Projets) créent automatiquement la liste de tâches.
- **Contrats récurrents** : montant, périodicité, dates. Les factures de chaque période sont **préparées en brouillon** (jamais en double). L'émission automatique n'a lieu que si elle est activée dans Paramètres → Automatisations **et** sur le contrat.

## Documents

Tous les PDF émis (devis, devis signés, factures, avoirs) sont classés par année, client, projet et type, avec leur empreinte. « Vérifier un PDF » indique si un fichier reçu est identique à un document émis par Signal Desk. « Ouvrir / imprimer » ouvre le PDF dans votre visionneuse (puis `Ctrl+P`).

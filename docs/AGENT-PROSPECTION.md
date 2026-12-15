# Agent de prospection

Module indépendant du CRM (version 0.6.0) : il recherche des TPE et PME en France, trouve et analyse leur site, calcule un score sur 100, rédige des messages personnalisés que **vous validez et envoyez vous-même**, ajoute les prospects retenus au CRM, planifie les relances, détecte les rendez-vous pris et produit un rapport quotidien. **Aucun service payant n'est utilisé.**

## Mise en route (5 minutes)

1. **Commercial → Agent de prospection → Réglages** : activez l'agent (sans cela, aucun accès réseau). Vérifiez vos cibles (TPE et PME de 1 à 249 salariés, toute la France par défaut), votre présentation et votre offre.
2. **Prise de rendez-vous** : collez votre lien de réservation (guide Google Agenda dans l'écran) et, si possible, l'adresse iCal de votre agenda (https:// ou webcal://, quel que soit l'outil : Google, iCloud, Outlook…) pour la détection automatique des rendez-vous.
3. **Paramètres → Entreprise** : votre nom, email et téléphone figurent dans les messages ; **Paramètres → Emails** : votre signature.
4. **Vue d'ensemble → Lancer la tournée maintenant**. Ensuite, la tournée se lance seule une fois par jour à l'ouverture de Signal Desk.

## La journée type

1. **Tournée** (automatique, 15 à 40 min, en arrière-plan) : relances du jour, rendez-vous de l'agenda, nouvelles entreprises, analyse, score, messages, rapport. Elle ne contacte personne.
2. **Prospects détectés → À valider** : ouvrez une fiche (audit, score détaillé, coordonnées, messages). Décidez : **Valider et ajouter au CRM**, **Écarter**, ou **Rattacher** à une fiche existante si un doublon est signalé.
3. **Messages → À envoyer** : relisez, modifiez si besoin, puis :
   - **Email** : « Ouvrir dans ma messagerie » (le texte est aussi copié), envoyez, puis « J'ai envoyé l'email ». Le prospect passe à « Contacté » ; deux relances sont planifiées (J+4, J+10) dans l'agent et dans vos activités.
   - **LinkedIn** : « Copier la note et ouvrir LinkedIn » (recherche du dirigeant), « Se connecter » → « Ajouter une note » → coller. Après acceptation : « Copier le message ». Puis « J'ai envoyé le message ».
   - **Appel** : script prêt (accroche, constat, demande de rendez-vous, objections) ; « Appeler » puis « Appel passé ».
4. **Réponses** (sur la fiche du prospect) : Intéressé, **Rendez-vous pris** (date → rendez-vous dans le CRM, statut « RDV / audit », pipeline mis à jour), Pas intéressé (→ Perdu), **STOP** (liste d'opposition). Toute réponse annule les relances prévues. Un créneau réservé via votre lien est détecté automatiquement si l'adresse iCal est renseignée.
5. **Rapports** : le rapport du jour (copiable) résume la tournée, les meilleurs prospects, les messages en attente et les rendez-vous à venir.

## Comment l'agent travaille

| Étape | Source (gratuite) | Détail |
|---|---|---|
| Recherche | API publique Recherche d'entreprises (État, base SIRENE / RNE) | Parcours département × secteur × tranche d'effectif, curseur mémorisé. Écarte : entreprises fermées, **opposées à la prospection ou à diffusion restreinte**, associations / fondations / organismes publics, réseaux et franchises (> 3 établissements), activités exclues (holdings, SCI…), concurrents (agences web, édition de logiciels, publicité), entreprises de moins de 12 mois, entreprises déjà détectées, **déjà dans votre CRM** ou en opposition |
| Site | OpenStreetMap (commerces autour du siège) puis noms de domaine probables | Un site n'est retenu que s'il est **vérifié** (SIREN présent sur le site ou dans les mentions légales) ou **probable** (nom + ville). Pages « parking » écartées. Saisie manuelle possible |
| Audit | Analyse locale de 3 à 6 pages (robots.txt respecté) + Google PageSpeed Insights | ~30 contrôles : HTTPS, mobile, vitesse, titre, description, H1, contenu, ville, images, sitemap, données structurées, CMS ancien, outil en ligne (Wix…), contact, mentions légales, cookies sans consentement, ancienneté du site… Chaque constat est relié à une prestation (création, refonte, SEO, performance, conformité, maintenance) |
| Score /100 | Grille fixe | Besoin web 35, référencement 25, capacité de l'entreprise 20, possibilité de contact 10, adéquation 10. Détail affiché sur chaque fiche |
| Messages | Modèles rédigés (sans IA en ligne) | Constats les plus parlants formulés simplement, lien de réservation, deux créneaux libres calculés d'après vos activités, mention RGPD ; note LinkedIn ≤ 300 caractères |
| Rendez-vous | Adresse iCal de votre agenda | Événement rattaché au prospect par son email, son domaine ou son nom ; traité une seule fois |

## Garanties

- **Validation humaine** : aucune fiche n'entre dans le CRM, aucun message n'est envoyé sans vous. Signal Desk n'envoie aucun email lui-même.
- **CRM intact** : l'agent travaille dans ses propres tables ; il ajoute des fiches validées et des activités, ne modifie jamais une fiche existante (rattachement = note ajoutée).
- **LinkedIn** : aucune connexion, aucune collecte, aucune automatisation.
- **RGPD** : voir RGPD-PROSPECTION.md. Opposition vérifiée à la détection, à l'analyse, à la rédaction, à la validation et à l'envoi.
- **Transparence** : chaque requête réseau est consignée (Journal réseau).

## Services connectés (facultatifs, v0.9.0)

Agent de prospection → Réglages → **Services connectés**. Clés et mot de passe sont rangés dans le trousseau du système (Trousseau d'accès sur Mac, Gestionnaire d'identification sur Windows) ; ils ne sont jamais réaffichés ni stockés en clair. Chaque appel payant est consigné (table `api_usage`) et un plafond mensuel l'arrête net.

| Service | Apport | Coût | Garde-fous |
|---|---|---|---|
| **Envoi direct (SMTP)** | Bouton « Envoyer » sur chaque email : départ depuis votre adresse (IONOS : `smtp.ionos.fr`, SSL port 465 ou STARTTLS port 587) | Gratuit | Envoi uniquement sur votre clic après confirmation ; prospect validé exigé ; opposition vérifiée ; relances planifiées ensuite |
| **Google Places** | Fiche Google de chaque entreprise analysée : téléphone, site, note et nombre d'avis (constats « peu d'avis » / « note perfectible ») | Payant à l'usage après le quota gratuit mensuel de Google (tarifs à vérifier sur Google Maps Platform) | Plafond de recherches par mois ; données Google effacées après 30 jours pour les prospects non retenus (conditions de Google) |
| **IA Claude** | Email, note et message LinkedIn, accroche d'appel rédigés pour chaque prospect | Paiement à l'usage chez Anthropic (Opus 5.5 : 4 $ / 20 $ par million de jetons ; Sonnet 5.5 : 2 $ / 10 $ ; Haiku 5.5 : 0,10 $ / 0,50 $) | Seuls des faits vérifiés sont transmis (jamais le texte des sites) ; réponse au format imposé et contrôlée ; signature et mention RGPD ajoutées par Signal Desk ; plafond mensuel en dollars ; repli automatique sur les modèles intégrés |

Les appels à Claude et à Google partent de la partie native de l'application, vers ces seuls hôtes (`api.anthropic.com`, `places.googleapis.com`), la clé étant ajoutée à ce moment-là : elle ne transite pas par l'interface.

## Nouveautés v0.10.0

- **Ciblage précis** (Réglages → Cibles) : 14 secteurs prêts à l'emploi (artisans du bâtiment, restaurants, commerces, garages, coiffure-beauté, santé, professions libérales, immobilier…), traduits en codes d'activité officiels ; zone « autour d'une ville » (rayon de 1 à 80 km : les codes postaux des communes du rayon sont calculés une fois via geo.api.gouv.fr) ou départements ; mots exclus dans le nom (holding, SCI…). Changer le ciblage relance la rotation depuis le début.
- **Audit offert en PDF** : rapport de 2 pages à vos couleurs (logo) — note globale et par thème, points forts, points à améliorer avec recommandations, chiffres clés, invitation à réserver un créneau. Téléchargeable depuis la fiche du prospect ; joint au premier email d'une case à cocher (envoi direct), puis rangé dans les documents du client.
- **Lecture des réponses** (Services connectés → Lecture des réponses) : la boîte de réception est lue en lecture seule (IMAP, `imap.ionos.fr` port 993, même mot de passe que l'envoi) toutes les 15 minutes. Seuls les messages d'un prospect contacté (même adresse, même domaine hors messageries grand public, ou rebond le citant) sont retenus, sous forme d'extrait court. STOP / désinscription : opposition enregistrée aussitôt. Réponse : relances suspendues, à qualifier dans Messages → Réponses. Rebond : relances annulées. Réponse automatique : ignorée.
- **Vérification des adresses** : syntaxe, adresses jetables ou « ne pas répondre », domaine qui reçoit des emails (MX) ; badge sur chaque message ; envoi bloqué vers une adresse invalide.
- **Diagnostic d'envoi** : contrôle SPF, DKIM (sélecteurs courants, dont IONOS), DMARC et MX de votre domaine, avec la correction à faire chez l'hébergeur.
- **Relances du jour en un clic** (Messages → À envoyer) : liste cochable avec aperçu, envoi groupé (une pause de 3 s entre deux emails), adresses invalides écartées, bilan affiché.

### v0.12.1 — Tester l'envoi

- Paramètres de l'agent → Services connectés → « Tester l'envoi » : email d'essai vers l'adresse de votre choix (adresse perso…), éventuellement sous la forme d'un exemple d'email de prospection (entreprise fictive, objet préfixé « [EXEMPLE] »).
- Bilan des 30 derniers jours : emails de prospection envoyés directement par Signal Desk (SMTP) et emails seulement marqués « envoyé » après « Ouvrir dans ma messagerie » (ceux-ci ne sont partis que si vous avez cliqué sur « Envoyer » dans votre logiciel de messagerie).

### v0.12.0 — Ton des emails de prospection

- Premier email plus court (50 à 90 mots) et plus doux : un point positif s'il est vérifiable (avis Google), **une seule** observation présentée comme une piste, et une question simple (« Voulez-vous que je vous envoie mes idées ? »). Plus de lien d'agenda ni de créneaux dans le premier email, plus d'arguments anxiogènes (sécurité, obligations légales, CNIL, « vous perdez des clients ») : ils sont réservés à l'échange.
- Objets neutres (« Question sur le site de … », « Entreprise à Ville »).
- Relances courtes, **rattachées au premier email** (en-têtes In-Reply-To / References) : elles s'affichent dans la même conversation chez le destinataire. Sans premier email identifié (envois antérieurs à cette version), l'objet ne porte pas de « Re: ».
- Mention d'information RGPD raccourcie (expéditeur, source des coordonnées, opposition par « STOP » ou par email).
- Consignes de l'IA alignées sur ce ton.
- Messages → À envoyer : bouton « Réécrire avec le nouveau ton » pour les emails pas encore envoyés (premiers emails repassés en brouillon pour relecture, relances aux mêmes dates ; rien n'est envoyé ; les modifications manuelles de ces emails sont remplacées, après confirmation).

### v0.11.4 — Délivrabilité : en-tête Message-ID et renvoi des emails refusés

- Chaque email envoyé porte désormais un en-tête `Message-ID` unique (`<date.aléatoire@votre-domaine>`). Les versions précédentes n'en mettaient pas : Gmail refuse ces emails (« 550 5.7.1 Messages missing a valid Message-ID header ») et d'autres serveurs les classent en spam.
- Les rebonds sont distingués : **adresse invalide** (boîte inexistante, à corriger) ou **refus technique** (l'adresse est bonne, l'email peut être renvoyé).
- Agent → Messages → Réponses : bouton « Préparer le renvoi » sur un rebond technique, et « Préparer le renvoi des emails refusés » pour tous. L'email initial est recopié en brouillon dans « À envoyer » : rien ne part sans votre validation.

### v0.11.1 — Copie des emails dans « Envoyés »

Un email envoyé par SMTP part bien, mais aucun serveur n'en range de copie
dans le dossier « Envoyés » : c'est normalement le logiciel de messagerie
(Mail, Outlook, webmail) qui le fait. Signal Desk le fait désormais aussi.
Après chaque envoi réussi, une copie (marquée comme lue) est déposée par IMAP
dans le dossier des messages envoyés. Ce dossier est repéré par son attribut
standard \Sent ou par son nom (Envoyés, Éléments envoyés, Sent…). Le serveur
utilisé est celui de la carte « Lecture des réponses » (imap.ionos.fr par
défaut), avec le même identifiant et le même mot de passe. C'est la seule
écriture faite dans votre boîte : rien n'est lu, déplacé ni supprimé
ailleurs. Si la copie échoue, l'email est quand même parti, et un message le
précise. Interrupteur : Services connectés → Envoi direct des emails.

### v0.11.0 — Plus de rendez-vous : appels, séquence mixte, rappels

- **Appels du jour** (nouvel onglet) : la liste des appels à passer. Les
  relances après un email viennent en premier, puis les premiers appels par
  score. Pour chaque appel : numéro cliquable, dirigeant, points de l'audit à
  citer, script, note libre, puis l'issue en un clic. Choisir une issue vaut
  validation : le prospect est ajouté au CRM s'il n'y était pas, sauf pour
  « Pas intéressé » et « Ne plus contacter ». Rien n'est composé
  automatiquement.
  - « RDV pris » : rendez-vous dans le CRM, pipeline « RDV », relances
    annulées.
  - « À rappeler » : l'appel revient le jour choisi.
  - « Pas joignable » : nouvel essai 2 jours ouvrés plus tard, et retrait
    après 3 essais. Les emails prévus continuent.
  - « Pas intéressé » / « Ne plus contacter » : relances annulées, et
    opposition enregistrée pour STOP.
- **Séquence mixte** : à l'envoi du premier email, l'agent planifie les
  relances email (réglage existant, J+4 et J+10 par défaut) et les relances
  téléphoniques (nouveau réglage, J+2 et J+7 par défaut, reportées au lundi
  si elles tombent un week-end). Le script d'appel déjà préparé devient la
  première relance (pas de doublon). Son accroche rappelle l'email envoyé.
  Chaque relance apparaît aussi dans l'agenda du CRM.
- **Moins de rendez-vous oubliés** : pour chaque rendez-vous pris, l'agent
  prépare deux messages.
  - Une confirmation écrite, à valider dans Messages (rendez-vous enregistré
    au téléphone ou sur la fiche).
  - Un rappel la veille, ou le vendredi pour un rendez-vous le lundi. Il
    arrive dans les « relances du jour » et peut être envoyé en lot.
  - Pour un rendez-vous détecté dans l'agenda (réservation en ligne), seul
    le rappel est préparé.
  - L'audit PDF peut être joint à ces messages. Rien ne part sans votre
    validation. Réglage : Réglages → Rythme.

### v0.10.3 — Fiches complètes uniquement

Nouveau réglage (Réglages → Rythme) : **Coordonnées exigées pour proposer un
prospect**. Choix : téléphone et email (par défaut), email seul, téléphone
seul, ou aucune. Une fiche qui n'a pas les coordonnées demandées n'arrive
pas dans « À valider » et aucun message n'est préparé pour elle. Elle reste
dans « Analysés (incomplets ou sous le seuil) », où rien n'est supprimé, et
sa page indique ce qui manque. Si vous la complétez avec « Modifier », elle
passe aussitôt dans « À valider ». À l'enregistrement du réglage, les
prospects déjà proposés sont triés de la même façon, sauf ceux déjà
contactés. Leurs messages non envoyés sont annulés. Depuis la v0.10.4, ce tri
est aussi fait automatiquement à chaque ouverture de l'agent.

### v0.10.2 — Moins de demandes d'accès au trousseau (macOS)

Chaque secret (mot de passe email, clé Claude, clé Google) n'est plus lu
qu'une seule fois par lancement : la valeur reste en mémoire de l'application
le temps de la session (jamais écrite sur disque, jamais renvoyée à
l'interface). Avant, chaque vérification « clé configurée ? » relisait le
trousseau, ce qui pouvait faire réapparaître la fenêtre macOS toutes les
quelques secondes. Après une mise à jour, macOS redemande l'autorisation une
fois par secret (l'application n'est pas signée par un certificat Apple) :
cliquer « Toujours autoriser ».

### v0.10.1 — Google Places plus efficace

- Recherche avec l'adresse complète ; reconnaissance d'un entrepreneur individuel par le nom de famille du dirigeant (« Plomberie Dupont ») ; à défaut, second essai « activité + adresse » (fiche retenue seulement à moins de 150 m, même code postal). Ce second essai compte comme une recherche de plus.
- Résultat affiché sur la fiche du prospect (« Fiche Google : trouvée / aucune fiche correspondante / erreur ») et après « Relancer l'analyse » ; dernier appel en échec affiché dans Services connectés avec la cause (API non activée, facturation, clé invalide ou restreinte).

## Limites connues

- Un site protégé contre les robots est classé « À vérifier » (adresse indiquée, à contrôler vous-même).
- Sans service payant, le site d'une partie des TPE n'est pas retrouvé automatiquement (pas de site, nom de domaine sans rapport avec le nom). Ces entreprises sont classées « Aucun site » — souvent vos meilleures cibles pour une création — avec un bouton « Chercher sur Google » pour vérifier.
- L'annuaire officiel ne publie ni téléphone ni email. L'agent les reprend du site de l'entreprise et d'OpenStreetMap ; sinon, la fiche propose « Chercher sur Google Maps » (souvent téléphone et site en un coup d'œil) : collez-les avec « Modifier », les messages email et appel sont alors préparés automatiquement.
- PageSpeed Insights sans clé a un quota gratuit limité : en cas de dépassement, la mesure est simplement omise. Une clé Google gratuite (Réglages → Rythme) relève ce quota.
- OpenStreetMap (service bénévole) est parfois saturé : après deux échecs, l'agent cesse de l'interroger pendant 30 minutes et se fie aux noms de domaine.
- La tournée et la détection des rendez-vous ne fonctionnent que lorsque Signal Desk est ouvert.
- Les réponses ne sont lues que si vous activez « Lecture des réponses » ; le classement (STOP, refus, réponse) repose sur des mots-clés : une réponse ambiguë reste « à traiter » pour vous. La lecture IMAP n'a pas pu être essayée sur une vraie boîte pendant le développement (tests avec boîte simulée ; connexion TLS réelle vérifiée par la CI).
- Le diagnostic DKIM ne teste que des sélecteurs courants : un sélecteur personnalisé peut donner un faux « à améliorer ».
- Les emails envoyés directement (SMTP) n'apparaissent pas dans le dossier « Envoyés » du webmail ; ils figurent dans la chronologie du prospect.
- Google Places et l'API Claude n'ont pas pu être essayés avec de vraies clés pendant le développement : leur fonctionnement est vérifié par des tests avec des services simulés.

## Sécurité du réseau

Tout passe par une seule commande native (`net_fetch`, `src-tauri/src/net.rs`) : http/https uniquement, ports 80 et 443, GET et HEAD, en-têtes limités, aucun cookie, adresses privées et locales refusées (DNS et redirections), 5 redirections au plus, 90 s et 5 Mo maximum, cadence minimale par site, User-Agent générique sans information personnelle. L'interface reste bloquée par la CSP.

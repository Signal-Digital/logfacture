# Audit de l'agent de prospection — Signal Desk

*Audit du 30/12/2026, en lecture seule, sur la version de production installée (2.0.0, commit 7613de0).*

## Ce qui a été fait, et ce qui ne l'a pas été

| Fait | Non fait (consignes) |
|---|---|
| Relecture complète du code : collecte et validation des adresses, envoi SMTP, lecture IMAP, classement des rebonds et réponses, garde-fous, modèles de messages, indicateurs de l'accueil | Aucune modification du code source |
| Tests ponctuels sur une **base fictive** (adresses en `.invalid`), supprimés ensuite | Aucun accès ni modification à la base de production |
| Interrogation DNS publique du domaine d'envoi (MX, SPF, DKIM, DMARC, listes de blocage) | Aucun email envoyé, même de test |
| Script d'extraction **en lecture seule** pour votre Mac (`audit-rebonds.sh`), testé sur la base fictive | Aucune réactivation, suppression ou déploiement |

**Limite principale :** votre base de production n'est que sur votre Mac. Les 14 rebonds réels, leurs codes SMTP et la provenance de chaque adresse n'ont donc **pas encore été examinés**. Le script fourni les extrait sans rien modifier (section 9). Tant qu'il n'a pas tourné, les causes « données » ci-dessous restent des **hypothèses**, signalées comme telles.

---

## 1. Synthèse

1. **Le chiffre « 14 rebonds sur 7 jours » est faux par construction (bug vérifié).** L'application enregistre la date de réception au format des en-têtes email (`Wed, 23 Dec 2026 …`), puis la compare à une date ISO (`2026-12-23T…`). Toutes les dates commençant par une lettre sont « plus grandes » qu'une date commençant par un chiffre. **Tous les rebonds jamais reçus sont donc comptés comme « 7 derniers jours ».**
   - Le taux de 16,87 % divise un nombre de rebonds **depuis l'origine** par des envois **sur 7 jours**. Il n'est pas interprétable.
   - Le taux réel peut être plus bas ou plus haut ; seule votre base le dira.
2. **« 0 réponse positive sur 30 jours » est aussi faux par construction (bug vérifié).** L'indicateur de l'accueil utilise la même comparaison, dans l'autre sens. Il vaut **toujours 0**, quelles que soient les réponses reçues. Une réponse « intéressée » de test, reçue 3 jours avant, donne 0.
   - Il faut donc vérifier dans la Messagerie (catégories Intérêt, Renseignements, Tarif, Références) avant de conclure à l'absence de réponses.
3. **Des messages qui ne sont pas des échecs sont classés « rebond » (bug vérifié) :**
   - avis de **retard temporaire** (« Delivery Status Notification (Delay) », « Warning: message delayed ») ;
   - **accusés de lecture**.

   Les relances du prospect sont alors annulées et l'adresse marquée « à corriger » à tort.
4. **Configuration du domaine d'envoi correcte :** SPF, DKIM et MX IONOS sont en place. DMARC est présent en mode observation, sans adresse de rapports. Aucun signe de blocage du domaine n'a été trouvé dans les listes consultables.
5. **Les protections d'envoi fonctionnent.** Aucun email ne part sans votre clic. Suspension, plafonds, intervalle, week-end, opposition et doublons à 90 jours sont tous contrôlés avant l'envoi. Deux manques :
   - **aucune liste de suppression définitive** des adresses en rebond définitif ;
   - **aucune suspension automatique** quand le taux de rebond dépasse un seuil : l'alerte s'affiche, mais n'arrête rien.

---

## 2. Analyse des rebonds

### 2.1 Comment l'application détecte et compte un rebond (vérifié dans le code)

- **Lecture :** IMAP en lecture seule, dossier **INBOX uniquement**, 300 messages au plus depuis la dernière lecture, 6 000 premiers octets du corps (`src-tauri/src/mailbox.rs`).
- **Classement « rebond »** (`src/domain/prospecting/inbox.ts`, fonction `classify`). Le message est classé rebond si l'une de ces conditions est vraie :
  - l'expéditeur est `mailer-daemon@`, `postmaster@`, `bounce@`… ;
  - l'objet contient « undeliver », « delivery status », « non remis »… ;
  - le type est `multipart/report`.
- **Rattachement au prospect** (`matchCandidate`) : premier prospect contacté dont l'adresse apparaît **en sous-chaîne** dans le texte du rebond.
- **Effets :** relances annulées, `bounced_at` noté sur le dernier email envoyé, message « Adresse à corriger » ou « raison technique ».
- **Cause** (`bounceReason`), en 3 valeurs :
  - `adresse` : 5.1.x, « user unknown »… ;
  - `technique` : 5.7.x, « spam », « policy », « rejected »… ;
  - `inconnue` : tout le reste.
- **Alerte de l'accueil** (`src/domain/v2/priorities.ts`, `agentFailure`) : au moins 3 rebonds sur « 7 jours », et au moins 10 % des envois des 7 jours.

### 2.2 Défauts constatés (vérifiés sur base fictive)

| # | Défaut | Preuve | Effet |
|---|---|---|---|
| R1 | Fenêtre de 7 jours inopérante : `received_at` au format RFC 2822 comparé à une date ISO | 5 rebonds datés de 40 jours → « 5 rebonds sur 7 jours pour 25 emails envoyés » | Alerte permanente et taux faux. Même défaut dans le diagnostic de délivrabilité, taux sur 30 jours (`conversion.ts:411`) |
| R2 | Avis de retard temporaire (code 4.x.x) classés « rebond » | `classify` → `rebond` pour un avis Gmail et un avis IONOS de retard | Rebonds surcomptés, relances annulées, adresse valide marquée « à corriger » |
| R3 | Accusé de lecture (`multipart/report; report-type=disposition-notification`) classé « rebond » | `classify` → `rebond` | Une **lecture** devient un rebond |
| R4 | Cause mal reconnue : boîte pleine (5.2.2) et domaine inexistant (« Host or domain name not found ») → « inconnue » | `bounceReason` → `inconnue` | Pas de distinction définitif / temporaire ; aucun code SMTP enregistré |
| R5 | Rattachement par sous-chaîne : un rebond pour `info.contact@…` est attribué au prospect `contact@…` | `matchCandidate` → mauvais prospect | Mauvais prospect pénalisé (rare) |
| R6 | Le compteur additionne des **messages**, pas des adresses | Lecture du code | Un même échec compte 2 ou 3 fois (retard puis échec, premier email puis relance) |
| R7 | INBOX seulement | Lecture du code | Un rebond rangé en indésirables ou dans un autre dossier n'est **jamais vu** : sous-comptage possible |
| R8 | La partie technique du rebond (`message/delivery-status` : Status, Final-Recipient, Diagnostic-Code) n'est pas lue, seulement les parties texte | Lecture du code | Code SMTP souvent perdu ; rattachement dépendant du texte lisible |

### 2.3 Les 14 rebonds réels

**Non examinés** (données sur votre Mac). Le script extrait, pour chacun, en masquant les adresses :
- la date réelle d'enregistrement ;
- l'objet et l'expéditeur du rebond ;
- les 700 premiers caractères du texte du serveur, qui contiennent le code SMTP ;
- l'étape concernée (premier email ou relance), la campagne et la variante ;
- la provenance de l'adresse (site, OpenStreetMap, saisie manuelle) et son statut ;
- l'état du site ;
- si l'adresse est sur le domaine du site, et si elle est générique (`contact@`) ou nominative ;
- les doublons.

Classement à faire ensuite, par code :
- **5.1.1 / 5.1.0, « user unknown », « mailbox unavailable »** → adresse inexistante ;
- **« domain not found », « no MX »** → domaine invalide ;
- **5.2.2, « quota », « mailbox full »** → boîte pleine (temporaire au sens commercial) ;
- **5.7.x, « spam », « policy », « blocked »** → refus antispam ou réputation ;
- **4.x.x, « delayed », « will retry »** → erreur temporaire (**pas un rebond**).

---

## 3. Audit de la collecte des emails

### 3.1 Processus (vérifié)

1. **Découverte :** SIRENE (annuaire des entreprises), puis recherche du site officiel. Le site est vérifié : annuaires écartés, ville exigée, SIREN pris en compte seulement s'il est sur la page d'accueil d'un domaine qui ressemble au nom.
2. **Extraction** (`html.ts`) : liens `mailto:` et adresses visibles dans le texte des pages du site (accueil, contact, mentions légales). OpenStreetMap sert de source de repli.
3. **Qualification** (`contacts.ts`, `classifyEmail`) :
   - `confirmee` : domaine identique au site **confirmé** ;
   - `incertaine` : messagerie grand public, site seulement probable, ou OpenStreetMap ;
   - `tiers` : autre domaine professionnel (agence, hébergeur), **jamais utilisée** ;
   - `manuelle` : saisie ou confirmée par vous.
4. **Validation avant envoi :**
   - seules `confirmee` et `manuelle` partent sans action de votre part ;
   - contrôle de syntaxe, adresse jetable, « noreply » et existence d'un serveur de réception pour le domaine (MX, ou à défaut A) ;
   - un domaine sans serveur de réception bloque l'envoi.

### 3.2 Constats

- **Aucune adresse n'est devinée** : pas de construction `prenom@domaine`. Conforme à vos règles.
- **Correspondance entreprise / domaine / adresse : correcte dans le code.** Une adresse d'un autre domaine que le site confirmé est écartée.
- **Limite structurelle (hypothèse principale pour les adresses inexistantes) :**
  - le contrôle MX prouve que le **domaine** reçoit des emails, pas que la **boîte** existe ;
  - beaucoup de sites d'artisans affichent un `contact@leurdomaine.fr` venant d'un modèle de site, alors que la boîte n'a jamais été créée ou a été supprimée ;
  - les hébergeurs (OVH, IONOS…) publient un MX par défaut même sans boîte, d'où un rebond 5.1.1.

  La vérification de boîte par connexion SMTP est exclue (intrusive, contraire à vos consignes, et peu fiable).
- **Adresses obsolètes :** une adresse lue sur un site ancien (copyright de plus de 5 ans, site hors ligne ou non sécurisé) est retenue comme les autres. L'âge du site n'est pas utilisé pour la fiabilité de l'adresse.
- **« Confirmée par vous » contourne tous les contrôles de cohérence.** Une adresse saisie à la main, ou un clic sur « Confirmer l'adresse », la rend envoyable sans autre vérification que le MX.
- **Après un rebond définitif, l'adresse reste `confirmee` sur la fiche** et n'est inscrite sur aucune liste d'exclusion.
  - Le seul garde-fou est l'anti-doublon de 90 jours, qui ne vaut que pour **un autre** prospect.
  - Une adresse en rebond peut donc être réutilisée pour le même prospect (nouveau premier email après réinitialisation ou nouvelle campagne), ou pour un autre prospect après 90 jours.

---

## 4. Audit de la délivrabilité

### 4.1 DNS du domaine d'envoi (interrogé le 30/12/2026 par un résolveur public)

| Élément | Constat | Niveau |
|---|---|---|
| MX | `mx00.ionos.fr`, `mx01.ionos.fr` | OK |
| SPF | `v=spf1 include:_spf-eu.ionos.com ~all`, un seul enregistrement | OK |
| DKIM | `s1-ionos._domainkey` (CNAME vers `s1.dkim.ionos.com`, clé publique présente) ; `s2-ionos` présent | OK |
| DMARC | `_dmarc` est un CNAME vers `dmarc.ionos.fr`, valeur `v=DMARC1; p=none;` | Présent, **sans `rua`** : vous ne recevez aucun rapport |
| Listes de blocage du domaine | SURBL : non listé. Spamhaus DBL : réponse « non listé », mais **peu fiable** (Spamhaus refuse les résolveurs publics). URIBL : requête refusée, **non vérifié** | Indicatif seulement |

**Non vérifiable d'ici :**
- la réputation des IP d'envoi IONOS (mutualisées) ;
- le placement réel en boîte de réception ou en indésirables ;
- les journaux SMTP d'IONOS.

### 4.2 Envoi SMTP et lecture IMAP (vérifié dans le code)

- **Envoi :** `smtp.ionos.fr:465`, TLS implicite.
  - Message-ID au nom de votre domaine (exigé par Gmail) ; relances rattachées au premier email (`In-Reply-To`).
  - Texte brut, aucun lien de suivi, aucun pixel : favorable à la délivrabilité.
- **Pas d'en-tête `List-Unsubscribe`.** Il n'est pas obligatoire à ce volume (les règles Gmail et Yahoo visent plus de 5 000 envois par jour), mais il est recommandé et gratuit.
- **Relances avec pièce jointe PDF possibles** (« audit »). Une pièce jointe envoyée à un inconnu augmente le risque de filtrage.
- **« Accepté par le serveur » ≠ « livré ».** L'application l'écrit correctement : « Email accepté par le serveur d'envoi ». Le KPI « 152 premiers emails acceptés » ne dit rien du placement en boîte de réception, et aucun mécanisme de l'application ne le mesure.

---

## 5. Audit des protections

| Protection | Constat (vérifié dans le code) | Verdict |
|---|---|---|
| Validation humaine | Chaque envoi part d'un clic. Aucun envoi automatique en arrière-plan. Campagnes « pilote » : prospect puis premier email à approuver | OK |
| Suspension | Bloque premiers emails et relances (confirmations de RDV permises). Réactivée automatiquement après chaque mise à jour | OK |
| Suspension **automatique** | **Absente.** L'état « Agent en erreur » n'empêche aucun envoi | À ajouter |
| Plafonds (10 nouveaux, 20 au total, par campagne) | Contrôlés avant chaque envoi, relances prioritaires | OK |
| Intervalle de 120 s | Contrôlé à l'unité. En lot : pause égale au réglage, au moins 3 s | OK |
| Week-end | Aucun envoi de prospection | OK |
| Déduplication | Même adresse ou même domaine professionnel : pas de second contact pour un autre prospect pendant 90 jours ; SIREN unique | OK, mais **limité à 90 jours** |
| Après rebond, réponse ou opposition | Relances annulées ; relance impossible sans lecture fraîche de la boîte (moins de 5 min) | OK, sauf faux rebonds R2 et R3 |
| Opposition (adresse, domaine, SIREN) | Vérifiée avant l'envoi et à l'envoi | OK |
| Anciens brouillons | Annulés si une réponse ou un rebond arrive. Les brouillons validés **anciens** restent en file sans date limite | Contrôle à ajouter (script, requête 11) |
| Exclusion des rebonds définitifs | **Absente** (section 3.2) | À ajouter |

---

## 6. Audit de l'efficacité commerciale

### 6.1 Faits

- **Messages de campagne** (`segmentMessages.ts`) :
  - 45 à 90 mots, une seule question ;
  - aucune affirmation non validée : un validateur bloque l'envoi sinon ;
  - mention d'opposition « STOP » ;
  - deux variantes : A (question ouverte) et B (offre et échange de 15 minutes).
- **Objets :** « Question pour {nom} », « {nom} {ville} », « Votre site internet » (direct) ; « Renfort web pour {nom} », « Collaboration avec {nom} » (partenaires).
- **Lien de prise de rendez-vous :** seulement dans la première relance, s'il est configuré. Le premier email demande une réponse écrite.
- **Volume :** 152 premiers emails sur 30 jours.
  - En prospection à froid B2B vers des TPE, un taux de réponses positives de 0,5 à 2 % est courant.
  - Avec 1 %, la probabilité d'obtenir **0** réponse positive sur 152 envois est d'environ **22 %** (0,99^152). Zéro n'est donc pas, à lui seul, statistiquement anormal.

### 6.2 Causes possibles de l'absence de réponses positives

| | Cause | Statut |
|---|---|---|
| 1 | Indicateur toujours à 0 (bug R1 inversé) | **Fait vérifié** : le chiffre affiché ne prouve rien |
| 2 | Une partie des emails arrive en indésirables | Hypothèse, non mesurable sans test de placement |
| 3 | Adresses génériques `contact@` lues tard ou par un tiers | Hypothèse (le script mesure la part de génériques) |
| 4 | Faux rebonds (retards) : relances annulées à tort, donc moins de deuxièmes contacts | Hypothèse vraisemblable (mécanisme vérifié) |
| 5 | Cible artisans peu réceptive à l'email ; le téléphone ou le courrier convertit souvent mieux | Hypothèse |
| 6 | Objet « Votre site internet », très courant en démarchage, donc filtré ou ignoré | Hypothèse |
| 7 | Premier email sans proposition concrète en variante A | Hypothèse (comparer A et B avec le script, requête 17) |

---

## 7. Bugs identifiés (récapitulatif)

| Id | Fichier | Gravité |
|---|---|---|
| R1 | `priorities.ts:428`, `conversion.ts:411`, `accueil.ts:103` (et tris : `inbox.ts:229`, `priorities.ts:186`, `messagerie.ts:330`, `replies.ts:112`, `candidates.ts:390`) — dates RFC 2822 comparées à des dates ISO | **Critique** (indicateurs de pilotage faux) |
| R2 | `inbox.ts` `classify` — avis de retard classés rebond | **Élevée** |
| R3 | `inbox.ts` `classify` — accusés de lecture classés rebond | Moyenne |
| R4 | `inbox.ts` `bounceReason` — causes incomplètes, pas de distinction définitif / temporaire | Moyenne |
| R5 | `inbox.ts` `matchCandidate` — rattachement par sous-chaîne | Faible |
| R6 | Comptage par message et non par adresse | Moyenne |
| R7, R8 | `mailbox.rs` — INBOX seule, partie technique du rebond non lue | Moyenne |
| P1 | Aucune exclusion définitive des adresses en rebond | **Élevée** |
| P2 | Aucune suspension automatique sur seuil | **Élevée** |

## 8. Risques classés par criticité

1. **Critique :** décider sur des indicateurs faux (taux de rebond et réponses positives), par exemple abandonner un canal qui fonctionne ou reprendre sur un taux mal compris.
2. **Élevé :** réputation du domaine si les envois reprennent avec des adresses déjà en échec. IONOS peut limiter le compte, et Gmail ou Outlook peuvent classer en indésirables.
3. **Élevé :** pas d'arrêt automatique en cas de dérive.
4. **Moyen :** relances perdues à cause des faux rebonds.
5. **Moyen :** rebonds non vus (dossier indésirables) : un taux réel sous-estimé.
6. **Faible :** conformité. Mention d'opposition présente, opposition respectée, aucune adresse devinée.

---

## 9. Données à extraire sur votre Mac (lecture seule)

Script : `audit-rebonds.sh`, fourni à part.

- Il ouvre la base **en lecture seule**, en fait une copie cohérente dans `~/SignalDesk-migration/audit-rebonds-<date>/` et n'interroge que cette copie.
- Il écrit `rapport-masque.txt`, où les adresses sont masquées (`c***@a***.fr`). Aucun mot de passe n'est lu : ils sont dans le trousseau.
- Rien n'est envoyé sur Internet.

Le rapport contient 20 contrôles, dont :
- le vrai nombre de rebonds sur 7 et 30 jours, comparé au calcul de l'application ;
- le détail de chaque rebond (code serveur, provenance, statut, site, générique ou nominative) ;
- le taux de rebond par provenance ;
- les doublons, et les brouillons actifs après rebond, réponse ou opposition ;
- les adresses en rebond réutilisées ;
- les plafonds par jour, les intervalles de moins de 120 s et les envois en opposition ;
- les réponses intéressées réelles, les modèles utilisés et les réglages d'envoi.

---

## 10. Corrections recommandées (aucune appliquée : votre validation est attendue)

Toutes sont gratuites et ne demandent aucun abonnement.

**Lot 1 — Fiabilité des indicateurs et des rebonds** (priorité 1)
1. Enregistrer `received_at` en ISO (date d'en-tête convertie en UTC). Recalculer les fenêtres sur la date convertie, avec `created_at` en repli. Ajouter une migration additive qui convertit les dates déjà enregistrées, sans rien supprimer.
2. Classer à part « retard temporaire » (4.x.x, « delayed », « will retry ») et « accusé de lecture » : aucun effet sur les relances, rien de compté.
3. Lire la partie `message/delivery-status` : extraire Status (5.1.1…), Final-Recipient et Diagnostic-Code, puis les enregistrer. Rattacher par **adresse exacte** (Final-Recipient), le texte seulement en repli, avec bornes de mot.
4. Classer chaque échec en définitif (5.1.x, domaine inexistant), temporaire (4.x.x, 5.2.2) ou blocage (5.7.x). Compter **une fois par adresse**, et seulement les définitifs dans le taux.

**Lot 2 — Protections** (priorité 1)
5. **Liste de suppression** : toute adresse en échec définitif est inscrite (motif et date) et bloque tout envoi futur, quel que soit le prospect. Le statut de l'adresse sur la fiche passe à « en échec ». L'opposition existante peut servir de support (type « email »).
6. **Suspension automatique** : passer `sending_paused` à vrai si, sur les 50 derniers premiers emails, les échecs définitifs dépassent 3 %, ou si un blocage 5.7.x apparaît. Afficher la raison ; la reprise reste manuelle.
7. Péremption des brouillons validés de plus de 30 jours : retour en relecture.
8. Lecture IMAP du dossier « Indésirables » en plus d'INBOX, en lecture seule.

**Lot 3 — Qualité des adresses** (priorité 2)
9. Score de fiabilité de l'adresse, affiché avant l'envoi :
   - adresse vue sur la page Contact ou les mentions légales, plutôt que seulement dans le pied de page ;
   - site récent (copyright, HTTPS) ;
   - adresse générique sur un site ancien ou non sécurisé = « à vérifier ».
10. Confirmation manuelle d'une adresse : afficher la provenance et le résultat MX avant le clic.

**Lot 4 — Efficacité commerciale** (priorité 2)
11. Remplacer l'objet « Votre site internet » par des objets propres à l'entreprise.
12. Ajouter `List-Unsubscribe` (mailto), sans lien de suivi.
13. Plus de pièce jointe dans les relances : lien vers une page de présentation, ou PDF envoyé seulement sur demande.
14. Mesure A/B par variante et par objet, une fois les indicateurs corrigés.
15. DMARC : ajouter `rua=mailto:<votre adresse>` pour recevoir les rapports gratuits. Ensuite, Google Postmaster Tools (gratuit, vérification du domaine).

## 11. Tests nécessaires

- **Unitaires (base fictive) :**
  - fenêtre de 7 et 30 jours avec des dates RFC 2822 de plusieurs fuseaux ;
  - KPI des réponses positives non nul ;
  - avis de retard Gmail, IONOS et Outlook → non comptés ;
  - accusé de lecture → non compté ;
  - DSN 5.1.1, 5.2.2, 5.7.1 et « domain not found » → bonne cause ;
  - rattachement exact par Final-Recipient ;
  - adresse en suppression → envoi refusé pour tout prospect ;
  - seuil atteint → suspension automatique.
- **Migration :** conversion des dates existantes, idempotente, sans perte, avec retour arrière documenté.
- **Parcours d'écran :** alerte de l'accueil et diagnostic de délivrabilité avec les nouveaux chiffres.
- **Recette sur une copie de la base de production**, jamais sur la base elle-même : comparer les indicateurs avant et après correction.

## 12. Protocole de reprise progressive des envois

Les envois ne reprennent qu'après validation des lots 1 et 2, et sur votre décision.

| Phase | Volume | Conditions d'entrée | Critères d'arrêt immédiat |
|---|---|---|---|
| 0. Nettoyage | 0 | Script lancé ; échecs définitifs inscrits en suppression ; brouillons anciens repassés en relecture | — |
| 1. Contrôle de placement | 2 à 4 emails vers **vos propres** adresses Gmail et Outlook (procédure déjà prévue dans le diagnostic de délivrabilité) | Votre accord explicite | Arrivée en indésirables : corriger avant d'aller plus loin |
| 2. Reprise | 5 premiers emails par jour ouvré pendant 1 semaine, adresses `confirmee` uniquement, sans pièce jointe | Phase 1 en boîte de réception | Échecs définitifs > 3 % (ou 2 sur les 25 premiers), tout 5.7.x, toute plainte |
| 3. Montée | 10 par jour pendant 1 semaine | Phase 2 : échecs définitifs ≤ 2 %, aucun blocage | Idem |
| 4. Régime | 20 par jour (plafond actuel) | Phase 3 conforme | Idem ; revue hebdomadaire du taux et des réponses |

## 13. Limites d'accès aux données

- Base de production non consultée (uniquement sur votre Mac) : le script comble ce manque.
- Journaux SMTP IONOS, contenu de la boîte, dossier Indésirables : non consultés.
- Réputation des IP IONOS, placement réel en boîte de réception, Google Postmaster : non mesurables d'ici.
- Listes de blocage : résultats indicatifs (résolveurs publics refusés par Spamhaus et URIBL).

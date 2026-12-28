# Signal Desk 2.0 — Règles d'interaction

Version 1.3 · corrections finales · 28/12/2026 · remplace la 1.2

## 1. Règles transverses

1. **Rien ne part sans clic explicite.** Les envois, relances, devis et factures demandent une action nommée (« Envoyer », « Valider la piste »). Aucun envoi automatique. Pendant la suspension, les boutons d'envoi de prospection sont désactivés et une infobulle en donne la raison.
2. **Une action principale par écran**, en bouton primaire, en haut à droite ou dans le pied du panneau.
3. **Confirmation proportionnée au risque** :
   - aucune pour une action réversible : annulation possible via la notification pendant 5 s ;
   - une modale pour une action irréversible ou exigée par une décision : remise > 10 % (D-7), exclusion d'une piste, envoi groupé, recul d'étape, opportunité perdue (motif demandé) ;
   - l'action destructrice est en rouge et n'est jamais le bouton par défaut.
4. **Honnêteté des chiffres.**
   - Une valeur inconnue s'affiche « inconnu », jamais 0.
   - Un 0 € saisi reste 0 € et n'est pas masqué automatiquement.
   - Une projection porte l'étiquette « estimation ».
   - « Contactés » signifie « accepté par le serveur », pas « reçu ».
5. **Pas de perte de saisie.** Enregistrement local continu (Sales Studio, réponses, notes). Quitter un écran avec une saisie en cours ne demande rien : la saisie est conservée et retrouvée.
6. **Les propositions de l'IA sont des suggestions.** Elles apparaissent en bleu « à valider ». Le validateur d'affirmations peut les refuser, avec la raison. Rien n'est inséré sans « Accepter ».
7. **Données fictives marquées** dans toute maquette, démo et environnement de développement.

## 2. Clavier

Sur macOS, ⌘ ; sur Windows, Ctrl. Les raccourcis sont affichés dans les boutons, la palette et les infobulles.

| Portée | Raccourci | Action |
|---|---|---|
| Global | ⌘K | Palette de commandes (aller à, créer, rechercher) |
| Global | ⌘1 … ⌘9 | Modules dans l'ordre de la barre latérale |
| Global | ⌘, | Paramètres |
| Global | ⌘N | Créer (menu contextuel selon l'écran) |
| Global | Échap | Fermer la palette, la modale ou le panneau (dans cet ordre) |
| Global | ? | Aide des raccourcis de l'écran |
| Listes | ↑ / ↓ ou J / K | Ligne précédente / suivante |
| Listes | Entrée | Ouvrir dans le panneau |
| Listes | X | Sélectionner la ligne |
| Prospects | V | Valider la piste |
| Prospects | E | Exclure (modale avec motif) |
| Messagerie | R | Répondre |
| Messagerie | ⌘↵ | Envoyer (si autorisé) |
| Messagerie | C | Corriger la catégorie |
| Opportunités | ← / → | Déplacer la carte d'une étape (avec confirmation si elle recule) |
| Présentateur | → / Espace | Diapositive suivante |
| Présentateur | ← | Diapositive précédente |
| Présentateur | chiffre + ↵ | Aller à une diapositive |
| Présentateur | B | Écran noir |
| Présentateur | Échap | Quitter (confirmation) |

Règles :
- l'ordre de tabulation suit l'ordre visuel ;
- le focus est toujours visible (anneau de 2 px) ;
- à la fermeture d'un panneau ou d'une modale, le focus revient à l'élément d'origine ;
- les raccourcis à une lettre sont inactifs dans un champ de saisie.

## 3. Navigation et listes

- **Liste + panneau** : ouvrir un élément ne quitte pas la liste. Le panneau affiche « n sur N » et permet de passer au suivant ou au précédent. Après « Valider » ou « Exclure », la piste suivante s'ouvre automatiquement.
- **Filtres persistants** par module, dans la session et au redémarrage. Ils sont toujours visibles sous forme de puces, avec « Effacer » dès qu'un filtre est actif.
- **Tri explicite** : le tri courant est écrit (« tri : score décroissant »).
- **Sélection multiple** par cases à cocher. Le bouton principal devient « Valider la sélection (n) ».
- **Fil d'Ariane** sur les pages de détail. Échap ou ⌘[ revient à la liste au même défilement.

## 4. Glisser-déposer (Kanban)

- La carte saisie prend l'ombre de déplacement. Les colonnes cibles s'éclairent.
- Déposer sur **Gagnée** ouvre la conclusion (montant final, création de projet proposée). Déposer sur **Perdue** demande le motif.
- Toute action au glisser a un équivalent clavier : ↑ ↓ pour changer de carte, ← → pour changer d'étape (confirmation), ↵ pour ouvrir, M pour « Déplacer vers… ». La carte active a un anneau de focus visible.
- Chaque colonne affiche son total connu et pondéré ; les montants inconnus sont exclus et comptés à part ; 0 € saisi reste 0 €.
- Une opportunité sans activité depuis 14 jours est signalée ; la prochaine action affiche son échéance, en rouge si elle est dépassée.
- La probabilité suit l'étape (D-5). Elle n'est pas modifiable sur la carte.

## 5. Messagerie

- Le classement automatique (12 catégories) est toujours corrigeable (« Corriger la catégorie »). La correction est mémorisée.
- Une réponse négative ou « pas maintenant » arrête les relances, et un avis l'indique dans le fil.
- Le brouillon proposé est un modèle sans IA par défaut. « Proposer avec l'IA » est un clic optionnel.
- Un RDV détecté dans une réponse est **proposé** (« détecté · à confirmer »), jamais créé automatiquement : « Créer le rendez-vous », « Modifier » ou « Ignorer ».
- **Reporter** : préréglages (demain 9:00, lundi, dans une semaine) ou date choisie ; la conversation revient dans « Prioritaires » ce jour-là.
- **Marquer traitée** (E) : la conversation rejoint « Traitées », avec « Annuler » dans le toast.
- Recherche dans les conversations (« / ») ; colonnes redimensionnables ; menus « Modèles » et « Signature ».
- **Règles d'envoi** (tirées de `sendGuard.ts`) : pendant la suspension, premiers emails et relances sont bloqués ; une réponse à une personne qui a écrit, une confirmation ou un rappel de RDV restent possibles ; liste d'opposition et validateur toujours vérifiés. La règle applicable est écrite sous le compositeur.

## 5 bis. Prospection

- Catégorie dérivée du score : Prioritaire ≥ 70, À explorer 50 à 69, Faible < 50 ; « Bloqué » l'emporte quel que soit le score. Rappelé sous le tableau.
- Une affirmation sur le site n'est faite qu'avec une mesure ; sans mesure, c'est un « inconnu » (« Vitesse du site : aucune mesure disponible »).
- Les filtres actifs sont affichés en pastilles et respectés par les compteurs et la sélection.
- Une piste bloquée a une case verrouillée ; un doublon doit être résolu avant validation. La validation par lot ne valide que les pistes éligibles et l'écrit (« 3 sélectionnées · 2 validables »).
- Le premier message se traite dans le panneau : **Approuver** → **En file d'envoi** (attend le clic « Envoyer » et la levée de la suspension) → **Envoyé** (accepté par le serveur).
- « Piste suivante » n'est disponible qu'une fois le message approuvé ou reporté.

## 5 ter. Règle IA par fonction (v1.2, décision du 28/12/2026)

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

- Un mode « Validation humaine » est affiché avec un cadenas et ne se règle pas.
- Toute sortie IA est marquée (« Proposé par l'IA »), passe par le validateur et reste modifiable ; sans clé ou budget atteint : modèles, mention « Rédigé sans IA ».
- Les recommandations automatiques proposent une action, jamais ne l'exécutent.
- Le moteur actuel correspond aux réglages par défaut ; rien n'est modifié.

## 6. Sales Studio

1. **Étapes libres** : les six étapes sont accessibles à tout moment. Seule « Devis » exige au moins une ligne d'offre, et le bouton explique pourquoi s'il est désactivé.
2. **Reprise** : une session interrompue se rouvre à l'étape et à la question où elle s'était arrêtée (« Reprendre Sales Studio »). L'état « Enregistré localement · hh:mm » est toujours visible.
3. **Hors ligne** : « Préparer pour présenter » vérifie que les polices, images et données sont locales. Le présentateur n'émet aucune requête réseau.
4. **Notes privées** : elles ne sont jamais rendues dans la fenêtre publique ni dans l'export PDF client. Trois barrières :
   - séparation des données ;
   - protection contre la capture (hypothèse à prouver au lot 5) ;
   - mode sécurisé mono-écran par défaut quand un seul écran est détecté.
5. **Rappel de partage** : le présentateur rappelle de partager la fenêtre « Signal Desk — Présentation » et non l'écran entier. Le partage d'écran entier n'est pas détectable de façon fiable. C'est dit honnêtement, pas promis.
6. **Versions présentées** : chaque présentation enregistre la version du support (empreinte), les diapositives montrées avec l'horodatage, et le mode (double écran ou sécurisé).
7. **Remise** : au-delà de 10 %, la ligne passe en attention et une confirmation est exigée avant le devis (D-7).
8. **Devis** : le configurateur prépare un **brouillon**. La finalisation et l'envoi restent dans Facturation, avec le moteur de calcul existant.

## 7. Retour d'information

| Situation | Retour |
|---|---|
| Action réussie | Notification de 5 s avec « Annuler » si réversible |
| Action longue (> 1 s) | Bouton en état « en cours » + texte d'avancement |
| Action impossible | Bouton désactivé + infobulle de la raison (jamais de bouton qui ne fait rien) |
| Erreur | Bandeau sur l'écran concerné : ce qui a échoué, ce qui est conservé, quoi faire |
| État durable | Bannière persistante (suspension, hors ligne, sauvegarde ancienne) |

## 8. Accessibilité

- Contrastes AA vérifiés dans les deux thèmes (DESIGN_SYSTEM.md §1).
- La couleur ne porte jamais seule l'information : chaque statut a un libellé ou une icône.
- Cibles cliquables de 28 px minimum (32 px par défaut).
- Libellés `aria-label` sur les boutons-icônes. Rôles `dialog`, `tablist` et `grid` adaptés.
- Agrandissement du texte du système respecté jusqu'à 200 % sans perte de fonction (défilement accepté).
- `prefers-reduced-motion` et `prefers-color-scheme` respectés. Le thème peut aussi être choisi manuellement.

## 9. Ajouts v1.1 pour Sales Studio

- **Éditeur** : vraies miniatures ; vignettes et inspecteur redimensionnables, vignettes repliables ; onglets Bloc / Ressources / Apparence ; ressources locales uniquement ; couleurs limitées aux accents du système ; « Aperçu agrandi » (P). L'éditeur reste un éditeur de blocs structurés.
- **Présentateur** : disposition conservée. Pastille « Protection contre la capture : non vérifiée » tant qu'elle n'est pas prouvée. Pastille de synchronisation ; si la fenêtre publique ne répond plus (> 8 s) : alerte avec « Rétablir la fenêtre », « Écran noir côté prospect », « Passer en mode un écran sécurisé ». Les notes ne sont jamais transmises.
- **Fenêtre publique** : écran d'attente neutre tant qu'aucune diapositive n'est envoyée.
- **Offre** : synthèse séparant ponctuel, remise, acompte, solde et mensualités, avec l'engagement initial total ; « Vue client » sans note, limite de remise ni catalogue, affichable dans la fenêtre publique. Calculs du moteur de devis existant (arrondi au plus proche, demi-unité loin de zéro ; acompte sur le TTC).

## 12. Règles phase 3.2 (ajout v1.2)

**Provenance.** Trois étiquettes, toujours visibles près d'un chiffre qui n'est pas évident : `Réel` (gris, calculé depuis des documents et paiements enregistrés), `Saisi` (bleu, entré à la main), `Estimation` (contour pointillé orange, calcul). Une légende figure en tête des écrans Objectifs et Finances.

**Transitions.** Automatique = aucune action, l'effet est visible dans le journal ; avec confirmation = boîte de dialogue listant chaque action, cases modifiables, bouton « Confirmer N actions » ; manuelle = action explicite. Aucune transition n'émet ni n'envoie un document.

**Documents émis.** Un cadenas et la mention « non modifiable » ; la seule action corrective est l'avoir.

**Minuteur.** Ne démarre jamais seul ; un seul minuteur actif ; arrêté, il propose une saisie modifiable ; temps saisi à la main toujours possible.

**États.** Vide : une phrase et une action utile ; chargement : squelette après 300 ms, aucun chiffre provisoire ; erreur : cause, ce qui est préservé, « Réessayer » ; succès : toast 4 s, annulable quand l'action l'est ; données insuffisantes : pas d'extrapolation ; hors ligne : bandeau, tout reste utilisable.

**Raccourcis ajoutés** (les modules restent accessibles par ⌘1 … ⌘9 dans l'ordre de la barre latérale ; `J/K` restent réservés aux listes). `D` nouvelle dépense (Finances) · `T` saisir du temps (fiche projet) · `Espace` démarrer ou arrêter le minuteur (fiche projet) · `Échap` ferme toute boîte de dialogue · mode un écran : `←/→` naviguer, `B` écran noir, `Échap` quitter.

**Paramètres.** Recherche en tête ; « Essentiel » visible, « Avancé » replié ; un compteur orange signale un réglage à compléter ; zone de danger isolée dans « Données et sauvegardes ».

**Sales Studio, mode un écran.** Activé automatiquement si un seul écran est détecté : aucune note ni information privée n'est affichée, seul un bandeau discret de navigation subsiste.

## 13. Corrections finales (v1.3, validation du 28/12/2026)

- **Notes privées en présentation.** Elles ne sont jamais rendues dans une fenêtre partageable. À la sortie du mode un écran (Échap ou fin du support), un **écran neutre** « Présentation terminée » s'affiche automatiquement. Notes, score et informations internes ne réapparaissent qu'après la confirmation « Partage arrêté · afficher Signal Desk ». L'écran qui précédait la présentation n'est jamais réaffiché tel quel.
- **Budget.** On distingue toujours le **budget présenté** (notre offre, `Réel`) du **budget confirmé par le prospect** (`Saisi`, déclaratif). Le critère de qualification « Budget » n'est coché que si le prospect confirme une enveloppe.
- **Effort commercial.** Deux scénarios : « Pipeline déduit » (par défaut) et « Sans déduction » (prudent, aucune affaire en cours comptée). Si un scénario dépasse le plafond d'envoi, le plafond n'est pas modifié et des leviers sont proposés.
- **Informations techniques.** Empreintes, profils Factur-X, correspondance avec le moteur, résolutions des fenêtres : repliées dans « Détails techniques » ou « Avancé », jamais dans le corps de l'écran. Aucun nom de fichier de code dans l'interface.
- **Tableaux.** Chaque ligne cliquable est atteignable au clavier (`Tab`, puis `Entrée`) et porte un état `aria-selected`. Au-delà de 8 lignes, un pied de pagination indique « 1–n sur N », 25 lignes par page. Le texte principal d'une cellule passe à la ligne plutôt que de déborder.
- **Thème sombre.** Textes secondaires éclaircis : `--text-2` #C3C9D1, `--text-3` #A3ABB5. Le contraste est d'au moins 5,9:1 sur toutes les surfaces sombres, y compris la sélection (WCAG AA).
- **Automatismes.** Les automatismes existants de l'agent et leurs protections sont conservés tels quels. Pour éviter les manipulations inutiles :
  - l'opportunité est créée automatiquement à la confirmation du RDV ;
  - les brouillons de facturation (acompte, solde, abonnements, relances) sont préparés automatiquement ;
  - une seule confirmation regroupe le projet et l'acompte.
  Seuls l'émission et l'envoi restent manuels.

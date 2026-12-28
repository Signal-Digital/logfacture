# Signal Desk 2.0 — Index des maquettes

Version 1.3 · corrections finales · 28/12/2026 · remplace la 1.2

## Comment les voir

- **v1.2 (phase 3.2)** : même fichier `phase3/index.html`, désormais 396 Ko et 115 icônes. Vérifié avec Playwright le 28/12/2026 : 86 captures (`phase3/shots-v32/`), aucune erreur JavaScript, aucune requête réseau, aucun débordement horizontal, aucune icône manquante. Script : `phase3/shoot3.cjs`.

- **Prototype** : ouvrir `phase3/index.html` dans un navigateur (double-clic).
  - Fichier unique et autonome de 287 Ko (v1.1) : CSS, police Inter et 83 icônes Lucide intégrées.
  - Politique de sécurité `default-src 'none'` : **aucune requête réseau, aucune base de données, aucun service externe**.
  - Vérifié avec Playwright le 28/12/2026 (v1.1) : 53 captures, aucune erreur JavaScript, aucune requête hors fichier, aucun débordement horizontal.
- **Navigation** : barre latérale, liens internes, ⌘K / Ctrl+K pour la palette, ⌘1 à ⌘5. L'icône soleil/lune bascule le thème. On peut aussi ajouter `?theme=dark` à l'adresse.
- **Captures v1.1** : dossier `phase3/shots-v11/` (`NN-route-theme-format.png`) : 1440 × 900 ×2 (MacBook Air 13"), 1280 × 800 et 1920 × 1080 (Windows). Les captures v1.0 restent dans `phase3/shots/`.
- **Captures v1.0** : dossier `phase3/shots/`, nommées `NN-route-variante.png`.
  - `light` et `dark` : 1440 × 900, rendu Retina ×2 (MacBook Air 13").
  - `windows-1920` : 1920 × 1080, raccourcis en Ctrl.
  - `etroit-1180` : barre latérale réduite.
- **Isolement** : le prototype est dans le dossier de travail temporaire, hors du dépôt. Aucun fichier du projet n'a été modifié et aucune dépendance n'a été ajoutée.

## Première série (soumise à validation)

| N° | Écran | Route | Captures | Points à valider |
|---|---|---|---|---|
| 1 | Coquille et navigation + palette | `#/palette` | 01 | 3 groupes de navigation, pastille agent « Envois suspendus », palette ⌘K |
| 2 | Accueil | `#/accueil` | 02 (4 variantes) | 7 actions triées, objectif avec reste et projection « estimation », agenda, alertes |
| 4 | Liste des campagnes | `#/prospection` | 04 | Bannière de suspension, « Contactés = acceptés par le serveur » |
| 5 | Page campagne | `#/campagne` | 05 | Entonnoir, test A/B avec alerte « échantillon insuffisant », délivrabilité, protections 20/40 |
| 6 | File des prospects | `#/prospects` | 06 | Score unique, raison principale, campagne d'origine (dont « Sans campagne (historique) ») |
| 7 | Panneau de qualification | `#/prospect` | 07 (4) | Doublon SIREN, score 71 détaillé, preuves étiquetées, validation clavier V |
| 8 | Messagerie | `#/messagerie` | 08 (4) | Files de travail, catégorie corrigeable, brouillon sans IA, RDV créé à l'envoi |
| 9 | Pipeline | `#/opportunites` | 09 (4) | Probabilité par étape, « Montant inconnu », carte à 0 € conservée, zones Gagnée / Perdue |
| 10 | Page opportunité | `#/opportunite` | 10 | Faits, besoin, chronologie, reprise Sales Studio |
| 11 | Sales Studio — Préparation | `#/ss-prep` | 11 | Brief sourcé, inconnues, vérification hors ligne, mode sécurisé mono-écran |
| 12 | Sales Studio — Découverte | `#/ss-decouverte` | 12 | Questions personnalisables, « repris dans… », reprise à la question 4 |
| 13 | Sales Studio — Éditeur | `#/ss-editeur` | 13 (4) | Blocs, suggestion IA refusée par le validateur, notes privées, versions présentées |
| 14 | Sales Studio — Présentateur | `#/ss-presentateur` | 14 | « Protégée contre la capture » (hypothèse), rappel de partage, minuteur, notes |
| 15 | Sales Studio — Fenêtre publique | `#/ss-public` | 15 | Aucune note, aucun contrôle visible |
| 16 | Sales Studio — Configurateur | `#/ss-offre` | 16 (4) | Remise 15 % > 10 % à confirmer, récurrent séparé, acompte 30 %, TVA art. 293 B |

Montants du configurateur (fictifs, vérifiés à la main) :
- 1 490,00 € + 99,00 € × 0,85 = 84,15 € → **1 574,15 € HT** ;
- acompte 30 % = 472,245 €, arrondi à **472,25 €** ;
- maintenance **49 €/mois**, facturée à part.

## Seconde série (après validation de la première)

| N° | Écran | Statut |
|---|---|---|
| 3 | Objectifs | à faire — formule sur le reste à faire (AC-OBJ-11/12) |
| 17 | Fiche client | à faire |
| 18 | Page projet | à faire (temps manuel + minuteur optionnel, D-4) |
| 19 | Facturation | à faire |
| 20 | Finances | à faire |
| 21 | Paramètres | à faire (11 sections) |
| — | Mode sécurisé mono-écran, historique des présentations, états vide / chargement / erreur | à faire |

## Défauts corrigés pendant la vérification visuelle

1. Les icônes appelées dynamiquement (navigation, actions) manquaient dans le sprite. Le script de construction collecte désormais tous les noms Lucide valides.
2. Le score « 71 / 100 » passait sur deux lignes dans le panneau. Il est maintenant insécable.
3. Les cartes Kanban étaient rendues comme des éléments en ligne, avec un fond cassé. Elles s'affichent désormais en bloc, avec des colonnes de 200 px minimum pour faire tenir les zones Gagnée / Perdue en 1440 px.
4. Le libellé de création de RDV dans la Messagerie passait sur trois lignes. Il a été raccourci.
5. Les colonnes du configurateur étaient trop étroites et les libellés étaient écrasés. La grille a été rééquilibrée (240 / flexible / 280 px).

## Limites connues du prototype

- Les données sont statiques. Les champs, cases et glisser-déposer sont représentés mais ne calculent rien.
- La protection contre la capture est représentée, pas démontrée. Sa faisabilité sera prouvée ou infirmée au lot 5, en particulier sur les versions récentes de macOS.
- Les fenêtres Présentateur et Publique sont simulées dans une seule page.

## Version 1.1 : écrans raffinés et nouvelles variantes

Chronologie fictive du lundi 28/12/2026, pour que les écrans se répondent :

| N° | Route | Écran | Moment |
|---|---|---|---|
| 02 | `#/accueil` | Accueil : tendances, comparaisons, 3 priorités + 4 actions | 09:10, avant la réponse à Delorme |
| 06 | `#/prospects` | Liste des pistes, filtre « À valider », sélection en lot | 10:20 |
| 07 | `#/prospect` | Panneau piste : doublon à résoudre, validation désactivée | 10:20 |
| 07b | `#/prospect-msg` | Premier message : Approuver → File → Envoyé, sans IA | 10:24, piste validée et rattachée |
| 08 | `#/messagerie` | Messagerie : recherche, reporter, traitée, RDV à confirmer, modèles | 10:30 |
| 08b | `#/messagerie-reporter` | Menu « Reporter » avec date choisie (15/01/2027) | 10:30 |
| 09 | `#/opportunites` | Pipeline : totaux, pondéré, inactivité, échéances | après 10:31 (RDV Delorme du 31/12 créé) |
| 09b | `#/opportunites-clavier` | Carte active au clavier, menu « Déplacer vers… » | idem |
| 13 | `#/ss-editeur` | Éditeur : miniatures, inspecteur, aperçu | préparation du RDV du 31/12, 14:22 |
| 13b | `#/ss-ressources` | Bibliothèque locale, accents, logo | idem |
| 13c | `#/ss-apercu` | Aperçu agrandi | idem |
| 14 | `#/ss-presentateur` | Présentateur : capture « non vérifiée », synchronisation | RDV du 31/12, 11:12 |
| 14b | `#/ss-presentateur-perte` | Perte de synchronisation et actions de reprise | idem |
| 15b | `#/ss-public-attente` | Fenêtre publique en attente | idem |
| 16 | `#/ss-offre` | Offre, vue interne | idem |
| 16b | `#/ss-offre-client` | Offre, vue client | idem |

Chiffres vérifiés par script (`REFINEMENT_REPORT.md` § 11) : pipeline 13 251 € connus sur 6 affaires, pondéré 7 289,50 € ; offre 1 574,15 € ponctuel, acompte 472,25 €, solde 1 101,90 €, 588 € de mensualités, engagement initial 2 162,15 €.

## Défauts corrigés pendant la vérification visuelle v1.1

1. Débordement horizontal de 47 px dans la Messagerie et le premier message : barre d'outils du compositeur compactée, proposition de RDV intégrée au compositeur, libellé « Approuver → suivante ».
2. Tableau des pistes coupé quand le panneau est ouvert : colonnes secondaires masquées en mode partagé, barre de sélection compacte.
3. Montants coupés en fin de ligne (« 4 190 € », « 2 988 € ») : espaces insécables et retour à la ligne des pastilles.
4. Icône « x » absente du sprite : collecte des noms d'une lettre.

## 3.2 Modules restants (v1.2)

Captures : `phase3/shots-v32/NN-route-theme-format.png`. Les 7 écrans principaux existent en clair et sombre à 1440 × 900 ×2, 1280 × 800 et 1920 × 1080 (clair) ; les 17 variantes en clair et sombre à 1440 et en clair à 1280.

| N° | Route | Écran | Moment représenté |
|---|---|---|---|
| 03 | `objectifs` | Objectifs, suivi de décembre | 8 indicateurs avec provenance, recommandations, historique 6 mois, T4 et année |
| 03b | `objectifs-plan` | Plan et effort de janvier | cibles, hypothèses sourcées, calculateur, pipeline déduit, prévision, garde-fou |
| 17a | `clients` | Clients, liste | filtres enregistrés, signé, encaissé, créances |
| 17 | `client` | Fiche client 360° (Boulangerie Coste) | facture en retard, projet en cours, fidélisation |
| 18a | `projets` | Projets, Kanban | statuts existants, avancement |
| 18b | `projets-liste` | Projets, liste | temps, budget, échéance |
| 18 | `projet` | Fiche projet (refonte Coste) | jalons, tâche bloquée par le client, sous-tâches, temps, budget, rentabilité estimée |
| 18c | `projets-modeles` | Modèles | « Création de site Internet », estimations à valider |
| 19 | `facturation` | Facturation, vue générale | à faire, échéancier, points réglementaires à vérifier |
| 19a | `factures` | Factures et avoirs | brouillons, émises, payées, en retard, avoir |
| 19b | `facture` | Facture F-2026-0014 et relance | aperçu, relance préparée, journal |
| 19c | `facturation-transformer` | Devis accepté → projet et factures | boîte de dialogue « Confirmer 3 actions » |
| 20 | `finances` | Finances, synthèse | dépenses, résultat indicatif, rentabilité par client |
| 20a | `finances-tresorerie` | Trésorerie | soldes saisis, projection, écart non expliqué |
| 20b | `finances-micro` | Micro-entreprise | type d'activité non renseigné, déclaration T4, seuils, échéances |
| 21a | `parametres` | Paramètres, Entreprise | 11 catégories, Essentiel/Avancé |
| 21 | `parametres-ia` | IA et automatisation | matrice des 12 fonctions, protections verrouillées |
| 22 | `ss-mono` | Sales Studio, mode un écran | aucune note affichée |
| 23 | `ss-devis` | Sales Studio, devis | brouillon depuis l'offre, numéro à la finalisation |
| 24 | `ss-conclusion` | Sales Studio, conclusion | qualification 4/4, propositions à confirmer |
| 25 | `ss-historique` | Historique des présentations | versions présentées, durées, incidents |
| 26 | `parcours` | Parcours de référence | 12 étapes, nature de chaque transition |
| 27 | `etats` | États | vide, chargement, erreur, succès, données insuffisantes, hors ligne |
| 00 | `index` | Index du prototype | toutes les routes par groupe |

### Défauts corrigés pendant la vérification visuelle v1.2
- Deux icônes absentes de Lucide (`file-signature`, `clock-plus`) remplacées par `signature` et `alarm-clock-plus`.
- Étiquette « Estimation » isolée sur sa ligne : rattachée au texte.
- Montants coupés dans le calculateur et « €/mois » sur deux lignes : insécables.
- Matrice IA : colonnes fixées ; le mode n'est plus répété dans la colonne de réglage.
- En-tête de la fiche client trop long : identité légale déplacée dans la colonne latérale.
- Boîte de dialogue de transformation : le passage en client, automatique, n'est plus présenté comme une case à cocher.

## Corrections finales (v1.3)

Prototype : 404 Ko, 116 icônes. 101 captures dans `phase3/shots-v32/`, regroupées dans `Signal-Desk-2.0-Maquettes.pdf`.

**Contrôles automatiques** :
- `shoot3.cjs` : aucune erreur JavaScript, aucune requête réseau, aucune icône manquante ;
- nouveau `overlap.cjs` : aucun chevauchement entre éléments frères et aucun contenu qui déborde de son conteneur, sur les 43 écrans, à 1280, 1440 et 1920 px.

| Correction | Écran |
|---|---|
| Tableau et panneau de détail ne se chevauchent plus : colonnes regroupées, détail sous le tableau sous 1500 px, empreinte en « Détails techniques » | `ss-historique` |
| Étiquettes du parcours sur une colonne de 300 px (260 px à 1280), retour à la ligne autorisé | `parcours` |
| Scénario « Sans déduction » (5 clients, 15 RDV, 30 réponses, 429 messages, 22 par jour > plafond 20, leviers) | `objectifs-plan-brut` (nouveau) |
| Budget présenté et budget confirmé distingués ; critère « Budget confirmé par le prospect » | `ss-conclusion` |
| Écran neutre à la sortie du mode un écran | `ss-mono-sortie` (nouveau) |
| Correspondance avec le moteur repliée en « Avancé » ; plus de nom de fichier | `parametres-ia` |
| Empreinte et Factur-X repliés en « Détails techniques » ; sous-titre simplifié | `facture`, `facturation` |
| Pagination et lignes accessibles au clavier sur tous les tableaux | tous |
| Contraste des textes secondaires en sombre | tous |
| Débordements discrets trouvés par le nouveau contrôle : boutons du doublon, tableau A/B, pied du panneau de message, lignes d'offre, dépenses | `prospect`, `campagne`, `prospect-msg`, `ss-offre`, `finances` |
| Opportunité automatique à la confirmation du RDV ; brouillons de facturation automatiques | `parcours` |

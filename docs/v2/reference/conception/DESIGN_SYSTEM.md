# Signal Desk 2.0 — Design system

Version 1.2 · phase 3.2 · 28/12/2026 · remplace la 1.1 (modules restants) · **proposition à valider**
Source de vérité des jetons : `phase3/src/styles.css` (prototype isolé). Ces jetons seront repris tels quels au lot 1, après autorisation.

## 1. Couleurs sémantiques

Contrastes calculés selon la formule WCAG 2.1 (script `phase3/contrast.cjs` et calcul complémentaire du 27/12/2026). Seuils : 4,5:1 pour le texte, 3:1 pour les composants d'interface et le texte ≥ 18,66 px gras.

### 1.1 Surfaces et texte

| Jeton | Clair | Sombre | Usage |
|---|---|---|---|
| `--bg` | #F7F8FA | #101214 | Fond de fenêtre, barre latérale |
| `--surface` | #FFFFFF | #191C20 | Panneau principal, champs |
| `--surface-2` | #F3F4F6 | #1E2226 | Colonnes Kanban, zones secondaires |
| `--raised` | #FFFFFF | #20242A | Cartes, menus, modales |
| `--hover` | #F1F3F5 | #22272C | Survol |
| `--selected` | #E8F4F2 | #12332F | Ligne ou élément sélectionné |
| `--border` | #E4E7EB | #2B3036 | Séparateurs (non essentiels) |
| `--border-strong` | #D3D8DE | #383E45 | Cadre des boutons secondaires |
| `--border-input` | #8A919B | #646C77 | Bordure de champ — 3,18 / 3,22 sur surface ✔ |
| `--text` | #17191C | #F4F5F7 | Texte principal |
| `--text-2` | #4A515B | #B4BBC4 | Texte secondaire — 8,02 / 8,83 ✔ |
| `--text-3` | #646B75 | #8B939D | Métadonnées, aide — 5,38 / 5,50 ✔ |

### 1.2 Accent et états

| Jeton | Clair | Sombre | Contraste vérifié |
|---|---|---|---|
| `--accent` | #0F766E | #2DD4BF | Clair : 5,47 avec du blanc. Sombre : 9,18 avec `--on-accent` #04201C |
| `--accent-soft` + `--accent-text` | #E6F4F2 / #0F766E | #12332F / #2DD4BF | 4,84 / 7,32 ✔ |
| `--success` sur `-soft` | #15803D / #E9F7EE | #4ADE80 / #14301F | 4,54 / 8,19 ✔ (clair : marge faible, ne pas éclaircir) |
| `--warning` sur `-soft` | #B45309 / #FDF3E4 | #FBBF24 / #33280F | 4,57 / 8,67 ✔ |
| `--danger` sur `-soft` | #B91C1C / #FCEBEB | #F87171 / #3A1A1A | 5,61 / 5,65 ✔ |
| `--info` sur `-soft` | #1D4ED8 / #EBF1FD | #60A5FA / #172A45 | 5,91 / 5,68 ✔ |
| `--focus` | #0F766E | #2DD4BF | Anneau de 2 px, décalé de 2 px |

**Signification fixe :**
- **Accent** : action principale, sélection, progression vers un objectif.
- **Succès** : envoi accepté par le serveur, fait vérifié, sauvegarde réussie.
- **Attention** : suspension, limite proche, donnée à confirmer.
- **Danger** : retard, erreur, action destructrice.
- **Info** : proposition (IA ou modèle) en attente de validation.

### 1.3 Fiabilité de l'information

| Niveau | Rendu | Exemple |
|---|---|---|
| Fait vérifié | Étiquette verte « Fait vérifié » + source et date | « Constaté le 27/12/2026 · page d'accueil du domaine » |
| Indice | Étiquette ambre « Indice » | « Fiche Google sans site » |
| Inconnu | Texte tertiaire souligné en pointillés + « inconnu » | « Montant inconnu » |
| Estimation | Pastille neutre « estimation » accolée au chiffre | « Projection 5 000 € · estimation » |
| Déclaratif | Texte secondaire « Déclaratif » / « Selon vous, RDV du 31/12 » | Constats issus de la découverte |

## 2. Typographie

Famille Inter (400 / 500 / 600 / 700), repli `-apple-system, 'Segoe UI', system-ui`. Interlignage 1,5. Chiffres tabulaires pour les montants, scores et colonnes numériques.

| Jeton | Taille | Graisse | Usage |
|---|---|---|---|
| `--fs-kpi` | 26 px | 600 | Chiffres clés |
| `--fs-h1` | 21 px | 600 | Titre de page |
| `--fs-h2` | 17 px | 600 | Titre de section |
| `--fs-h3` | 15 px | 600 | Titre de bloc, nom dans un panneau |
| `--fs-body` | 14 px | 400 / 500 | Texte courant, cellules, boutons |
| `--fs-sm` | 13 px | 400 | Texte secondaire, filtres |
| `--fs-cap` | 12 px | 500 | Libellés de colonne, groupes de navigation, métadonnées. **Minimum absolu.** |

Diapositives : échelle propre en unités de conteneur (titre ≈ 4,6 cqw), lisible lors d'un partage en 1280 px.

## 3. Espacement, dimensions, rayons

- **Espacement (base 4)** : `--s1` 4 · `--s2` 8 · `--s3` 12 · `--s4` 16 · `--s5` 20 · `--s6` 24 · `--s8` 32 · `--s10` 40 px.
- **Gouttière de page** : 40 px (≥ 1440 px), 24 px (< 1280 px).
- **Dimensions** : barre latérale 216 px (60 px réduite) · barre supérieure 48 px · ligne de tableau 40 px (34 px compacte) · bouton 32 px (28 sm, 36 lg) · champ 32 px.
- **Rayons** : `--r-xs` 4 (pastilles, touches) · `--r-sm` 6 (boutons, champs, éléments de navigation) · `--r-md` 8 (cartes, menus) · `--r-lg` 12 (panneau principal, modales).

## 4. Bordures et ombres

- **Bordures** : 1 px. Séparateurs avec `--border`. Les éléments interactifs utilisent un `box-shadow: inset 0 0 0 1px` pour ne pas décaler la mise en page.
- **Ombres** (au repos, aucune) :
  - `--shadow-pop` : menus, palette, infobulles riches ;
  - `--shadow-modal` : modales ;
  - `--shadow-drag` : carte Kanban en cours de déplacement.
- Le thème sombre renforce l'opacité des ombres et s'appuie davantage sur la différence de surface (`--raised` plus clair que `--surface`).

## 5. Icônes

Lucide (déjà présent en production). Trait 1,75. Tailles 14 / 16 / 20 px. Couleur héritée (`currentColor`). Correspondance de navigation :

| Module | Icône |
|---|---|
| Accueil | house |
| Objectifs | target |
| Prospection | radar |
| Messagerie | inbox |
| Opportunités | kanban |
| Clients | building-2 |
| Projets | folder-kanban |
| Facturation | receipt-text |
| Finances | landmark |
| Paramètres | settings |

## 6. Composants

| Composant | Variantes | Règles clés |
|---|---|---|
| **Bouton** | primaire, secondaire, fantôme, danger ; sm / md / lg ; groupe ; bouton divisé (Présenter ▾) | Un seul bouton primaire par zone. Libellé = verbe + objet (« Valider la piste »). Raccourci affiché en `kbd` dans le bouton quand il existe. Désactivé : opacité 0,5 et infobulle expliquant pourquoi. |
| **Champ** | texte, nombre aligné à droite, zone de texte, avec suffixe (%, €) | Bordure `--border-input`. Libellé au-dessus, aide en dessous en `--text-3`. Erreur : bordure danger et message sous le champ. Avertissement (ex. remise > 10 %) : bordure attention. |
| **Sélecteur** | liste native, segmenté (`.seg`), case à cocher, interrupteur | Segmenté pour 2 à 4 choix exclusifs visibles (acompte 0/30/50 %). Interrupteur pour un réglage immédiat, case à cocher pour un choix appliqué à la validation. |
| **Tableau** | standard, compact, sélectionnable | En-tête collant en 12 px. Montants alignés à droite. Ligne sélectionnée : fond `--selected` + barre accent de 2 px à gauche. Survol `--hover`. Deuxième ligne de cellule en `--text-3`. |
| **Filtres** | puce « Champ : valeur », « + Filtre », recherche locale | Les filtres actifs sont visibles en permanence. Le compte et le tri sont rappelés à droite (« 21 pistes · tri : score décroissant »). |
| **Onglets** | soulignés, avec compteur ou statut | Soulignement accent de 2 px. Compteur en `--text-3`. 2 à 5 onglets maximum. |
| **Panneau latéral** (`.sheet`) | 480 à 560 px, fixe à droite | En-tête : contexte + position (« 1 sur 21 ») + précédent/suivant/fermer. Pied collant avec l'action principale. Ne masque pas la liste. |
| **Modale** | confirmation, formulaire court | Réservée aux décisions irréversibles ou aux confirmations exigées (remise > 10 %, exclusion, envoi groupé). Largeur 480 px. Esc ferme, ⌘↵ valide. |
| **Notification** | toast (5 s, en bas à droite), bannière de page, pastille de navigation | Toast pour un résultat (« Brouillon enregistré »), avec Annuler si possible. Bannière pour un état durable (envois suspendus). Jamais de toast pour une erreur bloquante. |
| **Bandeau d'alerte** (`.banner`) | info, attention, danger | Icône + phrase complète + une action. |
| **KPI** (`.kpis`) | bandeau 3 à 5 chiffres | Libellé + période, valeur, contexte (« sur 212 contacts (2,4 %) »). Séparateurs verticaux, pas de cartes. |
| **Graphiques** | barre de progression, entonnoir, barres, courbe | `--chart-1` (réel), `--chart-2` (comparaison), `--chart-3` (prévision). Prévision en pointillés. Valeurs écrites sur ou à côté des marques ; pas de légende séparée si on peut étiqueter directement. |
| **Carte Kanban** | standard, montant inconnu, montant nul, en retard | Titre, entreprise, montant + date, puis prochaine action. Montant inconnu en pointillés ; 0 € affiché tel quel (jamais masqué automatiquement). Action en retard en danger. |
| **Étapes** (`.stages`) | pipeline d'opportunité | Étapes passées en accent atténué, étape courante pleine, futures neutres. Clic pour changer d'étape (avec confirmation si elle recule). |
| **Barre Sales Studio** (`.ss-bar`) | 6 étapes libres + état d'enregistrement | Toutes les étapes sont cliquables. Coche = terminée, numéro ambre = commencée, numéro neutre = non commencée. « Enregistré localement · hh:mm » toujours visible. |
| **Diapositive** | couverture, diagnostic, problématiques, offre… | 16:9, filigrane « Maquette » (prototype seulement), pied « Signal Digital · signal-digital.fr · n / N ». |
| **Palette de commandes** | navigation, création, recherche | ⌘K / Ctrl+K. Résultats groupés (Aller à, Créer, Entreprises). Navigation au clavier. |

## 7. États

| État | Rendu |
|---|---|
| **Chargement** | Squelettes à la forme du contenu (lignes grises animées en opacité, 1,2 s). Pas d'indicateur tournant plein écran. Au-delà de 2 s, phrase d'état (« Analyse de 12 sites… »). |
| **Vide** | Une phrase qui explique pourquoi c'est vide et une action (« Aucune réponse à traiter. Les nouvelles réponses arriveront ici. »). Pas d'illustration. |
| **Erreur** | Bandeau danger : ce qui a échoué, ce qui n'a pas été fait, l'action possible (« Réessayer », « Voir le détail »). Les données saisies sont conservées. |
| **Hors ligne** | Pastille « Hors ligne » dans la barre supérieure ; les fonctions réseau sont désactivées avec explication. Le présentateur fonctionne intégralement hors ligne. |
| **Suspendu** | Bannière ambre persistante dans Prospection et pastille dans la barre supérieure (« Envois suspendus »). |

## 8. Densité et adaptation à la fenêtre

| Largeur | Comportement |
|---|---|
| ≥ 1680 px | Gouttières de 40 px, panneau latéral de 560 px, Kanban 6 colonnes visibles |
| 1440 px (MacBook Air 13") | Référence. Panneau de 520 px, 5 colonnes Kanban + zones Gagnée/Perdue |
| 1280 à 1439 px | Panneau de 480 px, colonnes secondaires de tableau masquables |
| 1024 à 1279 px | Barre latérale en icônes (60 px, infobulles), panneau latéral superposé à la liste, configurateur en 2 colonnes (total sous les lignes) |
| < 1024 px | Non pris en charge (largeur minimale de la fenêtre Tauri) |

Mode compact (Paramètres › Apparence) : lignes de 34 px et marges réduites de 25 %. La taille du texte reste inchangée.

## 9. Mouvement

- `--t-fast` 120 ms : survol, pression, changement d'onglet.
- `--t-med` 180 ms : ouverture de panneau, de menu ou de modale.
- Courbe `cubic-bezier(.2,.7,.2,1)`.
- Aucune animation de plus de 250 ms. Avec `prefers-reduced-motion`, toutes les transitions passent à 0 ms.

## Ajouts v1.1

| Élément | Spécification |
|---|---|
| Poignée de redimensionnement `.rz` | 6 px de zone active, trait de 1 px visible au survol ou au focus ; variable CSS sur la racine (`--mq-w` 200, `--ml-w` 340, `--sheet-w` 520, `--thumbs-w` 176, `--insp-w` 320 px) ; bornes min/max ; clavier ← → ±16 px ; double-clic = largeur par défaut ; largeur mémorisée localement |
| Repli | Barre latérale (⌘\), panneau piste, vignettes de l'éditeur ; bouton à icône avec libellé accessible |
| Courbe de tendance | SVG 120 × 28, trait 1,5 px `--text-3`, point final accent ; 6 points maximum ; libellé accessible avec les valeurs ; **jamais** sans données réelles |
| Comparaison | Flèche + valeur (`--success` / `--danger`), puis la référence en clair (« vs 28/11 (4 190 €) ») ; « Pas de comparaison » quand la période précédente n'existe pas |
| Totaux de colonne | Montant connu en chiffres tabulaires, « pondéré … » en dessous ; « n inconnus » souligné en pointillé, jamais additionné |
| Indicateur d'inactivité | Pastille attention « Sans activité · n j » (seuil 14 j) |
| Étapes d'envoi `.flow` | 3 cases : Approuver → En file d'envoi → Envoyé (accepté par le serveur) ; case courante en accent |
| Menu contextuel `.pop` | 240 à 320 px, ombre niveau 2, fermeture Échap et clic extérieur, focus piégé |
| Proposition détectée `.rdv-prop` | Bandeau teinté accent dans le compositeur : texte de la proposition + « Modifier / Ignorer / Créer le rendez-vous » |
| Vue client | Cadre neutre sans couleur d'interface, uniquement les informations commerciales ; bandeau d'information au-dessus |
| Pastille « non vérifiée » | Variante attention, utilisée pour toute garantie non prouvée (protection contre la capture) |

Contrastes (WCAG AA) vérifiés sur les fonds teintés : clair 4,54 à 5,91 ; sombre 5,65 à 8,67 ; bordures de champs 3,18 (clair) et 3,22 (sombre).

## Ajouts v1.2 (phase 3.2)

Aucun nouveau jeton : couleurs, typographie, espacements, rayons et ombres sont ceux de la v1.1, en clair et en sombre.

### Provenance des chiffres
Complète le § 1.3 pour les modules de gestion. Le rendu « Estimation » remplace la pastille neutre de la v1.1, pour être reconnaissable partout.

| Étiquette | Rendu | Sens |
|---|---|---|
| `Réel` | pastille `--surface-2`, texte `--text-2`, filet `--border` | calculé depuis des documents et paiements enregistrés |
| `Saisi` | pastille `--info-soft`, texte `--info` | valeur entrée à la main |
| `Estimation` | fond transparent, contour pointillé et texte `--warning` | calcul, jamais un résultat garanti |

### Données chiffrées
- Montants : chiffres tabulaires, espace insécable avant « € », jamais coupés (`nw`).
- Retard : `--danger` ; à surveiller : `--warning` ; atteint : `--success`, uniquement sur la barre de progression.
- Graphique de trésorerie : trait plein `--chart-1` (soldes saisis), pointillé 5/5 (projection), points creux pour les valeurs projetées ; grille `--chart-grid`.
- Barres horizontales d'historique : remplissage `--chart-1`, repère d'objectif en trait vertical `--text-2`.

### Document de facture
Aperçu toujours sur fond blanc, quel que soit le thème (rendu du PDF), avec filet `--border` et ombre légère ; mention de verrouillage sous le document.

### Adaptation à la fenêtre
Sous 1280 px : grille d'objectifs sur 2 colonnes, faits à 5 colonnes repliés sur 3, colonne « humain » du parcours masquée, navigation des paramètres réduite à 210 px. Vérifié à 1280 × 800, 1440 × 900 et 1920 × 1080 sans débordement horizontal.

## Ajouts v1.3 (corrections finales)

- Thème sombre : `--text-2` passe de #B4BBC4 à #C3C9D1 et `--text-3` de #8B939D à #A3ABB5. Contraste minimal mesuré : 5,88:1 sur `--selected` (#12332F), contre 4,39:1 auparavant, sous le seuil AA.
- Nouveaux éléments : `details.adv` (zone avancée repliée), `.pager` (pagination), `.ef.over` (étape d'effort au-delà du plafond), écran neutre de fin de présentation.

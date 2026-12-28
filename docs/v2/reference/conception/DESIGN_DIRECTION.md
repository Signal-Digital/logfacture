# Signal Desk 2.0 — Direction artistique

Version 1.1 · phase 3 (raffinement) · 28/12/2026 · remplace la 1.0 du 27/12/2026
Statut : **proposition à valider**. Aucun code de production modifié.

## 1. Intention

Signal Desk est l'outil de travail quotidien d'une seule personne qui prospecte, vend, produit et facture. L'interface doit donner trois sensations, dans cet ordre :

1. **Je sais quoi faire maintenant.** Chaque écran met en avant une action principale. Le reste est accessible mais en retrait.
2. **Je peux faire confiance à ce que je lis.** Un fait vérifié, un indice et une inconnue ne se ressemblent jamais. Une estimation est toujours étiquetée. Rien ne part sans un clic.
3. **C'est rapide et calme.** Peu de couleur, peu de bruit, des raccourcis clavier partout, aucune animation décorative.

Références d'inspiration (non copiées) : la sobriété des listes de Linear, la densité maîtrisée d'Attio, la rigueur typographique et chiffrée de Stripe, la palette de commandes de Raycast, le contraste net de Vercel. L'identité propre repose sur trois choix : l'**accent turquoise** réservé à l'action et à la sélection, le **panneau principal en retrait** (la zone de travail est une feuille posée sur le fond), et le **marquage systématique de la fiabilité** des informations.

## 2. Principes visuels

| Principe | Traduction concrète |
|---|---|
| Une couleur = un sens | Turquoise : action, sélection, progression. Vert : succès confirmé. Ambre : attention, suspension. Rouge : erreur, retard, destruction. Bleu : information, proposition à valider. Jamais de couleur purement décorative. |
| Surfaces neutres | Fond gris très clair (clair) ou presque noir (sombre). Le contenu est sur une surface unique ; les cartes ne servent qu'aux objets déplaçables (Kanban) ou aux alertes. |
| Bordures discrètes | Séparateurs à 1 px, contraste ~1,25:1, uniquement entre groupes. Pas de bordure autour de chaque élément. Les champs de saisie ont une bordure plus marquée (≥ 3:1). |
| Ombres justifiées | Trois niveaux seulement : menu ou popover, modale, carte en cours de déplacement. Aucune ombre au repos. |
| Hiérarchie par la typographie | Taille et graisse portent la hiérarchie, pas la couleur ou les encadrés. Les chiffres clés en 26 px semi-gras à chasse fixe. |
| Densité maîtrisée | Lignes de tableau de 40 px (34 px en mode compact). Texte courant 14 px, jamais moins de 12 px. |
| Mouvement fonctionnel | 120 ms pour les survols, 180 ms pour les panneaux. Aucune animation sans information. `prefers-reduced-motion` respecté. |
| Deux thèmes de même qualité | Chaque jeton a sa valeur claire et sombre, toutes deux vérifiées au contraste. Le sombre n'est pas une inversion. |

## 3. Palette

Les valeurs de départ fournies ont été conservées. Elles ont été complétées et ajustées pour le niveau WCAG AA. Le détail figure dans DESIGN_SYSTEM.md §1.

| Rôle | Clair | Sombre | Ajustement |
|---|---|---|---|
| Fond | #F7F8FA | #101214 | inchangé |
| Surface | #FFFFFF | #191C20 | inchangé |
| Bordure | #E4E7EB | #2B3036 | inchangé (séparateurs non essentiels) |
| Bordure de champ | #8A919B | #646C77 | **ajoutée** pour atteindre 3:1 (WCAG 1.4.11) |
| Accent | #0F766E | #2DD4BF | inchangé ; texte sur accent sombre #04201C (9,18:1) |
| Texte | #17191C | #F4F5F7 | inchangé |
| Texte secondaire | #4A515B | #B4BBC4 | ajouté (8,02 / 8,83) |
| Texte tertiaire | #646B75 | #8B939D | ajouté (5,38 / 5,50) — minimum autorisé pour du texte |

Le turquoise clair #2DD4BF n'est jamais utilisé pour du texte sur fond clair (ratio insuffisant). Il est réservé au thème sombre.

## 4. Typographie

- **Inter** (déjà embarquée dans l'application via `@fontsource/inter`, aucune dépendance nouvelle), graisses 400, 500, 600 et 700.
- Chiffres tabulaires (`font-variant-numeric: tabular-nums`) pour les montants, les scores et les tableaux.
- Échelle courte : 12 / 13 / 14 / 15 / 17 / 21 / 26 px. Pas de titre plus grand que 21 px dans l'application ; le format diapositive a sa propre échelle.

## 5. Iconographie

Les icônes viennent de **Lucide**, déjà présente en production (`lucide-react`). Trait de 1,75 px, taille 16 px dans le texte et 18 px dans la navigation. Une icône accompagne un libellé ; elle ne le remplace que dans la barre latérale réduite (avec infobulle) et dans les boutons d'outil étiquetés `aria-label`.

## 6. Ce que la direction évite (et comment)

| À éviter | Règle retenue |
|---|---|
| Dégradés décoratifs | Aucun dans l'application. Seule la couverture de présentation peut en utiliser un très léger, et c'est un contenu client. |
| Glassmorphism | Aucun flou d'arrière-plan, sauf le voile de la palette de commandes (opacité, sans flou). |
| Cartes surdimensionnées | KPI en bandeau unique avec séparateurs, pas en quatre cartes. |
| Bordures partout | Les listes sont séparées par des filets, pas encadrées. |
| Trop de badges | Un seul badge par ligne au maximum (statut ou catégorie), le reste en texte secondaire. |
| Texte trop petit | 12 px minimum, réservé aux libellés de colonne et aux métadonnées. |
| Espace vide inutile | Gouttières de 24 à 40 px, panneau latéral de 216 px, pas de colonne centrale étroite sur grand écran. |
| Animations gadget | Ni confettis ni rebonds. Remarque issue de l'audit : la célébration actuelle bloque les clics et sera remplacée par une notification. |
| Modèle SaaS générique | Pas d'illustrations ni de héros, pas de « Welcome back! ». L'Accueil s'ouvre sur les actions du jour. |

## 7. Cibles d'affichage

- **MacBook Air 13"** : 1440 × 900 points (référence de conception) et 1280 × 800.
- **Windows** : 1920 × 1080 à 100 %, 1536 × 864 (125 %) et 1366 × 768.
- En dessous de 1280 px de large, la barre latérale passe en icônes (60 px) et les panneaux latéraux se superposent. Largeur minimale de la fenêtre : 1024 px.
- Raccourcis affichés en ⌘ sur macOS et en Ctrl sur Windows (détection de la plateforme).

## 8. Marquage des maquettes

Toutes les maquettes portent « Maquette · données fictives » dans la barre supérieure et sur chaque diapositive. Les entreprises, personnes, montants et SIREN sont inventés (SIREN au format 900 000 xxx, numéros 03 80 00 00 xx). Aucune donnée de la base réelle n'a été lue pour les produire.

## Raffinement v1.1

La direction validée (8,6/10) est conservée : palette, typographie, navigation et organisation ne changent pas. Le raffinement porte sur :
- **hiérarchie** : un seul point d'entrée par écran (bouton principal nommé par l'action, « Commencer : répondre à Delorme ») ; priorités en cartes, actions secondaires en lignes simples ;
- **moins de bordures** : indicateurs séparés par des filets, sans cadre extérieur ; listes sans encadré ;
- **densité** : marges internes réduites dans les panneaux, lignes de tableau à 44 px ;
- **micro-interactions discrètes** (≤ 160 ms, désactivées si « réduire les animations ») : pression des boutons, survol des cartes, ouverture des panneaux et menus, toasts annulables ;
- **panneaux redimensionnables et repliables** là où la largeur dépend du travail (Messagerie, panneau piste, Éditeur).
Aucun élément décoratif ajouté : chaque ajout répond à un besoin listé dans `REFINEMENT_REPORT.md`.

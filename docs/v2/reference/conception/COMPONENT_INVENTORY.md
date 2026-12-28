# Signal Desk 2.0 — Inventaire des composants

Version 1.2 · phase 3.2 · 28/12/2026 · remplace la 1.1 (modules restants)

Colonnes :
- **Classe proto** : la classe CSS du prototype `phase3/src/styles.css`.
- **Existant** : le composant équivalent dans la version actuelle (0.13.1), s'il en existe un.
- **Écrans** : les numéros de MOCKUP_INDEX.md.
- **Priorité** : P0 = lot 1 (fondations), P1 = lots modules, P2 = ultérieur.

## 1. Fondations

| Composant | Classe proto | Existant | Écrans | Priorité |
|---|---|---|---|---|
| Jetons clair / sombre | `:root`, `[data-theme]` | variables partielles dans `styles.css` | tous | P0 |
| Typographie Inter | `--font`, `--fs-*` | Inter déjà chargée | tous | P0 |
| Icône | `.i`, sprite Lucide | `lucide-react` | tous | P0 |
| Anneau de focus | `:focus-visible` | partiel | tous | P0 |

## 2. Coquille et navigation

| Composant | Classe proto | Existant | Écrans | Priorité |
|---|---|---|---|---|
| Grille d'application | `.app` | `Layout.tsx` | tous | P0 |
| Barre latérale (3 groupes + Paramètres) | `.side`, `.nav-g`, `.nav-i` | barre latérale actuelle (à réorganiser) | 1 | P0 |
| Barre latérale réduite | media ≤ 1280 px | — | 1 | P0 |
| Barre supérieure | `.top` | — | 1 | P0 |
| Champ de recherche / déclencheur palette | `.search` | recherche générale (D-13 : comportement à vérifier) | 1 | P0 |
| Pastille d'état de l'agent | `.agent-chip`, `.dot` | indicateurs dispersés | 1 | P0 |
| Marqueur maquette | `.mock-tag` | — (prototype seulement) | tous | — |
| Palette de commandes | `.overlay`, `.palette`, `.pal-i` | — | 1 | P0 |
| Fil d'Ariane | `.crumbs` | — | 10–16 | P1 |

## 3. Actions et saisie

| Composant | Classe proto | Existant | Écrans | Priorité |
|---|---|---|---|---|
| Bouton (4 variantes, 3 tailles) | `.btn`, `.btn-primary/-secondary/-ghost/-danger` | `.btn` existant | tous | P0 |
| Groupe / bouton divisé | `.btn-group` | — | 13 | P1 |
| Touche clavier | `kbd` | — | tous | P0 |
| Champ texte / nombre / suffixe | `.field`, `.inp` | champs existants | 7, 8, 13, 16 | P0 |
| Contrôle segmenté | `.seg` | — | 11, 16 | P0 |
| Case à cocher | `.chk` | native | 6, 8, 11 | P0 |
| Interrupteur | `.switch` | — | 11, 21 | P0 |
| Liste déroulante | `select.inp` | native | 16 | P0 |
| Puce de filtre | `.filters`, `.fchip` | filtres actuels | 4, 6, 9 | P0 |

## 4. Affichage de données

| Composant | Classe proto | Existant | Écrans | Priorité |
|---|---|---|---|---|
| Tableau | `.tbl` | tableaux existants | 4, 5, 6, 19 | P0 |
| Bandeau KPI | `.kpis`, `.kpi` | cartes du tableau de bord | 2, 3, 5, 20 | P0 |
| Barre de progression | `.bar` | — | 2, 3, 7 | P0 |
| Pastille de statut | `.pill` | badges existants | tous | P0 |
| Étiquette de fiabilité | `.tag-ev` (fact / hint / unk), `.unknown` | — | 7, 10, 13 | P0 |
| Ligne d'action prioritaire | `.act-r` | « prochaines actions » partielles | 2 | P1 |
| Agenda du jour | `.ev` | — | 2 | P1 |
| Liste clé / valeur | `.kv`, `.facts` | fiches client | 10, 17 | P1 |
| Chronologie | `.tl` | historique d'activités | 10, 17 | P1 |
| Critères de score | `.crit` | détail du score | 7 | P1 |
| Liste de preuves | `.ev-list` | — | 7 | P1 |
| Carte de doublon | `.dup` | détection SIREN existante | 7 | P1 |
| Entonnoir de campagne | `.funnel` | rapport de campagne | 5 | P1 |
| Graphiques (barres, courbe) | `--chart-*` | — | 3, 20 | P2 |

## 5. Conteneurs

| Composant | Classe proto | Existant | Écrans | Priorité |
|---|---|---|---|---|
| Onglets | `.tabs` | onglets existants | 4–10 | P0 |
| Bannière | `.banner` (info / warn / danger) | bandeaux existants | 4, 6, 16 | P0 |
| Panneau latéral | `.split`, `.sheet` | — | 7 | P0 |
| Modale | `.modal` (spécifiée, non maquettée) | modales actuelles | 16 (remise), 7 (exclusion) | P0 |
| Notification | `.toast` | — | tous | P0 |
| Grilles de page | `.grid-2`, `.grid-main` | — | 2, 10 | P0 |

## 6. Messagerie

| Composant | Classe proto | Existant | Écrans | Priorité |
|---|---|---|---|---|
| Disposition 3 colonnes | `.mail` | — | 8 | P1 |
| Élément de fil | `.th` | liste des réponses | 8 | P1 |
| Message entrant / sortant | `.msg`, `.msg.in` | — | 8 | P1 |
| Zone de réponse | `.composer` | brouillons de l'agent | 8 | P1 |

## 7. Opportunités

| Composant | Classe proto | Existant | Écrans | Priorité |
|---|---|---|---|---|
| Tableau Kanban | `.board`, `.col` | pipeline actuel | 9 | P1 |
| Carte d'opportunité | `.card` | cartes du pipeline | 9 | P1 |
| Zones Gagnée / Perdue | `.drop-z` | — | 9 | P1 |
| Barre d'étapes | `.stages`, `.stg` | — | 10–16 | P1 |

## 8. Sales Studio

| Composant | Classe proto | Existant | Écrans | Priorité |
|---|---|---|---|---|
| Barre d'étapes libres | `.ss-bar`, `.ss-step`, `.ss-save` | — | 11–16 | P1 |
| Brief | `.brief` | — | 11 | P1 |
| Question de découverte | `.q`, `.chip` | — | 12 | P1 |
| Éditeur à blocs | `.editor` (vignettes / scène / inspecteur) | — | 13 | P1 |
| Notes privées | `.notes-box` | — | 13, 14 | P1 |
| Suggestion à valider | `.sugg` | — | 13 | P1 |
| Diapositive | `.slide`, `.cover`, `.wm` | — | 13–15 | P1 |
| Fenêtre simulée | `.win` | — (prototype seulement) | 14, 15 | — |
| Présentateur | `.presenter` | — | 14 | P1 |
| Fenêtre publique | `.public-wrap` | — | 15 | P1 |
| Configurateur | `.cfg`, `.cat-i`, `.line`, `.sum` | moteur de devis existant (calcul réutilisé) | 16 | P1 |

## 9. Composants spécifiés non encore maquettés

Ces composants seront maquettés dans la seconde série, après validation :
- squelette de chargement ;
- état vide ;
- modale de confirmation ;
- menu contextuel ;
- infobulle ;
- sélecteur de date ;
- vue Liste des opportunités ;
- graphiques d'Objectifs et de Finances ;
- formulaires de Paramètres ;
- mode sécurisé mono-écran (S-56b).

## Ajouts v1.1

| Composant | Utilisé dans | Rôle |
|---|---|---|
| ResizeHandle | Messagerie, panneau piste, Éditeur | Largeur réglable à la souris et au clavier |
| CollapseToggle | Barre latérale, panneau piste, vignettes | Replier / déplier |
| Sparkline | Accueil (CA signé, CA encaissé) | Tendance 6 mois, données réelles uniquement |
| DeltaBadge | Accueil | Comparaison avec la période précédente, ou « Pas de comparaison » |
| PriorityCard / NextRow | Accueil | 3 priorités + 4 actions secondaires (7 au plus) |
| ScoreRuleNote | Prospection | Rappel des seuils de catégorie |
| BulkBar | Prospection | Sélection, nombre validable, blocages et doublons expliqués |
| DuplicateResolver | Panneau piste | Rattacher / Comparer / Pas la même entreprise ; bloque la validation |
| SendFlow | Premier message | Approuver → En file d'envoi → Envoyé |
| SnoozePopover | Messagerie, premier message | Préréglages + date choisie |
| TemplateMenu / SignatureMenu | Messagerie | Modèles d'emails et signatures |
| DetectedProposal | Messagerie | RDV détecté à confirmer |
| SendRuleNote | Messagerie, Prospection | Règle d'envoi applicable, tirée de `sendGuard` |
| ColumnTotals | Pipeline | Total connu, pondéré, inconnus |
| MoveToMenu | Pipeline | Alternative clavier au glisser-déposer |
| SlideThumb | Éditeur | Vraie miniature de diapositive |
| ResourceLibrary / AccentSwatches | Éditeur | Ressources locales, couleurs du système |
| PreviewOverlay | Éditeur | Aperçu agrandi (P) |
| SyncPill / SyncLostAlert | Présentateur | État de la fenêtre publique et actions de reprise |
| WaitingScreen | Fenêtre publique | Écran neutre en attente |
| OfferSummary | Offre | Ponctuel, remises, acompte, solde, mensualités, engagement initial |
| ClientFrame | Offre, vue client | Informations commerciales seules |

## Ajouts v1.2 (phase 3.2)

| Composant | Classe | Usage | Écrans |
|---|---|---|---|
| Étiquette de provenance | `.prov.r/.s/.e` + légende `.prov-l` | Réel, Saisi, Estimation | Objectifs, Finances, Projets, Clients |
| Carte d'objectif | `.obj-grid` `.objc` | valeur, cible, %, barre, détail, projection | Objectifs |
| Barres d'historique | `.hbars` `.hb` | 6 mois, repère d'objectif | Objectifs |
| Calculateur d'effort | `.effort` `.ef` | chaîne objectif → messages/jour | Objectifs › Plan |
| Formulaire en grille | `.form-g` (`.two`, `.one`) | saisie compacte | Objectifs, Conclusion |
| Faits à 5 colonnes | `.facts.f5` | synthèse d'entité | Client, Projet |
| Jalons | `.ms` `.ms-i` (`done`, `cur`, `late`) | frise de 8 jalons | Projet |
| Tâches et sous-tâches | `.tasks` `.sub-r` | table hiérarchique | Projet |
| Minuteur | `.timer-box` | temps optionnel | Projet |
| Calcul détaillé | `.calc` | formule visible | Projet, Finances |
| Liste de modèles | `.split-l` `.tpl` | modèles de projets | Projets › Modèles |
| Aperçu de document | `.doc` | facture fidèle au PDF | Facture |
| Brouillon de relance | `.rel-draft` | relance préparée, envoi au clic | Facture |
| Boîte de dialogue d'actions | `.dialog` | transitions avec confirmation | Devis accepté → projet |
| Graphique de trésorerie | `.chart` (SVG) | réel et projection | Finances › Trésorerie |
| Coquille des paramètres | `.set` `.set-nav` `.set-adv` | 11 catégories, Essentiel/Avancé | Paramètres |
| Matrice IA | `.ai-t` `.sm-seg` | mode par fonction | Paramètres › IA |
| Bandeau un écran | `.mono-hud` | navigation sans notes | Sales Studio |
| Proposition à confirmer | `.prop` | étape, montant | Conclusion |
| Liste de parcours | `.flow-l` | 12 étapes typées | Parcours |
| États | `.empty` `.skel` `.err-b` `.st-toast` | vide, chargement, erreur, succès | États |

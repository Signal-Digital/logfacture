# Signal Desk 2.0 — guide de développement (branche `v2/main`)

Référence fonctionnelle validée : `docs/v2/reference/` (spécifications, conception, maquettes).
La maquette validée est `docs/v2/reference/maquettes/app.js` (+ `styles.css`, `index.html` autonome) :
chaque écran est une fonction (`accueil()`, `campagnes()`, `prospect()`, `messagerie()`, `opportunites()`,
`opportunite()`, `ssPrep()`… `factures()`, `finances()`, `parametres()`). Les critères d'acceptation sont dans
`reference/specifications/ACCEPTANCE_CRITERIA.md`.

## Règles non négociables

- Ne jamais toucher la branche de production `claude/focused-pascal-7du1tm`.
- Moteurs préservés : `src/domain/prospecting/**` (agent, garde-fous `sendGuard`, `messageGuard`, `compliance`,
  `smtp`, `inbox`, `scoringV2`), facturation (`quotes.ts`, `invoices.ts`, `docCommon.ts`, `lib/money.ts`, `src/pdf/**`),
  signatures, sauvegardes, Rust. Seules des **lectures** ou des ajouts strictement additifs sont permis.
- Migrations **additives uniquement** (`src/lib/db/migrations.ts`) : aucune colonne supprimée ni renommée, aucune donnée modifiée.
- Données de test et de démonstration fictives ; emails **exclusivement en `.invalid`**. Aucun envoi réel (le canal de
  développement refuse SMTP/IMAP côté Rust).
- Aucune dépendance payante ; nouvelle dépendance npm seulement si indispensable.
- Ne pas simuler une fonctionnalité manquante : un bouton qui ne fait rien est interdit ; afficher honnêtement
  « non disponible » si une donnée manque (une donnée inconnue n'est jamais comptée comme zéro).
- Interface et textes en français, sans abréviation obscure ; macOS et Windows (`MOD_LABEL` = ⌘ ou Ctrl).

## Architecture de l'interface

- Coquille : `src/ui/shell/` (`Shell.tsx`, `modules.ts` = 10 modules et sous-vues, `routes.tsx` = routes à
  chargement différé, `ModuleFrame.tsx` = fil d'Ariane + sous-vues + mention « Ancienne interface »).
- Nouveaux écrans : `src/ui/pages/v2/<module>/…`, enveloppés par `F(<Ecran />, { legacy: false })` dans `routes.tsx`.
  Un nouvel écran remplace l'ancien à la même adresse ; l'ancien reste joignable (onglet « Ancienne interface »
  ou adresse `…/ancienne`) tant que la recette n'est pas faite.
- Logique métier nouvelle : `src/domain/v2/<module>.ts` (fonctions pures sur `Db`, testées dans `tests/v2-*.test.ts`).
- Données : `useQ(domaine, clé, fn)` (TanStack Query) pour les nouveaux écrans ; écritures via
  `run(fn, messageSucces, { invalidate: ['domaine', …] })` qui invalide **uniquement** les domaines touchés.
  `useData` reste pour les anciens écrans.
- Design system : `src/ui/ds/components.tsx` (Button, IconButton, Pill, LinkTabs, Tabs, Breadcrumb, PageHeader,
  EmptyState, Skeleton, ErrorState, QueryView, Dialog, SidePanel, Menu/MenuItem) et `src/ui/ds/ds.css`
  (classes `v-*` reprises de la maquette : `v-tbl`, `v-kpis`, `v-panel`, `v-split`, `v-sheet`, `v-board`, `v-card`,
  `v-mail`, `v-ss-bar`, `v-cfg`…). Styles propres à un module : `src/ui/pages/v2/<module>/<module>.css` importé par
  l'écran (pas de styles en ligne dans les nouveaux écrans, sauf mise en page ponctuelle).
- Accessibilité : éléments natifs (`button`, `a`), aucun `div`/`tr` cliquable sans rôle ni clavier, libellés reliés,
  au plus une action principale par page, aucune fenêtre modale non sollicitée.

## Tests à chaque étape

```
npx tsc --noEmit
npm test                                  # vitest
E2E_PORT=14xx npm run test:e2e            # Playwright (navigateur, base en mémoire, données fictives)
cd src-tauri && cargo test --release      # seulement si du Rust est modifié
```

- Parcours e2e : `e2e/<lot>.spec.ts`, avec `openWithReferenceData(page, { theme })`, `inPage(page, code, arg)`.
- Accessibilité : chaque nouvel écran ajouté à `e2e/a11y.spec.ts` (deux thèmes) doit avoir **zéro** violation
  critique ou sérieuse.
- Numéros de migration réservés : 16 Prospection, 17 Messagerie/Accueil, 18 Opportunités/Clients, 19 Sales Studio,
  20 Projets, 21 Facturation/Finances, 22 Objectifs.

## Commits

Commit à chaque étape stable, sur la branche de travail, avec les lignes d'attribution indiquées par la session.

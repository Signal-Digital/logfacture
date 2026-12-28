# Signal Desk 2.0 — Recommandations pour l'architecture technique future

Version 1.0 · 28/12/2026 · recommandations seulement : aucun code ni aucune base n'a été modifié. Elles complètent `phase2/IMPLEMENTATION_ROADMAP.md`.

## 1. Principes

1. **Moteur conservé, écrans refaits.** Les modules métier existants (`invoices.ts`, `quotes.ts`, `contracts.ts`, `projects.ts`, `micro.ts`, `receiptsLedger.ts`, `facturx.ts`, `signatures.ts`, `sendGuard.ts`, l'agent) restent la source de vérité. Les nouveaux écrans les appellent ; ils ne les réécrivent pas.
2. **Migrations additives uniquement.** On ajoute des tables et des colonnes nullables. On ne supprime ni ne renomme rien, et aucune donnée existante n'est transformée. Une sauvegarde automatique est faite avant chaque migration, et chaque migration est d'abord testée sur une copie de la base réelle.
3. **Une seule entité Entreprise.** Le statut (prospect, opportunité, client, ancien client) est **dérivé** des devis, opportunités et factures, jamais stocké en double.
4. **Calculs centralisés.** Un module `metrics` unique calcule signé, facturé, encaissé, créances, récurrent et taux de conversion. Tous les écrans le lisent : Accueil, Objectifs, Client, Facturation, Finances.
5. **Provenance typée.** Chaque valeur affichée porte une provenance `real | manual | estimate`. Le composant d'affichage ne peut pas rendre une estimation sans son étiquette.
6. **Aucune dépendance nouvelle sans décision.** Le graphique de trésorerie de la maquette est un SVG simple, sans bibliothèque.

## 2. Nouvelles tables proposées

| Table | Colonnes principales | Usage |
|---|---|---|
| `objectives` | `id`, `period_kind` (mois, trimestre, année), `period_start`, `metric`, `target`, `assumptions_json`, `created_at` | Objectifs et hypothèses du calculateur |
| `time_entries` | `id`, `project_id`, `activity_id` (nullable), `date`, `minutes`, `note`, `source` (manuel, minuteur), `started_at` (nullable, minuteur en cours) | Temps et rentabilité |
| `expenses` | `id`, `date`, `label`, `amount_cents`, `category` (nullable = à catégoriser), `project_id` (nullable), `company_id` (nullable), `recurring` (nullable), `receipt_path` (nullable) | Dépenses, rentabilité, résultat indicatif |
| `cash_snapshots` | `id`, `date`, `balance_cents`, `note` | Soldes saisis, rapprochement |

**Vue `v_interactions`** : union en lecture seule des emails, activités, RDV et documents d'une entreprise. Elle alimente l'onglet Activité de la fiche client sans rien copier.

Montants en centimes entiers, comme dans les moteurs existants ; dates ISO ; clés étrangères avec `ON DELETE RESTRICT` pour qu'aucune suppression ne se propage en cascade.

## 3. Opérations à concevoir avec soin

- **Transformer un devis accepté** :
  - une seule transaction, et idempotente : elle est rattachée au devis et ne s'exécute pas deux fois ;
  - elle crée le projet et la facture d'acompte en brouillon, via `createInvoiceFromQuote` ;
  - elle n'émet rien et n'envoie rien.
- **Solde au jalon** : le passage du jalon « Mise en ligne » à « fait » **propose** le brouillon de solde. L'émission reste manuelle.
- **Minuteur** :
  - l'heure de début est persistée, et il n'y a qu'un minuteur actif à la fois ;
  - après un redémarrage, l'application demande s'il faut garder le temps écoulé.
- **Réglages IA** :
  - deux paramètres : préparation des réponses (`auto`, `on_demand`) et premiers messages (`templates`, `ai`) ;
  - `inbox.ts` et `candidates.ts` ne font que les lire ;
  - avec les valeurs par défaut, le comportement est strictement l'actuel ;
  - les garde-fous (`sendGuard.ts`, validateur, opposition, plafonds) ne dépendent d'aucun réglage IA.

## 4. Tests à écrire avant les écrans

| Domaine | Tests |
|---|---|
| Indicateurs | tests de propriété : signé = somme des devis acceptés de la période ; facturé = factures émises − avoirs ; encaissé = paiements datés ; le même résultat sur tous les écrans |
| Calculateur d'effort | les cas du jeu de données (9 par jour, 18 par jour sans Piscines) ; arrondi au supérieur ; plafond non modifié |
| Transformation | idempotence ; brouillons uniquement ; montants identiques au devis |
| Migrations | sur une copie de la base réelle : nombre de lignes et sommes des tables existantes identiques avant et après |
| Facturation | les tests existants passent **sans modification** |
| IA | « sur demande » : aucun appel au relevé ; garde-fous actifs pour chaque combinaison de réglages |

## 5. Ordre de construction conseillé

1. Module `metrics` et ses tests ; fiche client 360° en lecture seule.
2. Facturation : écrans sur les moteurs existants, puis la transformation du devis.
3. Projets : liste, Kanban, fiche, puis la table `time_entries`.
4. Finances : `expenses`, `cash_snapshots`, puis la synthèse et la trésorerie.
5. Objectifs : la table `objectives`, puis le calculateur.
6. Paramètres : réorganisation en 11 catégories, qui reprend les 13 sections.

Chaque étape se termine par une démonstration et votre validation écrite (AC-LOT-01).

## 6. Ce qui ne change pas

Les points suivants restent tels quels :
- l'inaltérabilité des factures émises, la numérotation et le journal ;
- le stockage des secrets dans le trousseau du système ;
- les sauvegardes locales ;
- les protections de l'agent de prospection ;
- la suspension des campagnes ;
- l'application installée et la base réelle, tant que la phase 4 n'est pas validée.

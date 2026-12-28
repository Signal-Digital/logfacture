# Signal Desk 2.0 — Rapport de cohérence fonctionnelle (phase 3.2)

Version 1.0 · 28/12/2026 · maquettes et documentation uniquement, aucun code de production modifié

## 1. Périmètre et méthode

- **Livré** : maquettes des six modules restants (Objectifs, Clients, Projets, Facturation, Finances, Paramètres), quatre écrans Sales Studio (mode un écran, devis, conclusion, historique), le parcours de référence et les états communs. Tout est dans le prototype autonome `phase3/index.html`.
- **Vérifications automatiques** (Playwright, `phase3/shoot3.cjs`) : 86 captures en clair et sombre à 1280, 1440 et 1920 px. Aucune erreur JavaScript, aucune requête réseau, aucun débordement horizontal, aucune icône manquante.
- **Vérification visuelle** : chaque écran principal a été relu ; les défauts trouvés sont corrigés (voir `MOCKUP_INDEX.md` § 3.2).
- **Moteurs relus en lecture seule** dans le dépôt : `invoices.ts`, `quotes.ts`, `contracts.ts`, `projects.ts`, `micro.ts`, `receiptsLedger.ts`, `facturx.ts`, `signatures.ts`, `inbox.ts`, `candidates.ts`, `sendGuard.ts`, `Settings.tsx`. Le dépôt n'a pas été modifié.
- **Données fictives** : un seul jeu de données, daté du 28/12/2026, partagé par tous les écrans. Les calculs croisés du § 4 ont été faits à la main.

## 2. Parcours de bout en bout : nature des transitions

| # | Étape | Ce que fait Signal Desk | Nature | Ce qui reste à vous |
|---|---|---|---|---|
| 1 | Prospect | recherche, analyse, score, premier message préparé | Automatique | valider la piste, approuver le message |
| 2 | Conversation | réponse classée ; brouillon automatique ou sur demande (réglage) | Automatique | envoyer |
| 3 | Rendez-vous | créneau détecté dans la réponse, proposé | Avec confirmation | confirmer la création |
| 4 | Opportunité | créée en « RDV planifié » ou rattachée ; entreprise, contact et besoin repris | Avec confirmation | confirmer |
| 5 | Sales Studio | brief sourcé, découverte, présentation préparés sur demande | Manuelle | lancer la session |
| 6 | Devis | brouillon pré-rempli depuis l'offre, calculs du moteur existant | Avec confirmation | finaliser, envoyer |
| 7 | Signature | signature à l'écran ou acceptation manuelle, journalisée | Manuelle | envoyer pour signature |
| 8 | Client | même fiche entreprise ; statut « client » dérivé du devis accepté | Automatique | rien : aucune ressaisie, aucun doublon |
| 9 | Projet | proposé depuis un modèle : client, montant, prestations repris | Avec confirmation | confirmer la création |
| 10 | Facturation | acompte préparé à la signature, solde au jalon « Mise en ligne », abonnements préparés | Avec confirmation | émettre |
| 11 | Encaissement | livre des recettes mis à jour dès qu'un paiement est enregistré | Manuelle | saisir le paiement (pas de banque connectée) |
| 12 | Fidélisation | maintenance, avis, renouvellements recommandés | Automatique (recommandation) | toute proposition au client |

**Règle unique** : aucune transition n'émet un document, n'envoie un message ni ne modifie un tarif sans votre action. Les transitions automatiques n'affectent que des statuts dérivés et des recommandations.

**Où chaque transition est montrée dans le prototype** :
- 1–2 : Pistes et Messagerie (v1.1) ;
- 3–4 : proposition de RDV dans le compositeur (v1.1) ;
- 5–7 : Sales Studio, puis l'écran Devis ;
- 8–10 : la boîte de dialogue « Devis accepté → projet et factures » ;
- 10–11 : la facture F-2026-0014 et sa relance, et l'onglet Micro-entreprise ;
- 12 : la fiche client.

## 3. Aucune duplication de données

- **Une seule entité Entreprise.** Prospect, opportunité et client sont des états de la même fiche : une piste validée, une opportunité ouverte, puis un client dès le premier devis accepté. La liste Clients est un filtre sur la table existante, pas une table de clients.
- **Les montants ne sont jamais recopiés.**
  - Le CA signé vient des devis acceptés.
  - Le CA facturé vient des factures émises, avoirs déduits.
  - L'encaissé vient des paiements.
  - Le récurrent vient des contrats actifs.
  - Objectifs, fiche client, Facturation et Finances lisent tous ces mêmes sources.
- **Les tâches de projet** restent dans `activities` (avec `project_id`), comme aujourd'hui. Le temps saisi va dans une table dédiée, sans recopier la tâche.
- **Les modèles de projets** sont ceux de `projects.ts`. Paramètres › Documents et modèles et Projets › Modèles sont deux portes vers le même objet.
- **Les statuts de facture et de devis** sont ceux des moteurs. Le statut « En retard » reste un statut d'affichage, comme aujourd'hui.

## 4. Cohérence chiffrée du jeu de données (vérifiée)

| Contrôle | Calcul | Résultat | Écrans concernés |
|---|---|---|---|
| CA signé de décembre | 1 990 (Coste) + 1 490 (Arnaud) | 3 480 € | Accueil, Objectifs, Finances |
| CA facturé de décembre | 1 043 + 49 + 54 + 597 + 447 + 180 | 2 370 € | Objectifs, Factures, Finances |
| Encaissé de décembre | 1 043 + 49 + 54 + 597 + 447 | 2 190 € | Objectifs, Finances |
| Créances | 990 (F-0014, en retard) + 180 (F-0020, à échoir) | 1 170 € | Facturation, Finances |
| Récurrent | 49 (Morin) + 54 (Remparts) | 103 €/mois | Objectifs, Facturation, Finances |
| Pipeline pondéré de janvier | 4 200 × 80 % + 2 988 × 60 % | 5 152,80 € | Objectifs › Plan |
| Part de Piscines dans ce pipeline | 3 360 ÷ 5 152,80 | 65 % | Objectifs › Plan |
| Effort de janvier | (8 000 − 5 152,80) ÷ 1 745 → 2 clients ÷ 35 % → 6 RDV ÷ 50 % → 12 réponses ÷ 7 % → 172 messages ÷ 20 jours | 8,6, arrondi à 9 par jour | Objectifs › Plan |
| Effort sans Piscines | 6 207,20 → 4 clients → 12 RDV → 24 réponses → 343 messages ÷ 20 jours | 18 par jour (sous le plafond de 20) | Objectifs › Plan |
| Coste facturé | 990 (F-0014) + 597 (F-0018) | 1 587 € | Fiche client, Finances |
| Coste, reste à facturer sur la refonte | 1 990 − 597 | 1 393 € | Projet, Trésorerie |
| Rentabilité estimée de la refonte | (1 990 − 71) ÷ 32 h | 59,97 €/h | Projet |
| Rentabilité Coste sur l'année | (1 587 − 71) ÷ 27,5 h | 55,13 €/h | Finances |
| Dépenses de décembre | 58,12 + 23,88 + 12 + 59 + 15 + 18,40 | 186,40 € | Finances |
| Résultat indicatif | 2 190 − 186,40 | 2 003,60 € | Finances |
| Rapprochement de trésorerie | 3 106,90 + 2 190 − 186,40 = 5 110,50, contre 4 312,50 saisi | écart de 798 € non expliqué | Trésorerie |
| Acompte Arnaud | 1 490 × 30 % | 447 € ; solde 1 043 € | Transformation, Factures |
| Seuils micro | 17 510 ÷ 77 700 et 17 510 ÷ 37 500 | 22,5 % et 46,7 % | Micro-entreprise |

**Corrections faites pendant la conception** :
- la part de Piscines était fausse (42 %) ; elle vaut 65 % ;
- l'avoir était rattaché à Morin, ce qui faussait son encaissé ; il est réaffecté à un ancien client (Atelier Vernier) ;
- les numéros de devis sont réalignés pour que D-2026-0029 désigne toujours le Cabinet Roussel, comme dans le pipeline.

## 5. Paramètres : reprise des 13 sections actuelles

| Section actuelle (`Settings.tsx`) | Nouvelle catégorie |
|---|---|
| entreprise | Entreprise |
| tva | Entreprise › Avancé (régime de TVA, franchise) |
| paiement | Documents et modèles (conditions et moyens de paiement) |
| numerotation | Documents et modèles › Avancé |
| devis | Documents et modèles (devis) + Catalogue et tarifs (prestations) |
| pipeline | Automatisations (étapes, probabilités, règles de passage) |
| projets | Documents et modèles (modèles de projets) |
| automatisations | Automatisations |
| emails | Messagerie et signatures |
| sauvegardes | Données et sauvegardes |
| securite | Sécurité |
| apparence | Apparence et préférences |
| aide | Apparence et préférences › Aide et raccourcis (également via `?`) |
| — (écran Agent actuel) | Agent de prospection |
| — (nouveau) | Intelligence artificielle ; Intégrations (messagerie, Factur-X, exports) |

Aucune section n'est supprimée.

## 6. Réutilisation des moteurs existants

| Besoin | Moteur réutilisé | Changement de moteur requis |
|---|---|---|
| Devis → facture | `createInvoiceFromQuote` (acompte, solde) | aucun |
| Avoir | `createCreditNote` | aucun |
| Contrôles avant émission | `checkInvoice` | aucun |
| Abonnements | `contracts.ts` › `runRecurring` | aucun |
| Relances | niveaux `avant_echeance`, `relance_1`, `relance_finale` | aucun |
| Signature | `signatures.ts` | aucun |
| Projets et tâches | `projects.ts`, `activities` | aucun ; temps saisi dans une table nouvelle |
| Livre des recettes | `receiptsLedger.ts` | aucun |
| Micro-entreprise | `micro.ts` (valeurs de référence à vérifier) | aucun |
| Factur-X | `facturx.ts` › `invoiceToCii` | aucun ; profil à vérifier |
| Règles d'envoi | `sendGuard.ts` | aucun |
| IA | `inbox.ts`, `candidates.ts`, budget `usage.ts` | aucun pour les réglages par défaut ; un paramètre lu pour l'option « sur demande » |

## 7. Règle IA : alignement

La matrice décidée le 28/12/2026 est documentée dans `PRODUCT_SPEC.md` § 12.1, dans `UX_INTERACTION_RULES.md` § 5 ter et sur l'écran Paramètres › IA.

Le moteur actuel correspond déjà aux réglages par défaut :
- brouillon de réponse automatique quand l'IA est activée ;
- IA hors campagne pour les premiers messages.

L'écart signalé en v1.1 est donc levé sans modification. Les protections de l'agent restent toutes en place et sont affichées comme non modifiables :
- validation de chaque piste ;
- approbation de chaque premier message ;
- validateur d'affirmations et liste d'opposition ;
- plafonds de 20 nouveaux contacts et 40 envois par jour, en semaine, envois espacés ;
- suspension de la prospection ;
- arrêt des relances après une réponse, une opposition ou un rebond.

## 8. Ce qui n'est pas prouvé

- Les maquettes ne prouvent pas que les calculs de production donneront ces chiffres : ce sera aux tests des lots de le montrer (`ACCEPTANCE_CRITERIA.md`, critères AC-OBJ-20 et suivants).
- Les points réglementaires sont signalés, pas tranchés (voir `PHASE32_RISKS.md`).
- Le minuteur, le graphique et les boîtes de dialogue sont des maquettes statiques : aucune interaction n'est fonctionnelle au-delà de la navigation.

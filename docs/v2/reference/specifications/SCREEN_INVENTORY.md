# Signal Desk 2.0 — Inventaire des écrans

Version 1.3 du 28/12/2026 : écrans et parcours de la phase 3.2. Version 1.2 du 28/12/2026 : cohérence alignée sur le raffinement des maquettes. Version 1.1 : phase 2 validée, corrections intégrées. Les maquettes viendront en phase 3, après validation.

**Légende :**
- **Type :** P = page, F = fiche (page de détail), L = panneau latéral, M = fenêtre modale, W = fenêtre système distincte.
- **Remplace :** l'écran actuel correspondant (`src/ui/pages/*`, route).
- **Lot :** voir `IMPLEMENTATION_ROADMAP.md`.

---

## 1. Coquille applicative

| ID | Écran | Type | Contenu clé | Action principale | Remplace | Lot |
|---|---|---|---|---|---|---|
| S-00 | Coquille : menu (10 entrées), barre supérieure, zone de contenu | — | Navigation, ⌘K, Créer, notifications, état de l'agent, thème, aide | — | `Layout.tsx` | 1 |
| S-01 | Palette de commandes et recherche | M | Résultats typés, commandes, réglages | Ouvrir le résultat | `SearchPalette` | 1 |
| S-02 | Menu « Créer » | M (menu) | Prospect, opportunité, devis, facture, activité, dépense, projet | — | Menu Créer actuel | 1 |
| S-03 | Centre de notifications | L | Notifications classées, liens contextuels | Ouvrir | Cloche actuelle | 1 |
| S-04 | Écran de verrouillage | P | Mot de passe | Déverrouiller | `LockScreen` (conservé, restylé) | 1 |
| S-05 | Aide et raccourcis | M | Liste des raccourcis selon le système | — | Aide actuelle | 1 |

## 2. Pilotage

| ID | Écran | Type | Contenu clé | Action principale | Remplace | Lot |
|---|---|---|---|---|---|---|
| S-10 | Accueil | P | Salutation, état de l'agent, 4 indicateurs, objectif du mois, 7 actions prioritaires, RDV du jour, alertes | Ouvrir la première action | `Today.tsx`, `Dashboard.tsx`, vue d'ensemble de `AgentPage` | 3 |
| S-11 | Objectifs, Plan | P (vue) | Période, cibles, hypothèses (source affichée), entonnoir inversé, garde-fou plafond | Enregistrer le plan | Réglages `goals` | 3 |
| S-12 | Objectifs, Suivi | P (vue) | Objectif / réalisé / écart / projection | — | Bloc « Mes objectifs » de `Today` | 3 |
| S-13 | Objectifs, Historique | P (vue) | Périodes passées | — | — (nouveau) | 3 |

## 3. Acquisition et ventes

| ID | Écran | Type | Contenu clé | Action principale | Remplace | Lot |
|---|---|---|---|---|---|---|
| S-20 | Prospection, Campagnes (liste) | P (vue) | Campagnes, état, résultats clés, bandeau de suspension | Nouvelle campagne | `CampaignsTab.tsx` | 2 |
| S-21 | Assistant de campagne (5 étapes) | M (pleine hauteur) | Segment, zone, offre, critères, limites | Créer (brouillon) | Formulaire de `CampaignsTab` | 2 |
| S-22 | Fiche campagne | F | Entonnoir, A/B, délivrabilité, pistes de la campagne | Activer / Suspendre | Partie de `CampaignsTab`, `ConversionUi` | 2 |
| S-23 | Prospection, Prospects (file) | P (vue) | Liste triée par score, filtres (campagne, statut, « sans campagne ») | Valider (sur la sélection) | Onglet Prospects détectés de `AgentTabs` | 2 |
| S-24 | Panneau piste | L | Score unique et raisons, faits / indices / inconnus, blocages, site, rattachement, onglet Message | Valider / Approuver le message | `CandidateDetail` (page), carte de revue des pilotes | 2 |
| S-25 | Prospection, Performances | P (vue) | Entonnoir complet, par campagne et par variante, registre des oppositions | Exporter | Onglet Rapports de l'agent, tableau de bord commercial | 2 |
| S-30 | Messagerie (3 colonnes) | P | Files (Prioritaires, Réponses reçues, À approuver, Relances, Appels, Reportées, Traitées, Historique), recherche, modèles et signatures, colonnes redimensionnables, liste, fil | Répondre / Approuver (selon la file) | Onglet Messages de `AgentTabs`, `CallsTab`, `Activities` (relances) | 3 |
| S-31 | Fil de conversation | L (colonne) | Historique, contexte, catégorie modifiable, éditeur de réponse | Envoyer | Réponses de `AgentTabs`, brouillons | 3 |
| S-32 | Création de RDV | M | Date, durée, mode visio ou physique, lieu ou lien, opportunité | Créer | Formulaire d'activité, `ConversionUi` | 3 |
| S-33 | Fiche d'appel | L | Script, résultat, prochaine action | Enregistrer le résultat | `CallsTab` | 3 |
| S-40 | Opportunités, Pipeline | P (vue) | Kanban (7 étapes plus Perdue masquée), montant ou « inconnu », probabilité de l'étape | Nouvelle opportunité | `Pipeline.tsx` | 3 |
| S-41 | Opportunités, Liste | P (vue) | Tableau triable, filtres | Nouvelle opportunité | — | 3 |
| S-42 | Opportunités, Prévisions | P (vue) | Par mois : pondéré, brut, sans montant, sans date | — | Partie de `Reports.tsx` | 3 |
| S-43 | Fiche opportunité | F | En-tête (étape, montant, probabilité, date, prochaine action) ; onglets Vue d'ensemble, Sales Studio, Devis et documents, Historique | Action contextuelle de l'étape | Modale d'opportunité actuelle | 3 |
| S-44 | Gagnée : création du projet | M | Modèle, reprise des données, abonnement éventuel | Créer le projet | `confirmWon` | 3 |
| S-45 | Perdue : motif | M | Motif obligatoire | Confirmer | Existant | 3 |

## 4. Sales Studio (dans S-43)

| ID | Écran | Type | Contenu clé | Action principale | Réutilise | Lot |
|---|---|---|---|---|---|---|
| S-50 | Barre d'étapes Sales Studio | — | 6 étapes **cliquables dans n'importe quel ordre**, avec leur état (vide, partiel, complet) et un indicateur « enregistré » ; bouton « Reprendre » si la session est interrompue | — | — | 4 |
| S-51 | Préparation | P (étape) | Briefing, sources, audit (PDF), questions, arguments, objections, choix du deck | Choisir le deck | `meetingBriefing`, `auditReport` | 4 |
| S-52 | Découverte | P (étape) | Questionnaire (fixe et configurable), sauvegarde automatique | — | `saveQualification` | 4 |
| S-53 | Éditeur de deck | P (étape) | Liste des diapositives (glisser), éditeur du bloc, aperçu, notes privées, suggestions IA | Présenter | — (nouveau) | 5 |
| S-54 | Bibliothèque de modèles de decks | P (dans Paramètres, Documents et modèles) | Modèles par segment, duplication | Nouveau modèle | — | 5 |
| S-55 | Fenêtre publique | W | Diapositive seule, plein écran possible | — | `WebviewWindow` (comme la signature) | 5 |
| S-56 | Fenêtre présentateur | W | Diapositive courante, suivante, notes privées, minuteur, commandes | Suivante | — | 5 |
| S-56b | Mode un écran sécurisé | W | Diapositive seule en plein écran, aucune note, minuteur neutre | Suivante | — | 5 |
| S-56c | Préparer pour présenter (contrôle hors ligne) et fiche présentateur PDF | M | Liste des ressources (toutes locales ?), blocs incomplets, export des notes en PDF | Exporter la fiche | `pdf-lib` | 5 |
| S-56d | Historique des présentations | L | Versions présentées, diapositives affichées, durée, mode | Ouvrir la version | — | 5 |
| S-57 | Import et export PDF | M | Import PDF (pages → diapositives image), export du deck en PDF | Importer / Exporter | `pdfjs-dist`, `pdf-lib` | 5 |
| S-58 | Configurateur d'offre | P (étape) | Catalogue, options, quantités, remises, récurrent, acompte, total en direct | Préparer le devis | `catalog.ts`, `lib/money.ts` | 4 |
| S-59 | Devis (étape) | P (étape) | Brouillon, contrôles, aperçu PDF | Finaliser (puis Envoyer / Faire signer) | `quotes.ts`, `PdfViewer` | 4 |
| S-60 | Conclusion | P (étape) | Compte rendu, objections, décisions, relances, proposition d'étape, brouillon récapitulatif | Terminer la session | `activities.ts` | 4 |

## 5. Gestion

| ID | Écran | Type | Contenu clé | Action principale | Remplace | Lot |
|---|---|---|---|---|---|---|
| S-70 | Clients (liste et vues enregistrées) | P | Tous, Prospects validés, Clients actifs, Anciens, Partenaires ; import et export CSV ; doublons | Nouvelle entreprise | `Companies.tsx` (3 routes) | 3 |
| S-71 | Fiche relation | F | 5 onglets : Vue d'ensemble, Activité, Opportunités et projets, Documents, Facturation | Nouvelle opportunité | `CompanyDetail.tsx` (10 onglets) | 3 |
| S-72 | Fusion de doublons | M | Comparaison, choix des champs | Fusionner (confirmé) | Existant | 3 |
| S-80 | Projets, Liste / Kanban / Charge | P | Projets, statuts, échéances | Nouveau projet | `Projects.tsx` | 6 |
| S-81 | Fiche projet | F | Jalons, tâches et sous-tâches, livrables, temps, documents, notes, maintenance, rentabilité | Ajouter une tâche | `ProjectDetail` | 6 |
| S-82 | Saisie de temps | L | Durée, date, catégorie, minuteur facultatif | Enregistrer | — (nouveau) | 6 |
| S-90 | Facturation, Devis | P (vue) | Liste, filtres de statut, devis externes | Nouveau devis | `Quotes.tsx`, `ExternalQuotes.tsx` | 7 |
| S-91 | Fiche devis | F | Aperçu, versions, signatures, pièces jointes, historique | Selon le statut (Finaliser / Facturer) | Existant (restylé) | 7 |
| S-92 | Facturation, Factures | P (vue) | Liste, statuts, échéances | Nouvelle facture | `Invoices.tsx` | 7 |
| S-93 | Fiche facture | F | Aperçu, paiements, relances, historique, intégrité repliée | Enregistrer un paiement | Existant | 7 |
| S-94 | Facturation, Contrats et abonnements | P (vue) | Contrats signés ; abonnements (facturation récurrente) | Nouveau contrat | `Signatures.tsx`, `Contracts.tsx` | 7 |
| S-95 | Assistant de contrat | M (pleine hauteur) | Trame juridique **inchangée**, saisie découpée en étapes | Générer | `ContractBuilder.tsx` (28 champs sur une page) | 7 |
| S-96 | Fenêtre de signature | W | Conservée telle quelle (fonctionnellement) | Signer | `SignatureScreen.tsx` | 7 |
| S-A0 | Finances, Synthèse | P (vue) | Signé / facturé / encaissé, créances, récurrent, dépenses, rentabilité | Ajouter une dépense | `Reports.tsx`, `Payments.tsx`, partie de `Dashboard` | 7 |
| S-A1 | Finances, Trésorerie | P (vue) | Solde renseigné, projection (pointillé) | Mettre à jour le solde | — (nouveau) | 7 |
| S-A2 | Finances, Micro-entreprise | P (vue) | URSSAF, plafonds, livre des recettes, cotisations (masquées si le régime est inconnu) | J'ai déclaré | `MicroPage.tsx` | 7 |
| S-A3 | Dépense | L | Montant, TVA, catégorie, justificatif, projet | Enregistrer | — (nouveau) | 7 |

## 6. Paramètres

| ID | Écran | Contenu | Remplace | Lot |
|---|---|---|---|---|
| S-B0 | Paramètres (navigation latérale et recherche) | 11 sections (`FUNCTIONAL_ARCHITECTURE.md` § 5.10) | `Settings.tsx` (13 sections en pastilles) et réglages de `AgentPage.tsx` | 1 (structure), 2 (Prospection et IA), 7 (le reste) |
| S-B1 | Prospection et IA | Essentiel (activation, suspension, plafonds en lecture, horaires) et Avancé (le reste des 90 champs), clés dans le trousseau | Réglages de `AgentPage` | 2 |
| S-B2 | Catalogue et tarifs | Prestations, offres commerciales | `Catalog.tsx` | 4 |
| S-B3 | Documents et modèles | Modèles PDF / DOCX (`TemplateDesigner`), emails, decks, questionnaires | `Templates.tsx` | 5 et 7 |
| S-B4 | Diagnostics et maintenance | Journal réseau, réanalyse, zone de danger | Partie de `AgentPage` et de `CampaignsTab` | 2 |

## 7. Écrans supprimés comme entrées de navigation (fonctions conservées)

| Ancien écran | Devenir |
|---|---|
| Aujourd'hui, Tableau de bord | Accueil (S-10) |
| Prospects, Clients, Entreprises et contacts | Clients (S-70), vues enregistrées |
| Pipeline | Opportunités (S-40) |
| Agent de prospection (7 onglets) | Prospection (S-20 à S-25), Messagerie (S-30), Paramètres (S-B1, S-B4) |
| Activités et relances | Messagerie (relances), Accueil (actions), fiches (activité) |
| Paiements | Fiche facture et Finances |
| Contrats récurrents, Contrats et signatures | Facturation, Contrats et abonnements (S-94) |
| Documents | Onglet Documents des fiches et recherche universelle. La bibliothèque complète reste accessible depuis Paramètres, Documents et modèles (lecture) |
| Rapports | Finances (S-A0) et Prévisions (S-42) |
| Catalogue, Modèles | Paramètres (S-B2, S-B3) et sélecteurs contextuels |
| Ma micro-entreprise | Finances, Micro-entreprise (S-A2) |
| Célébrations (modale) | Notification discrète |

**Total :** 10 entrées de menu, 39 écrans (pages, vues et fiches), 11 panneaux et fenêtres modales, 3 fenêtres système (publique, présentateur, signature).

## 8. Relations entre écrans (principales)

```
S-10 Accueil ──► S-31 Fil (réponse) ──► S-32 RDV ──► S-43 Opportunité ──► S-51…S-60 Sales Studio
     │                                                       │                    └─► S-91 Devis
     ├──► S-43 (à relancer)                                  └─► S-44 Gagnée ──► S-81 Projet
     ├──► S-93 Facture (échue)  ──► relance préparée (S-31)
     ├──► S-A2 Micro (URSSAF)
     └──► S-24 Piste / S-30 À valider
S-70 Clients ──► S-71 Fiche relation ──► (S-43, S-81, S-91, S-93, Documents)
S-22 Campagne ──► S-23/S-24 Pistes ──► (validée) S-71
⌘K ──► toute fiche
```

## Écrans phase 3.2 (ajout v1.3)

Objectifs (suivi, plan et effort) · Clients (liste, fiche 360°) · Projets (Kanban, liste, fiche, modèles) · Facturation (vue générale, factures et avoirs, facture et relance, transformation d'un devis) · Finances (synthèse, trésorerie, micro-entreprise) · Paramètres (entreprise, IA et automatisation, 9 autres catégories) · Sales Studio (mode un écran, devis, conclusion, historique) · Parcours de référence · États. Index complet : `phase3/MOCKUP_INDEX.md` § 3.2.

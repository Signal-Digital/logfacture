# Signal Desk 2.0 — Rapport de raffinement des maquettes (phase 3, v1.1)

28/12/2026 · réponse à l'évaluation 8,6/10 · **en attente de validation**

Périmètre respecté : seuls le prototype HTML isolé et les documents de conception ont changé. Aucune modification de l'application, de la base, des campagnes, du moteur de prospection ou du dépôt (`git status` propre). Aucune dépendance ajoutée, aucun envoi.

## 1. Global

- Hiérarchie renforcée : un bouton principal par écran, nommé par l'action ; titres de section plus marqués ; indicateurs sans cadre extérieur.
- Moins de bordures, densité resserrée dans les panneaux et les listes.
- Micro-interactions discrètes (pression, survol, ouverture, toast annulable), coupées si « réduire les animations ».
- Panneaux redimensionnables (souris, clavier ← →, double-clic pour réinitialiser) : colonnes de la Messagerie, panneau piste, vignettes et inspecteur de l'éditeur. Repliables : barre latérale (⌘\), panneau piste, vignettes.
- Thèmes clair et sombre vérifiés sur les 7 écrans ; contrastes AA recontrôlés.
- Testé en 1280 × 800, 1440 × 900 (MacBook Air 13", ×2) et 1920 × 1080 : aucun débordement horizontal, aucune erreur, aucune requête réseau.

## 2. Accueil

- Courbes de tendance sur 6 mois pour le CA signé et le CA encaissé uniquement (données mensuelles existantes).
- Comparaisons à date égale : CA signé −16,9 % vs 28/11 (4 190 €) ; encaissé −31,8 % vs 3 210 € ; RDV qualifiés +2 vs les 30 jours précédents.
- Réponses positives : « Pas de comparaison », car c'est la première période mesurée (campagnes lancées le 14/12). Aucune tendance inventée.
- 3 priorités en cartes, 4 actions secondaires en lignes (« Ensuite · 4 sur 28 ») : 7 au total.

## 3. Messagerie

- Colonnes redimensionnables ; recherche dans les conversations (« / »).
- Reporter à une date choisie (préréglages + calendrier) ; file « Reportées ».
- Marquer traitée (E), annulable ; section « Traitées aujourd'hui ».
- Menus « Modèles » et « Signature » ; entrées « Modèles d'emails » et « Signatures » dans les outils.
- RDV détecté = proposition à confirmer ; rien n'est créé sans clic.
- Brouillon de modèle « sans IA » ; « Proposer avec l'IA » sur demande.
- Règle d'envoi écrite sous le compositeur, conforme à `sendGuard.ts`.

## 4. Prospection

- Catégories dérivées du score dans le code du prototype : Prioritaire ≥ 70, À explorer 50 à 69, Faible < 50, Bloqué quel que soit le score. Aucun score < 70 n'est « Prioritaire » (Aubry 68 → À explorer).
- « Site lent » supprimé ; vitesse = « inconnu : aucune mesure disponible ». Les raisons affichées sont des faits constatés (page d'attente, pas de HTTPS, domaine expiré…).
- Filtre « Statut : À valider » affiché et respecté (9 pistes sur 9).
- Piste bloquée : case verrouillée ; lot de 3 → « 2 validables », doublon Delorme signalé ; « Valider la piste » désactivé tant que le doublon n'est pas résolu.
- Protections de l'agent listées sans changement.
- Premier message traité dans le panneau : Approuver → En file d'envoi → Envoyé ; « Piste suivante » disponible seulement après approbation ou report.

## 5. Pipeline

- Total connu et pondéré par colonne ; « 2 inconnus » séparés ; « 0 € saisi » distinct de « Montant inconnu ».
- « Sans activité · 18 j » et « · 14 j » ; prochaine action avec échéance, retard en rouge.
- Navigation clavier (↑ ↓ ← → ↵ M) et menu « Déplacer vers… » ; le glisser-déposer reste disponible.

## 6. Offre

- Synthèse séparée : ponctuel avant remise, remise, total ponctuel, dont acompte et solde, mensualités et durée, **engagement initial total**.
- Vue client : informations commerciales seules (pas de limite de remise, de note, de catalogue), affichable dans la fenêtre publique.
- Calculs repris des règles du moteur existant (`money.ts` : arrondi demi-unité loin de zéro ; `depositAmount` sur le TTC ; mensualité = contrat récurrent existant).

## 7. Éditeur

- Vraies miniatures ; scène centrale ajustée à l'espace disponible.
- Onglets Bloc / Ressources (6 fichiers locaux) / Apparence (4 accents du système, logo).
- Aperçu agrandi (P). L'éditeur reste un éditeur de blocs structurés.

## 8. Présentateur

- Disposition conservée.
- « Protection contre la capture : non vérifiée », sans aucune promesse.
- Notes « jamais transmises à la fenêtre publique » ; mode un écran sécurisé conservé.
- États explicites : synchronisée, perte de synchronisation (Rétablir / Écran noir / mode un écran), fenêtre publique en attente.

## 9. Cohérence documentaire

Mise à jour en v1.2 de la phase 2 (PRODUCT_SPEC § 11, FUNCTIONAL_ARCHITECTURE, USER_FLOWS, ACCEPTANCE_CRITERIA, SCREEN_INVENTORY, IMPLEMENTATION_ROADMAP) et en v1.1 des 5 documents de phase 3 :
- RDV planifiés ≠ RDV qualifiés. AC-OBJ-12 corrigé : les planifiés ne sont plus soustraits des qualifiés nécessaires.
- Approbation, file d'envoi et envoi réel distingués partout ; correction de USER_FLOWS F3 (aucun envoi automatique après approbation).
- Piste suivante seulement après approbation ou report.
- IA uniquement sur demande, partout.
- Nouveaux critères : AC-MSG-11 à 16, AC-PRO-17 à 21, AC-OPP-13 à 15, AC-SS-38 à 41.

## 10. Livrables

- `phase3/index.html` (prototype v1.1, 287 Ko, autonome).
- `phase3/shots-v11/` : 53 captures (7 écrans en clair et sombre en 1440 ×2, en 1280 × 800, en 1920 × 1080, et 9 variantes en clair et sombre).
- Sauvegardes des versions précédentes : `phase3/src/app.v10.js`, `phase2-v11-backup/`, `phase3-v10-docs/`.

## 11. Calculs vérifiés (script Node)

| Donnée | Calcul | Résultat |
|---|---|---|
| CA signé vs novembre | (3 480 − 4 190) ÷ 4 190 | −16,9 % |
| Encaissé vs novembre | (2 190 − 3 210) ÷ 3 210 | −31,8 % |
| Réponses positives | 5 ÷ 70 | 7,1 % |
| Objectif CA | 3 480 ÷ 6 000 ; reste | 58 % ; 2 520 € |
| Objectif RDV qualifiés | 3 ÷ 8 | 37,5 % (affiché 38 %) |
| Entonnoir campagne | 58/64, 49/58, 44/49, 41/44, 3/41, 1/3 | 91, 84, 90, 93, 7,3, 33 % |
| Score Delorme | 24 + 20 + 4 + 13 + 10 | 71 |
| Pipeline | colonnes 0 / 4 474 / 1 589 / 2 988 / 4 200 × 20/30/50/60/80 % | 13 251 € ; pondéré 7 289,50 € |
| Opportunité Delorme | 1 490 + 6 × 249 ; × 30 % | 2 984 € ; 895,20 € |
| Offre | 99 × 15 % = 14,85 ; 1 589 − 14,85 ; × 30 % ; solde ; 49 × 12 ; total | 1 574,15 ; 472,25 ; 1 101,90 ; 588 ; 2 162,15 € |

## 12. Limites restantes

1. **Protection contre la capture** : non prouvée ; à tester au lot 5 sur la machine réelle (macOS récent).
2. **Écart IA** : le moteur actuel rédige automatiquement avec l'IA quand elle est activée (`inbox.ts` → `prepareReplyDraft`/`aiReply`, `candidates.ts` → `aiDraftTexts` hors campagne). La règle V2 « sur demande » exige une **décision** avant le lot concerné ; rien n'a été modifié.
3. **Acompte sur le TTC** : identique au HT tant que la TVA n'est pas applicable (art. 293 B) ; à revoir si le statut change.
4. **Mensualités** : représentées comme le contrat récurrent existant ; le devis ponctuel et le contrat restent deux documents.
5. **Comparaisons** : à date égale du mois précédent ; aucune comparaison tant qu'une période n'existe pas.
6. **Prototype** : données statiques, images en emplacement, fenêtres Présentateur et Publique simulées dans une page ; la mémorisation des largeurs n'est pas persistée.
7. Le relevé « 2 RDV planifiés aujourd'hui » est fictif ; les seuils (14 jours d'inactivité, 8 s de perte de synchronisation) sont des propositions à valider.

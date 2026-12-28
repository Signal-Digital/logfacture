# Signal Desk 2.0 — valeurs réglementaires utilisées (micro-entreprise, TVA)

Ces valeurs sont **des préréglages modifiables** (Finances › Micro-entreprise ›
Réglages). Elles ne modifient jamais un document finalisé : devis et factures
émis conservent les mentions et montants figés dans leur instantané.

Le classement **BNC ou BIC n'est jamais supposé** : tant que le type d'activité
n'est pas choisi, le tableau de bord le demande et n'applique aucun taux propre.

## Valeurs retenues

| Valeur | Montant | Période d'application | Source | Vérifiée en ligne depuis l'environnement de développement |
|---|---|---|---|---|
| Plafond micro, prestations de services (BIC et BNC) | **83 600 €** | 2026, 2027, 2028 | entreprendre.service-public.gouv.fr/actualites/A18813 (citée par vous lors de la recette) | **non** : site inaccessible depuis l'environnement de développement |
| Plafond micro, vente de marchandises et hébergement | 203 100 € | 2026 à 2028 (même revalorisation) | même actualité | **non** : à confirmer à la lecture de la page |
| Franchise de TVA, services : seuil / seuil majoré | 37 500 € / 41 250 € | 2025 et 2026 (seuils maintenus après l’abandon du projet de seuil unique à 25 000 €) | entreprendre.service-public.gouv.fr/vosdroits/F21746 | **non** : à confirmer |
| Franchise de TVA, vente : seuil / seuil majoré | 85 000 € / 93 500 € | idem | idem | **non** : à confirmer |
| Cotisations, vente de marchandises (BIC) | 12,3 % | 2026 | autoentrepreneur.urssaf.fr | **non** : à confirmer |
| Cotisations, prestations de services commerciales ou artisanales (BIC) | 21,2 % | 2026 | idem | **non** : à confirmer |
| Cotisations, professions libérales non réglementées (BNC, SSI) | 26,1 % | 2026 | idem | **non** : à confirmer |
| CFP | 0,1 % (vente), 0,3 % (artisans), 0,2 % (services, libéral) | 2026 | idem | **non** : à confirmer selon votre catégorie exacte |
| Versement libératoire | 1 % (vente), 1,7 % (BIC services), 2,2 % (BNC) | 2026 | impots.gouv.fr | **non** : à confirmer |

La page service-public.gouv.fr et le portail URSSAF ne sont pas joignables depuis
l'environnement où la 2.0 est développée. Les montants ci-dessus autres que
83 600 € n'ont donc **pas pu être relus sur la source** pendant cette recette :
ils sont marqués « à vérifier » et figurent dans `VERIFICATIONS_RESTANTES.md`.

## Comportement de l'application

- **Ancien plafond 77 700 €** encore enregistré dans vos réglages (base 0.13.1) :
  entre 2026 et 2028, le tableau de bord affiche et calcule avec 83 600 € et
  signale l'écart ; vos réglages ne sont pas réécrits tant que vous ne les
  enregistrez pas. Même chose pour 188 700 € → 203 100 € (vente).
- **Seuils de franchise** : alerte à 80 %, puis au dépassement du seuil, puis au
  dépassement du seuil majoré (TVA due dès ce jour).
- **Échéances de déclaration URSSAF** : dernier jour du mois suivant la période
  (mensuelle ou trimestrielle). Exemple : 4e trimestre 2026 → 31 janvier 2027.
  Rappel CFE avant le 15 décembre.
- **Mentions légales des documents** : en franchise, « TVA non applicable,
  art. 293 B du CGI » et taux à 0 % sur les nouveaux brouillons ; la
  finalisation reste bloquée si le régime de TVA est inconnu ou si une ligne
  porte un taux incompatible.

## Tests

`tests/v2-recette-tva.test.ts` : préréglages 83 600 / 83 600 / 203 100 €,
remplacement à l'affichage de l'ancien plafond sans réécriture des réglages,
alerte « BNC ou BIC » tant que l'activité n'est pas choisie.

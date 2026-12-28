# Signal Desk 2.0 — Décisions restantes (phase 3.2)

Version 1.0 · 28/12/2026. Chaque décision est accompagnée d'une recommandation. Rien ne sera appliqué sans votre accord.

## A. À trancher avant la phase 4

| # | Décision | Options | Recommandation | Impact |
|---|---|---|---|---|
| R-01 | **Type d'activité micro-entreprise** (BNC, BIC services ou BIC vente) | à renseigner dans Paramètres › Entreprise | À confirmer avec votre attestation d'immatriculation ou un professionnel. Tant qu'il n'est pas renseigné, les cotisations ne sont pas estimées. | Finances, échéances, seuils |
| R-02 | **Valeur par défaut de « Préparation des réponses »** | automatique (= moteur actuel) ou sur demande | Automatique, puisque c'est le comportement actuel et que le brouillon n'est jamais envoyé seul | Consommation IA |
| R-03 | **Valeur par défaut des premiers messages** | modèles de campagne ou IA | Modèles de campagne (comportement actuel en campagne) | Qualité et coût |
| R-04 | **Règle de déduction du pipeline dans le calculateur d'effort** | « Offre envoyée » et « Négociation » prévues dans la période, ou toutes les étapes | Seulement ces deux étapes : sinon l'effort est sous-estimé | Objectifs |
| R-05 | **Seuil de fiabilité d'un taux mesuré** | 10, 20 ou 30 observations | 10 pour le proposer, avec la taille d'échantillon affichée | Objectifs, Performances |
| R-06 | **Offre de maintenance** | 49 €/mois pour tous, ou un barème | À fixer dans Catalogue et tarifs ; le prototype utilise 49 €/mois | Récurrent, fidélisation |
| R-07 | **Estimations d'heures des modèles de projets** | garder les valeurs actuelles ou les recalibrer | Recalibrer « Création de site Internet » après 2 projets clos, avec le temps réel | Rentabilité estimée |
| R-08 | **Minuteur** | inclus dans la phase 4 ou plus tard | Saisie manuelle en phase 4, minuteur optionnel ensuite | Projets |
| R-09 | **Déclenchement du solde** | jalon « Mise en ligne » ou date fixe | Jalon « Mise en ligne », brouillon proposé, émission par vous | Facturation, trésorerie |
| R-10 | **Objectif mensuel de janvier** | 8 000 € signé ou autre | À choisir : 8 000 € dépend à 65 % d'une seule affaire (Piscines du Val) | Plan de janvier |

## B. À trancher avant la mise en production de la facturation

| # | Décision | Recommandation |
|---|---|---|
| R-11 | **Plateforme de facturation électronique** (réception, puis émission selon le calendrier) | Choisir une plateforme agréée après vérification du calendrier applicable à une micro-entreprise ; Signal Desk produit déjà le Factur-X (`facturx.ts`). Le profil est à vérifier. |
| R-12 | **Mentions obligatoires et pénalités** | À faire relire par un professionnel ; le prototype les reprend des paramètres, sans les inventer. |
| R-13 | **Durée et format de conservation** | À confirmer ; les sauvegardes existantes restent locales et chiffrées. |
| R-14 | **Envoi des relances** | Relance 1 préparée automatiquement ; envoi toujours au clic (comme aujourd'hui) |

## C. Héritées des phases précédentes, toujours ouvertes

| # | Décision | État |
|---|---|---|
| D-11 | Vérification de l'adresse email d'envoi | ouverte : signalée dans Paramètres › Entreprise |
| — | Seuil de 14 jours avant la relance d'une piste, et 8 s de délai avant de déclarer la fenêtre publique perdue | proposés, à confirmer |
| — | Protection contre la capture d'écran en présentation | à prouver au lot 5 sur la machine réelle ; affichée « non vérifiée » d'ici là |
| — | Réactivation des campagnes | **non autorisée** : la prospection reste suspendue |

## D. Hors périmètre proposé (pour éviter un logiciel trop complexe)

- Pas de diagramme de Gantt, de dépendances entre tâches ni de gestion de ressources multiples.
- Pas de connexion bancaire : les soldes et paiements sont saisis.
- Pas de calcul fiscal ni social au-delà des valeurs de référence modifiables de `micro.ts`.
- Pas de multi-utilisateur.

# Signal Desk 2.0 — Risques techniques et réglementaires (phase 3.2)

Version 1.0 · 28/12/2026. Signal Desk ne remplace pas un expert-comptable. Les points réglementaires ci-dessous sont **à vérifier** auprès des sources officielles ou d'un professionnel avant toute mise en production. Aucune règle n'est inventée ici.

## 1. Réglementaires (à vérifier)

| # | Sujet | Risque | Ce que fait la maquette | Action avant production |
|---|---|---|---|---|
| RG-01 | Réforme de la facturation électronique | ne pas savoir recevoir puis émettre via une plateforme agréée aux dates applicables | signale le point ; s'appuie sur le Factur-X existant | vérifier le calendrier et choisir une plateforme (décision R-11) |
| RG-02 | Mentions obligatoires sur devis et factures | facture non conforme | reprend les mentions des paramètres, les fige à l'émission | faire relire les modèles ; vérifier la mention de franchise de TVA |
| RG-03 | Pénalités de retard et indemnité forfaitaire de recouvrement | mention absente ou erronée | renvoie aux paramètres, sans inventer de montant | confirmer le libellé et les montants |
| RG-04 | Numérotation et inaltérabilité | trou ou modification après émission | moteur existant inchangé : numérotation chronologique, document émis non modifiable, avoir | garder les tests actuels comme garde-fou (AC-FAC-02) |
| RG-05 | Conservation des factures et du livre des recettes | perte ou durée insuffisante | sauvegardes locales existantes | confirmer durée et format ; tester la restauration |
| RG-06 | Seuils de chiffre d'affaires (micro, franchise de TVA) | dépassement non anticipé | affiche le pourcentage du seuil avec les valeurs de référence de `micro.ts`, marquées « à vérifier » | mettre à jour les valeurs depuis une source officielle |
| RG-07 | Cotisations sociales | estimation fausse présentée comme fiable | **aucune estimation** tant que le type d'activité n'est pas renseigné ; ensuite, une estimation étiquetée | confirmer le type d'activité (R-01) et les taux |
| RG-08 | RGPD : données clients, temps, dépenses | conservation excessive, export non maîtrisé | tout reste local ; exports explicites | registre de traitements à jour ; durées de conservation |
| RG-09 | Prospection (RGPD et règles des plateformes) | envoi non conforme | protections de l'agent inchangées, envoi au clic, opposition | aucun changement ; campagnes toujours suspendues |

## 2. Techniques

| # | Risque | Probabilité | Impact | Atténuation |
|---|---|---|---|---|
| RT-01 | Les chiffres diffèrent entre écrans (signé, facturé, encaissé) | moyenne | élevé : perte de confiance | une seule couche de calcul par indicateur ; mêmes tests de propriété pour Accueil, Objectifs, Client, Finances |
| RT-02 | Les migrations des nouvelles tables abîment la base réelle | faible | très élevé | migrations additives uniquement, sauvegarde automatique avant migration, test sur une copie de la base |
| RT-03 | La transformation d'un devis crée des doublons (projet ou facture en double) | moyenne | élevé | opération idempotente, rattachée au devis ; bouton désactivé une fois faite |
| RT-04 | Le minuteur continue en arrière-plan ou se perd à la fermeture | moyenne | moyen | heure de début persistée, un seul minuteur, confirmation à la reprise |
| RT-05 | Le calculateur d'effort pousse à dépasser le plafond d'envoi | faible | élevé | plafond lu dans les réglages de l'agent, jamais modifié par Objectifs (AC-OBJ-22) |
| RT-06 | Réglage IA « sur demande » mal câblé, et l'IA appelée quand même | faible | moyen : coût | test dédié (AC-IA-02) ; budget existant de `usage.ts` |
| RT-07 | Projection de trésorerie prise pour une certitude | moyenne | moyen | étiquette « Estimation », trait pointillé, liste explicite de ce qui est exclu |
| RT-08 | Performances des listes et calculs sur plusieurs années | faible | moyen | index sur les dates ; agrégats calculés à la demande et mis en cache en mémoire |
| RT-09 | Factur-X : profil ou validation incorrects | moyenne | élevé à l'entrée en vigueur | valider des fichiers avec un outil officiel avant la mise en production |
| RT-10 | Écarts de rapprochement de trésorerie non expliqués et oubliés | moyenne | faible | écart toujours affiché, jamais réparti automatiquement |

## 3. Risques produit

- **Complexité** : les Projets pourraient devenir un outil de gestion de projet trop lourd. Le hors-périmètre est fixé dans `PHASE32_DECISIONS.md`, section D.
- **Dépendance à une affaire** : le plan de janvier dépend à 65 % de Piscines du Val. Le calculateur l'affiche et donne le scénario sans cette affaire (18 messages par jour).
- **Saisie manuelle** : trésorerie, dépenses et temps reposent sur des saisies. Les écrans affichent la date de la dernière saisie, et les valeurs « Saisi » sont étiquetées.

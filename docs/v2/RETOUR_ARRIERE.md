# Signal Desk 2.0 — procédure de retour arrière

Deux voies existent. Préférez **A** : elle ne perd aucune donnée.

## A. Réinstaller Signal Desk 0.13.1 sur la base migrée (sans perte)

**Principe.**
- Les migrations 2.0 sont uniquement additives.
- La 0.13.1 ignore les migrations de numéro supérieur au sien (14) et n'en applique aucune.
- Elle travaille sur les tables et colonnes qu'elle connaît, qui sont restées identiques.
- Les données propres à la 2.0 restent présentes et inutilisées : objectifs, supports de présentation, sessions Sales Studio, état des conversations, projets V2, temps passé.

**Étapes.**
1. Quitter Signal Desk 2.0.
2. Installer Signal Desk 0.13.1 avec l'installateur conservé lors de la migration.
3. Lancer la 0.13.1 et vérifier les valeurs de contrôle : nombre de clients, devis et factures, dernier numéro, total encaissé.
4. Laisser l'agent désactivé jusqu'à vérification complète.

**Testé le 28/12/2026, sur base fictive, avec le code exact de la 0.13.1 (commit 80dd8a1).**
- Une base générée par la 2.0 au schéma 22 contenait des données de démonstration et des données propres à la 2.0 : objectif, session Sales Studio, support, version présentée, projection, conversation reportée, projet V2, temps saisi.
- La 0.13.1 l'a ouverte sans erreur, avec des comptes identiques (3 clients, 3 devis, 1 facture, 1 paiement, 1 opportunité).
- La 0.13.1 a pu lire la liste des factures, le tableau du jour et les objectifs quotidiens, puis écrire : nouvelle entreprise, nouveau devis, modification d'une opportunité.
- La 2.0 a ensuite rouvert cette même base : les écritures de la 0.13.1 étaient présentes (4 clients, 4 devis) et les données 2.0 intactes (objectif, version, projection, conversation, projet).

**Limites.**
- Les données saisies dans la 2.0 dans les nouveaux écrans seulement ne sont pas visibles dans la 0.13.1 (objectifs, supports, projets V2…). Elles réapparaissent si la 2.0 est réinstallée.
- Les opportunités ne sont plus créées automatiquement depuis le statut du prospect en 2.0 (lot 3b). Revenue en 0.13.1, la création automatique reprend son ancien comportement.

## B. Restaurer la sauvegarde d'avant migration (perte des saisies postérieures)

À utiliser seulement si la base elle-même est en cause : erreur à l'ouverture ou incohérence constatée.

1. Installer Signal Desk 0.13.1 (voie A, étapes 1 et 2).
2. Paramètres → Sauvegardes → « Restaurer depuis un fichier… ».
   - Choisir la sauvegarde manuelle chiffrée faite avant la migration, ou la sauvegarde automatique `avant-migration-v14-v22`.
   - La sauvegarde est d'abord entièrement vérifiée ; en cas d'anomalie, rien n'est modifié.
   - Une sauvegarde de sécurité de l'état actuel est ensuite créée dans `sauvegardes-auto`.
   - Les données actuelles sont déplacées, jamais supprimées, dans `anciennes-donnees/<date>`.
3. Les données saisies depuis la migration ne sont plus dans la base en service. Elles restent dans `anciennes-donnees/<date>` et dans la sauvegarde de sécurité, d'où elles peuvent être ressaisies.

## Ce qu'il ne faut jamais faire

- Supprimer le dossier de données de l'application, la base `signal-desk.sqlite` ou le dossier `anciennes-donnees`.
- Restaurer une sauvegarde sans avoir conservé la base actuelle.
- Réactiver l'agent avant d'avoir vérifié les valeurs de contrôle.

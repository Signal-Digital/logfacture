# Signal Desk 2.0 — procédure sécurisée de migration

> **Statut : non exécutée.** La mise en production et la migration des données
> réelles restent soumises à l'autorisation explicite du fondateur. Rien dans
> ce document n'a été fait sur la base réelle.
>
> **Migration sélective (repartir de zéro commercialement)** : suivre d'abord
> `MIGRATION_SELECTIVE.md`, dont l'étape 7 renvoie ici.

## Ce que fait la migration

- Elle passe la base de la version de schéma **11** (Signal Desk 0.13.1) à la
  version **22**. Les numéros 15, 17, 19, 20 et 22 existent ; 16, 18 et 21
  n'existent pas, et ces trous sont normaux.
- Elle n'utilise que des **ajouts** : nouvelles tables, nouvelles colonnes
  facultatives, index, déclencheurs et vues. Aucune table, colonne ni ligne
  existante n'est supprimée, renommée ou modifiée. Le test automatique
  `tests/v2-lot8-rollback.test.ts` le vérifie à chaque compilation ; il échoue
  si l'on introduit un `DROP`, un `RENAME`, un `UPDATE` ou un `DELETE`.
- Avant d'appliquer la moindre migration, l'application crée une sauvegarde
  `avant-migration-v11-v22` dans le dossier de sauvegardes par défaut. Si cette
  sauvegarde échoue, la migration n'a pas lieu et l'application s'arrête avec
  un message explicite. Ce comportement est testé dans `phase1-reliability.test.ts`.
- La migration est transactionnelle et s'exécute au premier lancement.

## Préalables (à faire dans Signal Desk 0.13.1)

1. **Désactiver l'agent de prospection** : dans l'écran de l'agent, décocher
   « Activer l'agent de prospection », puis enregistrer. Le badge doit indiquer
   « Agent désactivé ».
2. **Créer une sauvegarde manuelle chiffrée** : Paramètres → Sauvegardes →
   « Créer une sauvegarde », avec chiffrement. Notez la phrase de passe hors
   de l'ordinateur.
3. **Tester cette sauvegarde** avec « Tester ». Ce test de restauration
   vérifie les empreintes, l'intégrité SQLite et les comptages sans toucher
   aux données.
4. **Copier cette sauvegarde hors de l'ordinateur** : clé USB ou disque externe.
5. **Conserver l'installateur de Signal Desk 0.13.1** (macOS `.dmg`, Windows
   `.msi`/`.exe`) : il est indispensable au retour arrière A.
6. Noter quelques valeurs de contrôle : nombre de clients, de devis et de
   factures, dernier numéro de facture, total encaissé de l'année. Elles
   servent aux vérifications après migration.
7. Quitter Signal Desk 0.13.1.

## Compilation de la version de production (sur autorisation)

La branche V2 compile par défaut le **canal de développement** : identifiant
`fr.signaldigital.signaldesk.dev`, données, trousseau et sauvegardes séparés,
aucun email envoyé ni lu. La version de production s'obtient uniquement ainsi :

```
npm ci
npx tauri build --features production --config src-tauri/tauri.prod.conf.json
```

Sur GitHub, le workflow « Production — installateurs Signal Desk 2.0 »
(`.github/workflows/production.yml`) fait la même chose pour macOS (universel)
et Windows. Il ne se lance que par un push sur la branche dédiée `v2/compilation-production`, ne crée ni release ni tag, et garde
les installateurs 7 jours comme artefacts de l'exécution.

- L'identifiant devient `fr.signaldigital.signaldesk`, le même que la 0.13.1.
  L'application ouvre donc la base réelle et le trousseau réel.
- Au démarrage, l'application refuse de s'ouvrir si l'identifiant ne
  correspond pas au canal (`src-tauri/src/channel.rs`). Un binaire de
  développement ne peut jamais toucher aux données de production.
- Le build de production porte le numéro `2.0.0` (`tauri.prod.conf.json`) ;
  la version de développement reste `2.0.0-alpha.1`.

## Installation et premier lancement

1. Installer Signal Desk 2.0 (production) par-dessus la 0.13.1, sans désinstaller.
2. Lancer l'application. Elle crée la sauvegarde `avant-migration-v11-v22`,
   puis applique les migrations. Si la sauvegarde échoue, rien n'est migré.
3. **Garde-fou automatique** : dans la même ouverture, parce que la base vient
   de la 0.13 (schéma 11), Signal Desk 2.0 désactive l'agent de prospection,
   coupe sa tournée automatique et suspend les envois de prospection
   (`suspendAgentAfterUpgrade`, `src/domain/seed.ts`, testé dans
   `tests/v2-migration-suspension.test.ts`). Les valeurs d'avant sont gardées
   dans le réglage `_migration_v2` et le journal (« Migration v11 → v22 : agent
   de prospection désactivé… »). Aucun autre réglage n'est modifié, et les
   lancements suivants ne re-suspendent pas : la réactivation est manuelle.
   Signal Desk n'a aucun envoi entièrement automatique : chaque email reste
   approuvé par vous, en plus de ce garde-fou.
4. En cas d'erreur, **ne rien saisir** et passer au retour arrière A
   (`RETOUR_ARRIERE.md`).

## Vérifications après migration

1. Paramètres → À propos : « Canal : Production », identifiant
   `fr.signaldigital.signaldesk`.
2. Paramètres → Sauvegardes : la sauvegarde `avant-migration-v11-v22` figure
   dans la liste. La tester (« Tester »).
3. Comparer les valeurs de contrôle notées à l'étape 6 : nombre de clients,
   de devis et de factures, dernier numéro de facture, total encaissé.
4. Ouvrir une facture émise et télécharger son PDF : il doit être identique,
   avec le même numéro et les mêmes montants.
5. Ouvrir Facturation, Finances, Clients, Opportunités, Projets et Messagerie,
   puis vérifier l'absence d'erreur.
6. Dans les anciennes interfaces (onglets « Ancienne interface »), vérifier
   que les écrans 0.13 habituels sont toujours accessibles.

## Remise en service de l'agent (après validation seulement)

- Après migration, l'agent est **désactivé** et les envois **suspendus**
  automatiquement (voir plus haut). Vérifier dans Prospection que le badge
  indique « Agent désactivé » avant toute autre chose.
- Pour remettre en service : réglages de l'agent, réactiver l'agent, puis
  lever la suspension des envois. Ce sont deux décisions distinctes.

- L'agent reste désactivé tant que les vérifications ci-dessus ne sont pas
  toutes concluantes.
- Les protections de prospection sont inchangées : registre d'opposition,
  plafonds, validation humaine du premier message et refus d'envoi par défaut.
- La reprise des campagnes reste soumise à votre validation, comme
  aujourd'hui.

## Ce qui reste manuel ou non vérifié

- La migration n'a été testée que sur des bases fictives (`.invalid`), jamais
  sur la base réelle.
- Le trousseau réel (macOS Keychain, Windows Credential Manager) n'a pas été
  testé en production : la clé PageSpeed y est déplacée au premier lancement
  (lot 2). À vérifier après migration dans Paramètres → Prospection.
- Les installateurs livrés par la CI sont ceux du **canal de développement**.
  Aucun installateur de production n'a été compilé.

# Migration sélective 0.13.1 → Signal Desk 2.0

Objectif : repartir de zéro commercialement dans Signal Desk 2.0 en conservant
le client signé, toutes les données financières et contractuelles, les
réglages, le catalogue, le registre d'opposition et l'anti-doublon.

**Correction du 28/12/2026 :** l'inventaire de la base réelle a montré qu'elle
est au **schéma 14** (application construite depuis la branche
`claude/phase3-conversion`, affichée « 0.13.1 »), et non au schéma 11 du commit
80dd8a1. Les scripts visent désormais le schéma 14 : ils archivent aussi les
campagnes (migration 13) et coupent la facturation récurrente automatique et
les relances de paiement automatiques. Test automatique et essai avec l'outil
`sqlite3` refaits sur une base fictive au schéma 14.

**Statut : procédure préparée et testée sur des données fictives uniquement.
Rien n'a été exécuté sur votre base réelle.** Chaque étape qui modifie un
fichier est marquée « autorisation » : elle n'a lieu qu'après votre accord
explicite.

## Principe : archiver, jamais supprimer

La procédure n'utilise que les fonctions existantes de la base : archivage
des entreprises et des opportunités, statuts « annulé », « écartée » et
« ignorée ». **Aucune ligne n'est supprimée.** Les anciens prospects
disparaissent des vues actives de 2.0 (Clients, Pipeline, Messagerie,
Prospection) mais restent dans la base, archivés. Ils servent à l'anti-doublon
et peuvent être retrouvés depuis la sauvegarde.

| Demande | Traitement |
|---|---|
| Conserver le client signé et ses données | Seule entreprise laissée active. Contacts, opportunités, activités, devis, factures, paiements, contrats et documents inchangés. |
| Devis, factures, contrats, paiements, comptabilité, numérotation | Aucune modification. Contrôlé par empreinte SHA-256 avant et après (voir « Contrôles »). |
| Paramètres, catalogue, configurations compatibles | Aucune modification (seuls les interrupteurs de l'agent changent, voir plus bas). La migration 2.0 ajoute ses propres réglages sans toucher aux vôtres. |
| Registre d'opposition, anti-doublon minimal | Registre inchangé. Les pistes non converties passent « écartées » avec SIREN, nom, ville et code postal conservés : l'agent ne les proposera plus. Les entreprises archivées restent visibles par la détection de doublons. |
| Ne pas reprendre les ~400 prospects comme actifs | Entreprises archivées (sauf le client), pistes « écartées », réponses non traitées « ignorées ». |
| Pas d'anciennes campagnes, opportunités non signées, relances programmées | Recherches de l'agent (les campagnes de la 0.13.1) désactivées et remises au début. Opportunités non gagnées archivées. Messages prévus (planifiés, brouillons, approuvés) annulés. Relances, appels et emails à faire annulés. Pour le client conservé, rien n'est touché. |
| Statistiques de prospection à zéro, finances intactes | Voir « Statistiques » : décision à prendre. |
| Sauvegarde complète, chiffrée, vérifiée | Étape 2, avant toute autre opération. |
| Agent désactivé, envois suspendus | Fait par le script et à nouveau par 2.0 au premier lancement (garde-fou automatique). |

Restent actifs, à vérifier lors de l'inventaire : les rendez-vous, tâches et
audits à faire (une tâche administrative ou un rendez-vous déjà pris ne doit
pas disparaître sans votre avis). L'inventaire les liste (section 7). Vous les
annulez ensuite à la main dans l'application si besoin.

## Fichiers

Dans `docs/v2/migration-selective/` :

- `01-inventaire.sql` : lecture seule. Comptes, liste des entreprises ayant
  des devis, factures ou contrats (pour choisir le client), réglages de
  l'agent.
- `02-selection.sql` : la sélection. Une seule transaction. Elle s'arrête
  sans rien modifier :
  - tant que l'identifiant du client n'est pas renseigné ;
  - si ce client n'existe pas ou a été fusionné ;
  - si la base n'est pas la 0.13.1 réellement installée (phase 3, schéma 14) ;
  - si la sélection a déjà été faite.
  Elle laisse dans la base le réglage `_selection_v2` (bilan chiffré) et une
  ligne de journal « Migration sélective ».
- `03-minimisation.sql` : **facultatif, autorisation séparée.** Voir plus bas.
- `controles.sh` et `empreintes.txt` : empreintes en lecture seule, puis
  vérification de l'état attendu.

Les outils nécessaires sont déjà sur macOS : `sqlite3` et `shasum`.

## Procédure

Les commandes se tapent dans le Terminal. `BASE` désigne le chemin du fichier
`signal-desk.sqlite` (dans Signal Desk 0.13.1 : Paramètres → Sauvegardes,
encadré « Emplacement des données », ligne « Base SQLite »). Par défaut :
`~/Library/Application Support/fr.signaldigital.signaldesk/signal-desk.sqlite`.

### 1. Couper l'agent dans la 0.13.1 (sans risque, réversible)

Prospection → désactiver l'agent et la tournée automatique, puis suspendre
les envois. Vérifier qu'aucun envoi n'est en cours.

### 2. Sauvegarde chiffrée vérifiée

1. Paramètres → Sauvegardes → « Créer une sauvegarde » avec chiffrement.
   Noter la phrase de passe hors de l'ordinateur.
2. « Tester » la sauvegarde (encadré « Historique, vérification et
   restauration »). Le résultat doit être « Test de restauration réussi ».
3. Copier le fichier de sauvegarde sur un disque externe.

Ne pas continuer si une de ces trois étapes échoue.

### 3. Copie de travail (lecture seule pour l'original)

Quitter Signal Desk (Cmd+Q), puis :

```sh
mkdir -p ~/SignalDesk-migration && cd ~/SignalDesk-migration
cp -R "<dossier du dépôt>/docs/v2/migration-selective" scripts
BASE="$HOME/Library/Application Support/fr.signaldigital.signaldesk/signal-desk.sqlite"
sqlite3 "$BASE" ".backup copie.sqlite"
sqlite3 copie.sqlite "PRAGMA integrity_check"   # doit afficher : ok
shasum -a 256 "$BASE" > original.sha256
```

`.backup` produit une copie cohérente. L'original n'est plus touché jusqu'à
l'étape 6.

### 4. Inventaire et choix du client

```sh
sqlite3 -readonly -header -column copie.sqlite < scripts/01-inventaire.sql > inventaire.txt
open inventaire.txt
```

Vérifier en section 1 « conforme (0.13.1 phase 3) ». En section 2, relever
l'identifiant (`id`) du client signé. **Me communiquer cet identifiant et les
chiffres de l'inventaire avant d'aller plus loin.**

### 5. Sélection sur la copie (autorisation)

```sh
ID=<identifiant du client>
scripts/controles.sh copie.sqlite $ID > empreintes-avant.txt
sed "s/__ID_CLIENT_A_CONSERVER__/$ID/" scripts/02-selection.sql > selection.sql
sqlite3 -bail copie.sqlite < selection.sql
scripts/controles.sh copie.sqlite $ID > empreintes-apres.txt
diff empreintes-avant.txt empreintes-apres.txt
```

Résultat attendu du `diff` : seules les lignes après « état après sélection »
diffèrent, avec 0 partout, « agent activé » à 0 et « envois suspendus » à 1.
**Si une ligne de table (devis, factures, paiements, numérotation…) apparaît
dans le `diff`, arrêter** : l'original n'a pas été touché.

### 6. Remplacer la base par la copie (autorisation)

Signal Desk toujours fermé :

```sh
shasum -a 256 -c original.sha256                # l'original n'a pas changé
mv "$BASE" "$BASE.avant-selection"              # l'original est gardé, renommé
cp copie.sqlite "$BASE"
```

Si des fichiers `signal-desk.sqlite-wal` ou `-shm` existent à côté, les
renommer aussi (ajouter `.avant-selection`).

Facultatif : ouvrir la 0.13.1 pour vérifier. Les factures, devis et le client
sont là, les prospects sont archivés, l'agent est coupé. Quitter ensuite.

### 7. Installer Signal Desk 2.0 production (autorisation)

Installer l'application de production. Au premier lancement, elle :

- crée la sauvegarde automatique `avant-migration-v14-v22` ;
- migre la base (ajouts uniquement) ;
- désactive l'agent et suspend les envois, puis l'inscrit au journal.

Voir `docs/v2/MIGRATION.md`.

### 8. Contrôles après migration

```sh
scripts/controles.sh "$BASE" $ID > empreintes-2.0.txt
diff empreintes-apres.txt empreintes-2.0.txt
```

Attendu : aucune différence. Une seule exception est possible :
`email_templates` change si 2.0 ajoute des modèles d'email absents, et vos
modèles existants restent inchangés.

Dans l'application :

- Clients : seul le client conservé.
- Pipeline : uniquement ses opportunités ouvertes.
- Messagerie : files « À approuver » et « Réponses » vides.
- Prospection : agent désactivé, envois suspendus.
- Factures et devis : numéros et montants identiques.
- Paramètres → Sauvegardes : `avant-migration-v14-v22` présente. La tester.

### 9. Retour arrière

À tout moment, au choix :

- Avant l'étape 6 : rien à faire, l'original n'a pas été modifié.
- Après l'étape 6 : Signal Desk fermé, remettre `"$BASE.avant-selection"` à la
  place de `"$BASE"`.
- Après l'étape 7 : désinstaller 2.0, réinstaller 0.13.1, restaurer la
  sauvegarde chiffrée de l'étape 2. Voir `docs/v2/RETOUR_ARRIERE.md`.

## Statistiques de prospection : décision à prendre

Les données financières ne sont pas concernées : chiffre d'affaires,
encaissements et objectifs restent calculés sur les factures et paiements
conservés.

Côté prospection :

- **Ce qui repart déjà de zéro, sans développement :** les statistiques de
  chaque nouvelle campagne 2.0 (elles ne comptent que ses propres pistes et
  messages), les files de la Messagerie, le pipeline et les opportunités
  actives.
- **Ce qui ne repart pas de zéro :** la vue globale « Toutes les pistes » de
  l'écran Performance compte toutes les pistes et tous les messages
  historiques. Elle afficherait les anciens chiffres : environ 400 pistes,
  les messages envoyés et les oppositions.

Trois options :

1. **Utiliser les vues par campagne** (recommandé, aucun développement,
   aucune suppression). La vue globale reste historique.
2. **Supprimer l'historique de l'agent** avec la fonction existante
   « Repartir de zéro » (Prospection). Elle supprime les pistes non
   converties, les rapports et les tournées. Inconvénient : l'anti-doublon
   par SIREN de ces pistes est perdu, et l'agent pourrait les reproposer.
   Seul le registre d'opposition continuerait à les bloquer. Suppression
   définitive, donc déconseillée.
3. **Ajouter une date de départ des statistiques** (petit développement :
   Performance ne compterait qu'à partir de la date de bascule). Cela
   dépasse le périmètre figé, donc uniquement sur votre demande.

## Minimisation RGPD (facultative, autorisation séparée)

Après l'étape 5, `03-minimisation.sql` peut effacer les coordonnées
personnelles des anciens prospects :

- pour les pistes : emails, téléphones, dirigeants, LinkedIn, adresse, notes
  de score ;
- pour les entreprises prospects archivées : email, téléphone, adresse et
  notes ;
- pour leurs contacts : nom, email et téléphone.

Restent :

- le SIREN, le nom, la ville et le code postal (anti-doublon) ;
- les messages envoyés et les réponses reçues, qui sont la preuve de
  l'information des personnes et de leurs oppositions, purgés plus tard par
  la purge RGPD existante ;
- le registre d'opposition.

Ne sont jamais touchés :

- le client conservé ;
- toute entreprise ayant un devis non brouillon, une facture, un contrat ou
  un accord.

L'effacement est définitif. Seule la sauvegarde de l'étape 2 permet de
revenir en arrière. Les empreintes financières doivent rester identiques
(même commande `diff` qu'à l'étape 5). Sans cette étape, ces données restent
soumises à la purge RGPD automatique existante (date `purge_after` des
pistes).

## Ce qui a été vérifié, et ce qui ne l'a pas été

Vérifié, uniquement sur des bases fictives (adresses `.invalid`) :

- Une base créée par le code exact de la 0.13.1 (commit 80dd8a1, schéma 11),
  avec devis accepté, facture émise et payée, 12 prospects, 40 pistes,
  40 messages, réponses et oppositions. Scripts exécutés avec l'outil
  `sqlite3` :
  - inventaire conforme ;
  - arrêt sans modification sans identifiant ou avec un identifiant inconnu ;
  - sélection appliquée, aucune ligne supprimée (comptes identiques) ;
  - empreintes identiques ;
  - seconde exécution refusée ;
  - minimisation : empreintes identiques ;
  - migration par 2.0 : empreintes identiques. Clients affiche le seul
    client, le Pipeline sa seule opportunité ouverte, les files « À
    approuver » et « Réponses » de la Messagerie sont vides, l'agent est
    désactivé et les envois suspendus.
- Test automatique `tests/v2-migration-selective.test.ts`. Il exécute les
  scripts livrés eux-mêmes sur une base 0.13.1 fictive, puis la migration
  2.0.

Non vérifié :

- Votre base réelle : volume, cas particuliers. Par exemple, un client signé
  fusionné, des factures rattachées à une entreprise prospect ou des
  contrats sur une autre entreprise. L'inventaire sert à les repérer avant
  toute modification.
- L'exécution sur votre Mac.

# Signal Desk 2.0 — checklist de recette manuelle sur Mac

À faire avec la **version de développement** (`Signal Desk Dev`, DMG
`SignalDeskDev-macOS-2.0.0-alpha.1`). Elle est isolée de votre Signal Desk
0.13.1 : autre identifiant (`fr.signaldigital.signaldesk.dev`), autre base,
autres sauvegardes, autre trousseau. **Elle ne peut envoyer aucun email ni lire
votre boîte** : les tests d'envoi réel se font après la bascule autorisée.

Cochez chaque ligne ; notez « KO » avec une capture si le résultat diffère.
Une ligne non faite n'est pas réussie.

## 0. Installation

- [ ] Télécharger l'artefact `SignalDeskDev-macOS-2.0.0-alpha.1` (onglet Actions de GitHub, dernière exécution de `v2/main`), décompresser, ouvrir le DMG, glisser **Signal Desk Dev** dans Applications.
- [ ] Premier lancement bloqué (application non signée) : Réglages Système › Confidentialité et sécurité › **Ouvrir quand même**.
- [ ] Signal Desk 0.13.1 est toujours présent et s'ouvre normalement, avec vos données (les deux applications coexistent).
- [ ] Dans Signal Desk Dev : Paramètres › Diagnostics › **Charger les données de démonstration** (adresses en `.invalid`).
- [ ] Mac Intel ou Apple Silicon : noter lequel (le DMG est universel).

## 1. Navigation générale

- [ ] Les 10 modules s'ouvrent depuis la barre latérale ; ⌘K ouvre la palette.
- [ ] Thème clair puis sombre (Paramètres › Apparence) : texte lisible partout.
- [ ] Redimensionner la fenêtre au plus petit : rien ne se chevauche.

## 2. Présentation commerciale (Sales Studio)

Prévoir un second écran et, pour la protection contre la capture, un second appareil.

- [ ] Fiche entreprise d'un prospect avec opportunité : bouton **Préparer le rendez-vous** visible ; il ouvre le Sales Studio.
- [ ] Étape Présentation : partir du modèle ; le nom de l'entreprise apparaît dans la diapositive de titre.
- [ ] Ajouter, dupliquer, déplacer, supprimer une diapositive ; écrire une note privée.
- [ ] Importer un PDF de quelques pages ; exporter le support PDF : **aucune note** dans le PDF exporté.
- [ ] **Deux écrans** : la fenêtre publique s'ouvre sur l'écran externe, le présentateur (notes, suivante, minuteur) sur l'écran du Mac.
- [ ] Flèches, espace, B (écran noir), Échap : synchronisés dans les deux fenêtres.
- [ ] Partager **l'écran entier** dans Google Meet, puis Teams, puis Zoom ; sur le second appareil, la fenêtre présentateur est-elle visible ? Reporter le constat dans l'éditeur : Mode… › **Protection contre la capture…**
- [ ] Si « inopérante » : le bouton principal devient « Présenter (un écran sécurisé) » et le mode deux écrans affiche un avertissement bloquant.
- [ ] Débrancher l'écran externe pendant la projection : bascule en mode un écran sécurisé, aucune note visible.
- [ ] Fermer la fenêtre publique : alerte de synchronisation avec « Rétablir », « Écran noir », « Mode un écran sécurisé ».
- [ ] Mode **un écran** : aucune note affichée, écran de fin, retour à l'éditeur.
- [ ] Mode avion pendant toute une présentation avec images importées : rien ne manque.
- [ ] Quitter de force l'application (⌥⌘Échap) pendant une projection, relancer : « Reprendre la session » revient à la bonne diapositive.
- [ ] Historique : « Versions présentées » liste la projection, non modifiable.

## 3. Messagerie

- [ ] Les files affichent des compteurs cohérents avec les conversations listées.
- [ ] Ouvrir une réponse reçue (démonstration) : réponse et éditeur visibles en même temps.
- [ ] **Préparer la réponse**, puis **Modèles** › un modèle : le texte est remplacé après confirmation, avec le prénom, l'entreprise et la signature ; aucun « {…} » ne reste.
- [ ] **Signature** › Insérer la signature : pas de doublon si elle est déjà présente.
- [ ] **Modèles et signature** (barre de gauche) : créer, modifier, retirer, rétablir les modèles fournis.
- [ ] Corriger la catégorie d'une réponse ; reporter une conversation ; marquer traitée puis rouvrir.
- [ ] **Créer un rendez-vous** depuis une conversation : l'activité et l'opportunité apparaissent.
- [ ] **Opposition** depuis une conversation : relances annulées, pastille « Ne plus contacter ».
- [ ] Envoyer : refusé en version de développement (comportement attendu, pas une anomalie).

## 4. Agent IA et prospection

- [ ] Prospection : campagnes, pistes, scores et réglages s'affichent ; plafonds identiques à la 0.13.1.
- [ ] Fiche entreprise › Plus d'actions › **Ne plus contacter…** : confirmation, puis pastille « Ne plus contacter » ; la piste correspondante passe « opposée » dans Prospection.
- [ ] Une piste opposée ne peut pas être approuvée pour un envoi.
- [ ] Paramètres › IA : enregistrer votre clé Anthropic (**trousseau macOS** ; vérifier dans Trousseaux d'accès qu'elle figure sous le service `fr.signaldigital.signaldesk.dev`, et pas sous celui de la 0.13.1).
- [ ] Activer l'IA, éditeur de présentation › **Proposer une suggestion IA** : suggestion marquée, sources affichées, intégrée seulement après « Accepter ». Vérifier la dépense dans le journal d'utilisation et le plafond mensuel.
- [ ] Clé PageSpeed dans le trousseau : un audit de site aboutit.
- [ ] Désactiver l'IA : plus aucun appel (le bouton répond « IA désactivée »).

## 5. Pipeline, clients, facturation

- [ ] Opportunités : colonnes Contact établi, RDV planifié, Besoin qualifié, Offre envoyée, Négociation (« À qualifier » seulement pour d'anciennes affaires) ; Gagnée et Perdue en zones de dépôt.
- [ ] Déplacer une carte au clavier (flèches) et à la souris ; « Perdue » exige un motif.
- [ ] Créer un devis, le finaliser, le transformer en facture, enregistrer un paiement : montants et PDF identiques à la 0.13.1 pour les mêmes lignes.
- [ ] Finances et Objectifs : chiffres cohérents avec les factures de démonstration.

## 6. Sauvegardes

- [ ] Paramètres › Sauvegardes : sauvegarde chiffrée avec mot de passe, puis **Tester** : réussi.
- [ ] Le fichier est créé dans le dossier de Signal Desk **Dev**, pas dans celui de la 0.13.1.
- [ ] Restaurer cette sauvegarde : les données reviennent ; une copie de sécurité est faite avant.
- [ ] Mauvais mot de passe : refus clair, aucune donnée modifiée.

## 7. Migration (répétition, sans vos données réelles)

La migration réelle reste soumise à votre autorisation. Répétition possible :

- [ ] Lire `MIGRATION.md` et `RETOUR_ARRIERE.md` en entier.
- [ ] Dans la 0.13.1 : faire une sauvegarde chiffrée et la **Tester** (sans rien migrer).
- [ ] Vérifier que vous disposez toujours de l'installateur 0.13.1.
- [ ] Noter vos valeurs de contrôle (nombre de clients, devis, factures, total facturé de l'année) pour la comparaison après bascule.
- [ ] Ne **pas** ouvrir votre base réelle avec Signal Desk Dev : l'application est conçue pour ne pas la trouver ; ne la copiez pas dans son dossier.
- [ ] Lors de la bascule réelle (sur votre autorisation), premier lancement de Signal Desk 2.0 production : Prospection indique « Agent désactivé » et les envois sont suspendus ; le journal contient « Migration v14 → v22 : agent de prospection désactivé… ».
- [ ] Le DMG de production (`SignalDesk-Production-macOS-2.0.0`) ne s'installe **qu'au moment de la bascule** : il remplace la 0.13.1 et ouvre votre base réelle.

## Résultat

| Section | OK | KO | Non fait | Remarques |
|---|---|---|---|---|
| 0 Installation | | | | |
| 1 Navigation | | | | |
| 2 Présentation | | | | |
| 3 Messagerie | | | | |
| 4 Agent IA | | | | |
| 5 Pipeline et facturation | | | | |
| 6 Sauvegardes | | | | |
| 7 Migration (répétition) | | | | |

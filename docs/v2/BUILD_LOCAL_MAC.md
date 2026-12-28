# Construire Signal Desk Dev sur votre Mac (si la CI macOS est indisponible)

Cette procédure produit **uniquement la version de développement** (`Signal
Desk Dev`, identifiant `fr.signaldigital.signaldesk.dev`). Elle est isolée de
votre Signal Desk 0.13.1 : autre identifiant, autre dossier de données, autre
base, autres sauvegardes, autre trousseau. Elle ne touche pas à l'application
installée et n'envoie aucun email.

## Prérequis (une fois)

1. Outils de ligne de commande Apple : `xcode-select --install`
2. Rust : `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh`, puis rouvrir le Terminal.
3. Node.js 20 ou plus récent (installateur officiel nodejs.org).

## Construction

Dans un dossier de travail **distinct** (par exemple `~/Developpement`), jamais
dans le dossier de l'application installée :

```sh
mkdir -p ~/Developpement && cd ~/Developpement
git clone --branch v2/main https://github.com/Signal-Digital/logfacture.git signal-desk-2
cd signal-desk-2
git checkout <commit indiqué dans le compte rendu>   # vérifier : git log -1 --oneline
npm ci
npx tauri build --bundles dmg
```

Le DMG est produit dans
`src-tauri/target/release/bundle/dmg/` (Apple Silicon seulement ; pour un DMG
universel : `rustup target add x86_64-apple-darwin` puis
`npx tauri build --target universal-apple-darwin --bundles dmg`).

## À ne pas faire

- Ne pas ajouter `--features production` ni `--config src-tauri/tauri.prod.conf.json` :
  ce serait le build de production, qui utilise l'identifiant de votre
  application actuelle et donc sa base. Il reste soumis à votre autorisation.
- Ne pas copier votre base réelle dans le dossier de la version Dev.

## Contrôle après installation

- Le nom affiché est **Signal Desk Dev** et la barre indique la version `2.0.0-alpha.1` et le commit.
- Signal Desk 0.13.1 s'ouvre toujours avec vos données.

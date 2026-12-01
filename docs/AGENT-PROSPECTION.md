# Agent de prospection

Module indépendant du CRM : il recherche des TPE et PME en France, analyse leur site, prépare des messages que **vous validez**, puis ajoute les prospects retenus à votre CRM et suit les rendez-vous. **Aucun service payant n'est utilisé.**

## État d'avancement

| Version | Contenu | État |
|---|---|---|
| 0.5.0 | Fondations : accès réseau sécurisé, réglages, liste d'opposition RGPD, conservation, journal réseau | **Livré** |
| 0.6.0 | Recherche des TPE/PME dans l'annuaire officiel (API Recherche d'entreprises, base SIRENE), anti-doublon avec le CRM | À venir |
| 0.7.0 | Identification des sites (OpenStreetMap + domaine vérifié par les mentions légales), audit SEO et technique, PageSpeed | À venir |
| 0.8.0 | Score sur 100 détaillé, messages LinkedIn et email générés à partir de l'audit (sans IA payante) | À venir |
| 0.9.0 | File de validation, envoi depuis votre messagerie, lien de rendez-vous, séquence de relances | À venir |
| 0.10.0 | Rendez-vous détectés dans votre agenda (adresse iCal), statut RDV et pipeline mis à jour | À venir |
| 0.11.0 | Rapport quotidien | À venir |

## Utilisation (version 0.5.0)

Barre latérale → **Commercial → Agent de prospection**.

1. **Réglages** → activez « Activer l'agent de prospection ». Tant que ce n'est pas fait, aucune requête ne sort de l'ordinateur.
2. **Vue d'ensemble** → « Tester la connexion » : vérifie que l'annuaire public des entreprises répond.
3. **Réglages** → cibles (tranches d'effectif TPE/PME, départements — vide = toute la France —, activités exclues), rythme quotidien, relances, conservation.
4. **Réglages → Prise de rendez-vous** : collez votre lien de réservation (guide pas à pas pour Google Agenda dans l'écran).
5. **Opposition et RGPD** : enregistrez toute demande « ne plus être contacté » (email, domaine ou SIREN).
6. **Journal réseau** : chaque requête (date, motif, site, adresse, résultat, taille, durée).

## Principes

- **Validation humaine** : aucune fiche n'entre dans le CRM et aucun message ne part sans votre clic.
- **CRM intact** : l'agent travaille dans ses propres tables (`prospect_*`, `site_audits`, `audit_findings`, `outreach_drafts`, `agent_*`, `prospecting_optout`). Il n'ajoute une fiche au CRM qu'après validation, via les fonctions existantes (contrôle des doublons compris), et ne modifie jamais une fiche existante.
- **LinkedIn** : aucune connexion ni automatisation (interdites par les conditions d'utilisation de LinkedIn). Les messages sont préparés ; vous les envoyez vous-même.
- **Gratuité** : annuaire public de l'État, OpenStreetMap, analyse locale, PageSpeed Insights (gratuit). Pas d'IA en ligne.

## Sécurité du réseau

Tout passe par une seule commande native (`net_fetch`, fichier `src-tauri/src/net.rs`) :

- `http`/`https` uniquement, ports 80 et 443, pas d'identifiants dans l'adresse ;
- GET et HEAD uniquement ; seuls les en-têtes `Accept` et `Accept-Language` sont transmis ; aucun cookie conservé ;
- adresses privées, locales et réservées refusées, à la résolution DNS et à chaque redirection (protection contre la falsification de requêtes vers votre réseau local) ;
- 5 redirections au plus, 30 s et 5 Mo maximum par réponse ;
- intervalle minimal entre deux requêtes vers un même site ;
- User-Agent générique (`SignalDesk/0.5.0 …`), sans aucune information vous concernant.

L'interface reste bloquée par la CSP (`connect-src 'self' ipc:`) : elle ne peut contacter aucun site directement.

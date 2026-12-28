# Signal Desk 2.0 — vérifications restantes (non réalisées, donc non validées)

Aucune ligne de ce document n'est déclarée réussie. Chacune demande soit votre
intervention physique, soit l'avis d'une source officielle ou d'un
professionnel, soit votre autorisation.

## 1. Réglementaire

### Facturation et devis (moteurs de la 0.13.1, non modifiés)

| Point | Ce qu'il faut vérifier | Avec qui ou quoi |
|---|---|---|
| Mentions obligatoires des factures | Liste complète (identité, SIRET, « EI », date, numéro, désignation, TVA ou mention d'exonération art. 293 B du CGI, échéance, pénalités, indemnité forfaitaire de 40 €) sur une facture réelle exportée | Service-public.fr / economie.gouv.fr, ou expert-comptable |
| Pénalités de retard | Taux affiché conforme (au moins 3 fois le taux d'intérêt légal) | Banque de France (taux légal du semestre) |
| Paiement en espèces | Plafond légal signalé « à vérifier » | economie.gouv.fr |
| Numérotation | Continuité sans trou ni doublon après migration (contrôle sur vos factures réelles) | Vous, après bascule autorisée |
| Facturation électronique | Calendrier de réception et d'émission applicable à une micro-entreprise, plateforme agréée à choisir | impots.gouv.fr |
| Factur-X | Le profil produit n'a pas été validé par un outil officiel de contrôle | Validateur Factur-X officiel (FNFE-MPE) |

### Micro-entreprise et finances

| Point | Ce qu'il faut vérifier |
|---|---|
| Seuils 2026/2027 | Plafond de chiffre d'affaires micro, seuils de franchise de TVA (base et majoré) : préréglages présentés « à vérifier chaque année » |
| Taux de cotisations | Taux URSSAF de votre activité (BNC ou BIC), CFP, versement libératoire, ACRE |
| Échéances URSSAF | L'échéance n'apparaît dans les priorités que si le type d'activité est renseigné |
| Résultat indicatif | Mention « ne remplace pas un expert-comptable » ; chiffres à rapprocher de votre déclaration |

### Prospection et données personnelles (RGPD, règles LinkedIn)

| Point | Ce qu'il faut vérifier |
|---|---|
| Prospection B2B par email | Base légale (intérêt légitime), information claire et lien d'opposition dans chaque premier message, adresses professionnelles uniquement |
| Registre d'opposition | Une opposition saisie depuis la fiche, la Messagerie ou un « stop » reçu bloque tout envoi ultérieur (testé sur données fictives ; à refaire sur un cas réel après bascule) |
| Durée de conservation | Règle de purge des pistes non converties à décider (la 2.0 ne supprime rien automatiquement) |
| Registre des traitements | Mention de la prospection et de l'usage de l'API Claude (sous-traitant, données envoyées : faits de l'entreprise prospectée) |
| LinkedIn | Aucune automatisation : messages préparés, envoi manuel par vous ; à garder ainsi |
| Validation humaine | Chaque premier contact est approuvé par vous (testé) ; ne pas changer ce réglage |

## 2. Technique

| Point | État | Ce qu'il faut faire |
|---|---|---|
| Installateur macOS universel | Produit par la CI, **non installé sur un vrai Mac** | Section 0 de `RECETTE_MAC.md` |
| Installateur Windows | Produit par la CI, **non installé sur un vrai PC** | Installation et parcours rapide sous Windows 10/11 |
| Signature et notarisation Apple, signature Windows | Absentes (certificats payants non souscrits) : avertissement au premier lancement | Décision : rester sans signature, ou souscrire plus tard |
| Trousseau réel (macOS, Windows) | Testé avec un trousseau simulé seulement | Enregistrer et relire une clé (section 4 de la checklist) |
| Envoi SMTP et lecture IMAP réels | Impossibles en développement (refusés volontairement) | Après bascule autorisée : un email de test vers votre propre adresse, puis une lecture de boîte |
| API Claude réelle | Jamais appelée pendant les tests (réponses simulées) | Une suggestion de diapositive et une réponse préparée, avec suivi de la dépense |
| Deux écrans, protection contre la capture | Testés en navigateur uniquement | Section 2 de la checklist (Meet, Teams, Zoom) |
| Fermeture forcée et reprise | Testée en navigateur uniquement | Section 2 de la checklist |
| Migration de votre base réelle | **Non faite, interdite sans votre autorisation** | `MIGRATION.md` ; répétition possible sur une copie |
| Retour arrière | Testé sur base fictive (0.13.1 relit une base migrée) | À refaire sur une copie de votre base, avant la bascule |
| Volume réel | Tests sur quelques dizaines d'enregistrements | Vérifier la fluidité avec votre base (après autorisation, sur une copie) |
| Build de production | Non construit (identifiant `fr.signaldigital.signaldesk`) | Sur votre autorisation : `npx tauri build --features production --config src-tauri/tauri.prod.conf.json` |

## 3. Décisions qui vous reviennent

- Renommer réellement les étapes du pipeline (correspondance dans `PIPELINE_7_ETAPES.md`) ou garder le regroupement à l'affichage.
- Création automatique d'opportunités : désactivée par défaut en 2.0 ; la laisser ainsi ?
- Autoriser la construction du build de production, puis la migration de vos données réelles.

## Migration sélective (préparée, non exécutée)

- [ ] Inventaire de la base réelle (`01-inventaire.sql`, lecture seule) et confirmation de l'identifiant du client signé.
- [ ] Choix de l'option pour les statistiques de prospection (voir `MIGRATION_SELECTIVE.md`).
- [ ] Décision sur la minimisation RGPD facultative (`03-minimisation.sql`).
- [ ] Exécution de la sélection sur la copie, contrôle des empreintes, remplacement de la base : uniquement sur autorisation.
- Vérifié jusqu'ici uniquement sur des bases fictives (code 0.13.1 exact puis migration 2.0) ; jamais sur la base réelle.

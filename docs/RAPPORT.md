# Rapport : fonctionnalités terminées et limites restantes

État au 7 décembre 2026 — version 0.10.0.

## Vérifications réalisées

| Vérification | Résultat |
|---|---|
| Tests TypeScript (Vitest, 11 suites) | **119/119** réussis (+ tests sur sources réelles exécutés par le workflow Windows) — calculs, CRM, pipeline, activités, devis, factures, acomptes, soldes, avoirs, paiements, numérotation, immutabilité, PDF (1, 45, 100 lignes, ligne géante), modèles PDF/image/DOCX, signatures, sécurité, contrats, rapports, emails, Factur-X |
| Tests Rust (cargo) | **16/16** réussis — garde-fous réseau de l'agent (adresses privées, protocoles, ports, méthodes, en-têtes, cadence, jeux de caractères), SQLite paramétré, transactions, persistance après réouverture, confinement des chemins, sauvegarde/vérification/restauration, chiffrement, détection d'altération |
| Parcours complet dans l'interface (Playwright) | Paramètres → prospect → devis (catalogue) → finalisation → signature dessinée → acceptation → facture → émission → paiement partiel → pipeline (glisser-déposer) → éditeur de modèles → rapports : **13/13 étapes, 0 erreur console** |
| Application de bureau réelle (Tauri pilotée par WebDriver, Linux) | Commandes natives, base SQLite sur disque, déclencheurs, rollback, PDF stockés, signature et vérification, sauvegarde chiffrée, mauvaise phrase refusée, test d'intégrité, restauration avec sauvegarde de sécurité, conversion DOCX→PDF via LibreOffice : **tout réussi** |
| Rendu PDF | Contrôlé visuellement (rastérisation) : devis, factures multi-TVA, multipages, fond PDF importé, logo, PDF signé + certificat, DOCX converti |
| Windows (GitHub Actions, windows-latest) | **Réussi** : typage, 90 tests TypeScript, 11 tests Rust (release) et compilation des installateurs NSIS + MSI (artefact « SignalDesk-Windows », 11,6 Mo, exécution n° 1 du workflow) |

## Fonctionnalités opérationnelles

- **Tableau de bord** : prospects, nouveaux prospects, relances du jour / en retard, opportunités, pipeline total et pondéré, devis envoyés/acceptés, taux de conversion, facturé HT/TTC, encaissé, impayés, retards, projets, tâches en retard, contrats actifs et revenu mensuel ; filtres mois / trimestre / année / 12 mois / période personnalisée ; graphique facturé vs encaissé.
- **CRM** : fiches entreprises (prospect → client → ancien client, sans duplication), tous les champs demandés, contacts multiples, archivage, recherche, filtres, import/export CSV (association des colonnes, neutralisation des formules), détection de doublons (nom, email, domaine, téléphone, site, SIRET), fusion avec conservation de l'historique, chronologie, synthèse financière (facturé, encaissé, solde dû).
- **Pipeline** : Kanban glisser-déposer, 12 étapes par défaut configurables (ajout, ordre, probabilité, couleur, type), opportunités complètes ; « Client gagné » → confirmation → client + projet (avec modèle de tâches) ; motif de perte.
- **Activités** : 8 types, priorité, statut, échéance, rappel local (notification Windows), vues aujourd'hui / retard / à venir / calendrier hebdomadaire / terminées, report à demain, création depuis une fiche.
- **Catalogue** : prestations (exemples fournis), catégories, unité, TVA, durée, récurrence, archivage, duplication ; insertion en un clic ; aucun effet rétroactif.
- **Devis** : brouillons à enregistrement automatique, numérotation configurable, lignes illimitées (sections, textes), remises ligne et globale, TVA multiples, acompte, conditions, notes internes, pièces jointes, aperçu, PDF, impression, duplication, email (copie / messagerie), historique, archivage, 7 statuts, expiration automatique, versions figées (SHA-256), verrouillage en base.
- **Signature** : écran séparé et isolé, tracé souris/stylet/doigt, nom, qualité, mention recopiée, consentement, horodatage, liaison à la version exacte, contrôle d'empreinte, PDF signé + certificat, original conservé, journal immuable, vérification d'intégrité.
- **Facturation** : factures ponctuelles, depuis devis (totale, acompte, solde avec déduction par taux de TVA), récurrentes, avoirs totaux/partiels ; numérotation chronologique sans doublon ni trou à l'émission ; contrôles réglementaires avant émission ; mentions automatiques ; instantanés figés ; PDF définitif unique ; immutabilité en base ; recherche, archivage, duplication ; export XML CII (préparation Factur-X).
- **Statut des prospects** : parcours unique (Nouveau → … → Gagné, À recontacter, Perdu), changement en un clic, vue tableau en glisser-déposer, frise sur la fiche, motif de perte, relance planifiée, mises à jour automatiques par les devis et les échanges réalisés ; pipeline commercial synchronisé dans les deux sens avec le statut des prospects.
- **Devis externes** : enregistrement d'un devis réalisé ailleurs (référence d'origine, montants par taux de TVA, statut, PDF d'origine verrouillé) et import en masse depuis un CSV/Excel ; suivi, statistiques et facturation comme un devis interne.
- **Aujourd'hui et motivation (v0.7.0)** : page d'accueil avec objectifs (contacts du jour, rendez-vous de la semaine, devis et chiffre signé du mois), actions du jour, rendez-vous, statistiques 30 jours (taux de réponse, de rendez-vous, de signature), célébrations ; menu resserré avec « Plus ».
- **Prospection v0.10.0** : ciblage par secteurs, rayon autour d'une ville et mots exclus ; audit offert en PDF joint au premier email ; lecture des réponses (IMAP lecture seule : STOP appliqués, relances suspendues, rebonds) ; vérification des adresses et diagnostic SPF/DKIM/DMARC ; envoi groupé des relances du jour. Lecture IMAP non essayée sur une vraie boîte pendant le développement.
- **Ma micro-entreprise (v0.10.0)** : chiffre d'affaires encaissé (hors TVA) du mois, de la période de déclaration et de l'année, déclaration URSSAF à faire avec échéance et rappel, cotisations estimées (taux, formation, versement libératoire, ACRE), plafond micro et franchise de TVA avec alertes, encaissements sur 12 mois. Taux et seuils de référence 2026 modifiables, à vérifier chaque année.
- **Services connectés de l'agent (v0.9.0)** : envoi direct des emails par votre serveur SMTP, Google Places (téléphones, sites, avis), messages rédigés par l'IA Claude ; clés dans le trousseau du système, plafonds mensuels, consommation affichée. Non essayés avec de vraies clés pendant le développement.
- **Trame de contrat (v0.8.0)** : contrat de prestation généré depuis le texte relu par l'avocat de l'utilisateur, complété pour chaque client (abonnement ou paiement unique, durée, prix, prestations), aperçu en direct, offres enregistrées, facturation récurrente préparée à la signature. Les passages ajoutés pour les variantes sont à faire relire.
- **Contrats et signatures (v0.7.0)** : devis à faire signer et contrats de prestation (PDF importés) au même endroit ; signature sur place pour les devis ; enregistrement du contrat signé (PDF verrouillé) et acceptation du devis lié. Signature à distance DocuSign non encore intégrée.
- **Agent de prospection (v0.6.0)** : tournée quotidienne automatique (recherche des TPE/PME dans l'annuaire officiel, site vérifié, audit SEO/technique, PageSpeed, score sur 100, messages email/LinkedIn/appel), validation humaine avant tout ajout au CRM et tout envoi, envoi par vous, relances planifiées, réponses, rendez-vous détectés dans votre agenda (iCal), rapport quotidien, opposition RGPD, conservation, journal réseau. Gratuit (cf. AGENT-PROSPECTION.md).
- **Paiements** : paiements multiples, refus du trop-perçu, solde, retard en jours, suppression motivée et journalisée, moyens configurables, balance âgée, relances (avant échéance, première, finale) prévisualisées et journalisées, export CSV.
- **Projets** : statuts configurables, modèles de tâches, échéances, montant, devis/factures liés, fichiers, historique, création depuis devis accepté ou opportunité gagnée.
- **Contrats récurrents** : périodicités, dates de début / renouvellement / fin, résiliation, statut, revenu mensuel et annuel, préparation des factures sans doublon (contrainte d'unicité), émission automatique uniquement si doublement activée.
- **Modèles** : 2 modèles fournis, import PDF / PNG / JPEG / DOCX, éditeur visuel complet (cf. MODELES.md), modèles par défaut, duplication, aperçus court et long, 11 modèles d'emails modifiables.
- **Documents** : bibliothèque par année / client / projet / type, aperçu PDF, versions, export, impression, ouverture du dossier Windows, vérification d'intégrité, vérification d'un PDF externe.
- **Rapports** : facturé, encaissé, impayés, retards, devis, conversion, pipeline, pondéré, récurrent, projets, prestations les plus vendues, journal des factures ; exports CSV.
- **Sauvegardes** : manuelles, automatiques, chiffrées, historique, vérification, restauration guidée sans perte.
- **Sécurité** : mot de passe haché, verrouillage manuel et automatique, journal, fichiers confinés, CSP.
- **Ergonomie** : recherche globale, création rapide et raccourcis, thèmes clair/sombre, états vides, confirmations, avertissement de modifications non enregistrées, messages d'erreur compréhensibles.

## Limites restantes (honnêtes)

1. **Installateur** : produit par GitHub Actions sur Windows ; non signé (avertissement SmartScreen possible). L'application n'a pas pu être lancée manuellement sur un poste Windows physique depuis l'environnement de développement (Linux) : les tests Windows automatisés couvrent la logique, l'interface a été testée dans Chromium et l'application native sous Linux (WebKitGTK).
2. **Emails** : pas d'envoi SMTP intégré (copie du texte ou ouverture dans la messagerie, sans pièce jointe automatique — le PDF est à joindre manuellement).
3. **DOCX** : conversion PDF dépendante de LibreOffice (testé) ou Word (automatisation COM, non testée faute de Word dans l'environnement). Pagination des modèles Word gérée par le traitement de texte.
4. **Factur-X** : XML CII généré mais non validé officiellement ; pas de PDF/A-3 ; pas de connexion à une plateforme agréée.
5. **Signature à distance** : non activée (architecture prête, cf. SIGNATURES.md) ; signature locale = signature électronique simple.
6. **Base non chiffrée sur disque** : utiliser BitLocker (cf. SECURITE.md).
7. **Rappels et automatisations** : uniquement lorsque l'application est ouverte (pas de service Windows en arrière-plan).
8. **Champs de date** : affichés selon la langue de Windows (format français sur un Windows en français).
9. **Remise globale + rapports « prestations les plus vendues »** : classement calculé avant remise globale (indiqué dans le rapport).
10. Pas de gestion des achats/dépenses, ni de multi-utilisateurs, ni de multi-devises (hors périmètre demandé).

## Pistes d'évolution

SMTP (avec stockage du mot de passe dans le Gestionnaire d'identification Windows), Factur-X complet et plateforme agréée, signature via prestataire (API), service de rappels en arrière-plan, signature de code de l'installateur, mises à jour automatiques (plugin Tauri updater, serveur requis).

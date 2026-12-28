-- Signal Desk — migration sélective, étape 1 : INVENTAIRE (lecture seule).
-- À exécuter sur la COPIE de travail, Signal Desk fermé :
--   sqlite3 -readonly -header -column copie.sqlite < 01-inventaire.sql > inventaire.txt
-- Ne modifie rien (ouverture en lecture seule).

.print '== 1. Schéma'
SELECT MAX(version) AS version_schema, CASE MAX(version) WHEN 14 THEN 'conforme (0.13.1 phase 3)' ELSE 'ARRÊT : version inattendue' END AS controle, (SELECT COUNT(*) FROM settings WHERE key = '_selection_v2') AS selection_deja_faite FROM schema_migrations;

.print ''
.print '== 2. Entreprises ayant une activité contractuelle ou financière (choisir le client à conserver)'
SELECT c.id, c.name AS entreprise, c.kind AS type, CASE WHEN c.archived_at IS NULL THEN '' ELSE 'archivée' END AS etat,
  (SELECT COUNT(*) FROM quotes q WHERE q.company_id = c.id AND q.status = 'accepte') AS devis_acceptes,
  (SELECT COUNT(*) FROM invoices i WHERE i.company_id = c.id AND i.status <> 'brouillon') AS factures_emises,
  (SELECT printf('%.2f', COALESCE(SUM(p.amount_cents), 0) / 100.0) FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE i.company_id = c.id) AS encaisse_eur,
  (SELECT COUNT(*) FROM agreements a WHERE a.company_id = c.id AND a.status = 'signe') AS accords_signes,
  (SELECT COUNT(*) FROM contracts k WHERE k.company_id = c.id) AS contrats,
  (SELECT COUNT(*) FROM opportunities o WHERE o.company_id = c.id AND o.status = 'won') AS opp_gagnees
FROM companies c
WHERE c.merged_into_id IS NULL AND (c.kind IN ('client', 'ancien_client', 'partenaire')
  OR EXISTS (SELECT 1 FROM quotes q WHERE q.company_id = c.id AND q.status <> 'brouillon')
  OR EXISTS (SELECT 1 FROM invoices i WHERE i.company_id = c.id)
  OR EXISTS (SELECT 1 FROM agreements a WHERE a.company_id = c.id)
  OR EXISTS (SELECT 1 FROM contracts k WHERE k.company_id = c.id)
  OR EXISTS (SELECT 1 FROM opportunities o WHERE o.company_id = c.id AND o.status = 'won'))
ORDER BY factures_emises DESC, devis_acceptes DESC, c.name;

.print ''
.print '== 3. Entreprises par type (non fusionnées)'
SELECT kind AS type, SUM(archived_at IS NULL) AS actives, SUM(archived_at IS NOT NULL) AS archivees FROM companies WHERE merged_into_id IS NULL GROUP BY kind;

.print ''
.print '== 4. Pistes de l agent par statut'
SELECT status AS statut, COUNT(*) AS nombre FROM prospect_candidates GROUP BY status ORDER BY nombre DESC;

.print ''
.print '== 5. Recherches de l agent (les « campagnes » de la 0.13.1 ; seront désactivées)'
SELECT id, name AS recherche, CASE active WHEN 1 THEN 'active' ELSE 'inactive' END AS etat, last_run_at AS derniere_tournee FROM prospect_searches ORDER BY id;

.print ''
.print '== 5 bis. Campagnes (phase 3 ; seront archivées)'
SELECT status AS statut, COUNT(*) AS nombre FROM campaigns GROUP BY status ORDER BY status;

.print ''
.print '== 6. Messages de prospection par statut (planifie, brouillon, approuve = seront annulés)'
SELECT status AS statut, channel AS canal, COUNT(*) AS nombre FROM outreach_drafts GROUP BY status, channel ORDER BY status;

.print ''
.print '== 7. Activités à faire ou en cours, par type (relance, appel, email hors client conservé = seront annulées)'
SELECT a.type, a.status AS statut, COUNT(*) AS nombre, SUM(a.company_id IS NULL) AS sans_entreprise
FROM activities a WHERE a.status IN ('a_faire', 'en_cours') GROUP BY a.type, a.status ORDER BY a.type;

.print ''
.print '== 8. Opportunités par statut (non gagnées hors client conservé = seront archivées)'
SELECT status AS statut, SUM(archived_at IS NULL) AS actives, SUM(archived_at IS NOT NULL) AS archivees, printf('%.2f', COALESCE(SUM(amount_cents), 0) / 100.0) AS montant_eur FROM opportunities GROUP BY status;

.print ''
.print '== 9. Réponses reçues non traitées (seront marquées « ignorée » ; à relire avant)'
SELECT i.id, i.received_at AS recue_le, i.kind AS nature, i.from_email AS expediteur, substr(i.subject, 1, 60) AS objet
FROM inbox_messages i WHERE i.status = 'a_traiter' ORDER BY i.received_at DESC;

.print ''
.print '== 10. Données financières et numérotation (doivent rester identiques)'
SELECT 'devis' AS objet, COUNT(*) AS nombre, printf('%.2f', COALESCE(SUM(total_ttc_cents), 0) / 100.0) AS total_ttc_eur FROM quotes
UNION ALL SELECT 'factures et avoirs', COUNT(*), printf('%.2f', COALESCE(SUM(total_ttc_cents), 0) / 100.0) FROM invoices
UNION ALL SELECT 'paiements', COUNT(*), printf('%.2f', COALESCE(SUM(amount_cents), 0) / 100.0) FROM payments
UNION ALL SELECT 'contrats', COUNT(*), NULL FROM contracts
UNION ALL SELECT 'accords et signatures', COUNT(*), NULL FROM agreements
UNION ALL SELECT 'documents', COUNT(*), NULL FROM documents
UNION ALL SELECT 'prestations du catalogue', COUNT(*), NULL FROM services;
SELECT series AS serie, year AS annee, last_number AS dernier_numero FROM number_sequences ORDER BY series, year;

.print ''
.print '== 11. Registre d opposition (doit rester identique)'
SELECT kind AS type, COUNT(*) AS nombre FROM prospecting_optout GROUP BY kind;

.print ''
.print '== 12. Agent de prospection (réglages enregistrés)'
SELECT json_extract(value, '$.enabled') AS agent_active, json_extract(value, '$.auto_daily_run') AS tournee_auto, json_extract(value, '$.sending_paused') AS envois_suspendus FROM settings WHERE key = 'prospecting';

.print ''
.print '== 13. Automatismes de facturation (seront désactivés)'
SELECT json_extract(value, '$.recurring_auto_issue') AS facturation_recurrente_auto, json_extract(value, '$.payment_reminders_auto') AS relances_paiement_auto FROM settings WHERE key = 'automation';

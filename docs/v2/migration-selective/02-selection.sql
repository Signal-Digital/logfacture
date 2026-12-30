-- Signal Desk — migration sélective, étape 2 : SÉLECTION (aucune suppression).
-- À exécuter UNIQUEMENT sur votre autorisation explicite, Signal Desk fermé,
-- sur la COPIE de travail, après la sauvegarde chiffrée vérifiée :
--   sqlite3 -bail copie.sqlite < 02-selection.sql
--
-- Effets (tous réversibles depuis la sauvegarde, aucune ligne supprimée) :
--   - recherches de l'agent désactivées et remises au début ; campagnes archivées ;
--   - messages de prospection prévus (planifié, brouillon, approuvé) annulés ;
--   - relances, appels et emails à faire annulés, sauf pour le client conservé ;
--   - opportunités non gagnées archivées, sauf pour le client conservé ;
--   - toutes les entreprises archivées, sauf le client conservé (devis, factures,
--     paiements, contrats et documents restent attachés et consultables) ;
--   - pistes non converties passées « écartées » (SIREN, nom et ville gardés :
--     l'agent ne les re-détectera pas) ;
--   - réponses reçues non traitées marquées « ignorée » ;
--   - agent désactivé, tournée automatique coupée, envois suspendus ;
--   - facturation récurrente automatique et relances de paiement automatiques coupées.
-- Inchangés : devis, factures, avoirs, paiements, relances de paiement, contrats,
-- signatures, documents, numérotation, catalogue, modèles, réglages de
-- l'entreprise, registre d'opposition, journal.

.bail on
BEGIN IMMEDIATE;

CREATE TEMP TABLE _keep (id INTEGER PRIMARY KEY);
-- >>> À COMPLÉTER : identifiant du client à conserver (inventaire, section 2).
-- Tant que la valeur n'est pas remplacée, le script s'arrête sans rien modifier.
INSERT INTO _keep (id) VALUES (__ID_CLIENT_A_CONSERVER__);

-- Garde-fous : client existant et non fusionné, base 0.13.1 phase 3 (schéma 14) avant migration, sélection jamais faite.
CREATE TEMP TABLE _garde (verification TEXT, ok INTEGER CHECK (ok = 1));
INSERT INTO _garde SELECT 'client à conserver existant', (SELECT COUNT(*) FROM _keep) >= 1 AND (SELECT COUNT(*) FROM _keep) = (SELECT COUNT(*) FROM companies WHERE id IN (SELECT id FROM _keep) AND merged_into_id IS NULL);
INSERT INTO _garde SELECT 'base 0.13.1 phase 3 (schéma 14), pas encore migrée', (SELECT MAX(version) FROM schema_migrations) = 14;
INSERT INTO _garde SELECT 'sélection pas encore faite', NOT EXISTS (SELECT 1 FROM settings WHERE key = '_selection_v2');

CREATE TEMP TABLE _avant AS SELECT
  (SELECT COUNT(*) FROM prospect_searches WHERE active = 1) AS recherches,
  (SELECT COUNT(*) FROM campaigns WHERE status IN ('brouillon', 'active', 'suspendue')) AS campagnes,
  (SELECT COUNT(*) FROM outreach_drafts WHERE status IN ('planifie', 'brouillon', 'approuve')) AS messages,
  (SELECT COUNT(*) FROM activities WHERE status IN ('a_faire', 'en_cours') AND type IN ('relance', 'appel', 'email') AND company_id IS NOT NULL AND company_id NOT IN (SELECT id FROM _keep)) AS activites,
  (SELECT COUNT(*) FROM opportunities WHERE status <> 'won' AND archived_at IS NULL AND company_id NOT IN (SELECT id FROM _keep)) AS opportunites,
  (SELECT COUNT(*) FROM companies WHERE archived_at IS NULL AND merged_into_id IS NULL AND id NOT IN (SELECT id FROM _keep)) AS entreprises,
  (SELECT COUNT(*) FROM prospect_candidates WHERE status IN ('nouveau', 'analyse', 'qualifie')) AS pistes,
  (SELECT COUNT(*) FROM inbox_messages WHERE status = 'a_traiter') AS reponses;

UPDATE prospect_searches SET active = 0, cursor = '{}', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now');
UPDATE campaigns SET status = 'archivee', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE status IN ('brouillon', 'active', 'suspendue');
UPDATE outreach_drafts SET status = 'annule', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE status IN ('planifie', 'brouillon', 'approuve');
UPDATE activities SET status = 'annule', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE status IN ('a_faire', 'en_cours') AND type IN ('relance', 'appel', 'email') AND company_id IS NOT NULL AND company_id NOT IN (SELECT id FROM _keep);
UPDATE opportunities SET archived_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE status <> 'won' AND archived_at IS NULL AND company_id NOT IN (SELECT id FROM _keep);
UPDATE companies SET archived_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE archived_at IS NULL AND merged_into_id IS NULL AND id NOT IN (SELECT id FROM _keep);
UPDATE prospect_candidates SET status = 'ecarte', reject_reason = COALESCE(reject_reason, 'Ancienne prospection 0.13, non reprise en 2.0'),
  decided_at = COALESCE(decided_at, strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE status IN ('nouveau', 'analyse', 'qualifie');
UPDATE inbox_messages SET status = 'ignore' WHERE status = 'a_traiter';
UPDATE settings SET value = json_set(value, '$.enabled', json('false'), '$.auto_daily_run', json('false'), '$.sending_paused', json('true')),
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE key = 'prospecting';
UPDATE settings SET value = json_set(value, '$.recurring_auto_issue', json('false'), '$.payment_reminders_auto', json('false')),
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE key = 'automation' AND json_valid(value);

INSERT INTO settings (key, value) SELECT '_selection_v2', json_object('at', strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'clients_conserves', (SELECT json_group_array(id) FROM _keep),
  'recherches', recherches, 'campagnes', campagnes, 'messages', messages, 'activites', activites, 'opportunites', opportunites, 'entreprises', entreprises, 'pistes', pistes, 'reponses', reponses) FROM _avant;
INSERT INTO audit_log (entity_type, action, summary, details) SELECT 'prospection', 'selection_v2',
  printf('Migration sélective : %d entreprise(s) et %d opportunité(s) archivées, %d message(s) et %d activité(s) annulés, %d piste(s) écartées, %d recherche(s) désactivées, %d campagne(s) archivées ; aucune suppression', entreprises, opportunites, messages, activites, pistes, recherches, campagnes),
  (SELECT value FROM settings WHERE key = '_selection_v2') FROM _avant;

COMMIT;
.print 'Sélection appliquée. Lancer maintenant les contrôles (controles.sh).'
SELECT value AS bilan FROM settings WHERE key = '_selection_v2';

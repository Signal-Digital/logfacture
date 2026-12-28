-- Signal Desk — migration sélective, étape 3 (FACULTATIVE) : MINIMISATION.
-- Efface définitivement des coordonnées personnelles d'anciens prospects ;
-- seule la sauvegarde permet de les retrouver. À n'exécuter qu'avec une
-- autorisation explicite DISTINCTE de celle de l'étape 2, après l'étape 2 :
--   sqlite3 -bail copie.sqlite < 03-minimisation.sql
--
-- Conservé pour l'anti-doublon : SIREN, SIRET, nom, enseigne, code postal,
-- ville, département, site web, statut et dates des pistes ; nom, SIREN,
-- ville et site des entreprises archivées.
-- Effacé : emails, téléphones, dirigeants, profils LinkedIn, adresses
-- postales, notes et détails de score des anciens prospects, et les
-- coordonnées de leurs contacts.
-- Jamais touchés : le client conservé, toute entreprise ayant un devis non
-- brouillon, une facture, un contrat ou un accord, les messages envoyés et
-- réponses reçues (preuve de l'information et des oppositions, purgés plus
-- tard par la purge RGPD existante), le registre d'opposition.

.bail on
BEGIN IMMEDIATE;

CREATE TEMP TABLE _garde (verification TEXT, ok INTEGER CHECK (ok = 1));
INSERT INTO _garde SELECT 'étape 2 déjà appliquée', EXISTS (SELECT 1 FROM settings WHERE key = '_selection_v2');
INSERT INTO _garde SELECT 'minimisation pas encore faite', NOT EXISTS (SELECT 1 FROM settings WHERE key = '_minimisation_v2');

-- Entreprises concernées : archivées par l'étape 2, prospects, sans aucun document commercial ou financier.
CREATE TEMP TABLE _cibles AS SELECT c.id FROM companies c
  WHERE c.archived_at IS NOT NULL AND c.kind = 'prospect'
    AND c.id NOT IN (SELECT value FROM json_each((SELECT json_extract(value, '$.clients_conserves') FROM settings WHERE key = '_selection_v2')))
    AND NOT EXISTS (SELECT 1 FROM quotes q WHERE q.company_id = c.id AND q.status <> 'brouillon')
    AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.company_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM contracts k WHERE k.company_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM agreements a WHERE a.company_id = c.id);

CREATE TEMP TABLE _bilan AS SELECT
  (SELECT COUNT(*) FROM prospect_candidates WHERE status IN ('ecarte', 'oppose') OR (status = 'ajoute_crm' AND company_id IN (SELECT id FROM _cibles))) AS pistes,
  (SELECT COUNT(*) FROM _cibles) AS entreprises,
  (SELECT COUNT(*) FROM contacts WHERE company_id IN (SELECT id FROM _cibles)) AS contacts;

UPDATE prospect_candidates SET email = NULL, phone = NULL, linkedin_url = NULL, executives = '[]', address = NULL, latitude = NULL, longitude = NULL,
  extra = '{}', score_detail = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE status IN ('ecarte', 'oppose') OR (status = 'ajoute_crm' AND company_id IN (SELECT id FROM _cibles));
UPDATE companies SET email = NULL, phone = NULL, address_line1 = NULL, address_line2 = NULL, notes = NULL, next_action = NULL, next_action_date = NULL,
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id IN (SELECT id FROM _cibles);
UPDATE contacts SET first_name = NULL, last_name = 'Contact effacé', job_title = NULL, email = NULL, phone = NULL, mobile = NULL, notes = NULL,
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE company_id IN (SELECT id FROM _cibles);

INSERT INTO settings (key, value) SELECT '_minimisation_v2', json_object('at', strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'pistes', pistes, 'entreprises', entreprises, 'contacts', contacts) FROM _bilan;
INSERT INTO audit_log (entity_type, action, summary) SELECT 'prospection', 'minimisation_v2',
  printf('Minimisation : coordonnées effacées pour %d piste(s), %d entreprise(s) archivée(s) et %d contact(s) ; données anti-doublon conservées', pistes, entreprises, contacts) FROM _bilan;

COMMIT;
SELECT value AS bilan FROM settings WHERE key = '_minimisation_v2';

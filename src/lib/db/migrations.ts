/**
 * Migrations du schéma SQLite.
 *
 * Règles :
 *  - une migration publiée n'est JAMAIS modifiée : on en ajoute une nouvelle ;
 *  - chaque migration s'exécute dans une transaction ;
 *  - montants en centimes (INTEGER), taux en points de base (2000 = 20 %),
 *    quantités en millièmes (1500 = 1,5).
 */
import type { Db } from './index';

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

const LOCK = (_table: string, msg: string) => `SELECT RAISE(ABORT, '${msg}')`;

export const migrations: Migration[] = [
  {
    version: 1,
    name: 'schéma initial',
    sql: `
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Entreprises : prospects ET clients (une seule fiche, jamais dupliquée).
CREATE TABLE companies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  kind TEXT NOT NULL DEFAULT 'prospect' CHECK (kind IN ('prospect','client','ancien_client','partenaire')),
  is_individual INTEGER NOT NULL DEFAULT 0,
  legal_form TEXT, siren TEXT, siret TEXT, vat_number TEXT,
  sector TEXT,
  address_line1 TEXT, address_line2 TEXT, postal_code TEXT, city TEXT, country TEXT DEFAULT 'France',
  phone TEXT, email TEXT, website TEXT, gbp_url TEXT,
  source TEXT,
  commercial_status TEXT NOT NULL DEFAULT 'nouveau',
  potential_cents INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  next_action TEXT, next_action_date TEXT,
  became_client_at TEXT,
  merged_into_id INTEGER REFERENCES companies(id),
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_companies_kind ON companies(kind, archived_at);
CREATE INDEX idx_companies_name ON companies(name COLLATE NOCASE);

CREATE TABLE contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER REFERENCES companies(id) ON DELETE RESTRICT,
  first_name TEXT, last_name TEXT NOT NULL DEFAULT '',
  job_title TEXT, email TEXT, phone TEXT, mobile TEXT,
  is_primary INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_contacts_company ON contacts(company_id);

CREATE TABLE pipeline_stages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  position INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'open' CHECK (kind IN ('open','won','lost')),
  default_probability INTEGER NOT NULL DEFAULT 10 CHECK (default_probability BETWEEN 0 AND 100),
  color TEXT NOT NULL DEFAULT '#64748b',
  archived_at TEXT
);

CREATE TABLE opportunities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  contact_id INTEGER REFERENCES contacts(id),
  title TEXT NOT NULL,
  stage_id INTEGER NOT NULL REFERENCES pipeline_stages(id),
  amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (amount_cents >= 0),
  probability INTEGER NOT NULL DEFAULT 10 CHECK (probability BETWEEN 0 AND 100),
  expected_close_date TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','won','lost')),
  lost_reason TEXT,
  notes TEXT,
  position REAL NOT NULL DEFAULT 0,
  closed_at TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_opp_stage ON opportunities(stage_id, position);
CREATE INDEX idx_opp_company ON opportunities(company_id);

CREATE TABLE services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT,
  category TEXT,
  unit_price_cents INTEGER NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'forfait',
  vat_rate_bp INTEGER NOT NULL DEFAULT 2000 CHECK (vat_rate_bp BETWEEN 0 AND 10000),
  duration_label TEXT,
  is_recurring INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE project_statuses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  position INTEGER NOT NULL,
  is_closed INTEGER NOT NULL DEFAULT 0,
  color TEXT NOT NULL DEFAULT '#64748b'
);

CREATE TABLE project_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT,
  service_type TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE project_template_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  template_id INTEGER NOT NULL REFERENCES project_templates(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  offset_days INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE quotes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uuid TEXT NOT NULL UNIQUE,
  number TEXT UNIQUE,
  version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'brouillon'
    CHECK (status IN ('brouillon','envoye','attente_signature','accepte','refuse','expire','annule')),
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  contact_id INTEGER REFERENCES contacts(id),
  opportunity_id INTEGER REFERENCES opportunities(id),
  project_id INTEGER,
  title TEXT NOT NULL DEFAULT '',
  issue_date TEXT NOT NULL,
  validity_date TEXT,
  client_snapshot TEXT,
  seller_snapshot TEXT,
  global_discount_type TEXT NOT NULL DEFAULT 'none' CHECK (global_discount_type IN ('none','percent','amount')),
  global_discount_value INTEGER NOT NULL DEFAULT 0,
  deposit_type TEXT NOT NULL DEFAULT 'none' CHECK (deposit_type IN ('none','percent','amount')),
  deposit_value INTEGER NOT NULL DEFAULT 0,
  payment_terms TEXT,
  special_conditions TEXT,
  footer_notes TEXT,
  notes_internal TEXT,
  template_id INTEGER,
  total_ht_cents INTEGER NOT NULL DEFAULT 0,
  total_vat_cents INTEGER NOT NULL DEFAULT 0,
  total_ttc_cents INTEGER NOT NULL DEFAULT 0,
  sent_at TEXT, accepted_at TEXT, refused_at TEXT, cancelled_at TEXT,
  accepted_version_id INTEGER,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_quotes_company ON quotes(company_id);

CREATE TABLE quote_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quote_id INTEGER NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'item' CHECK (kind IN ('item','section','text')),
  service_id INTEGER REFERENCES services(id),
  designation TEXT NOT NULL DEFAULT '',
  description TEXT,
  quantity_milli INTEGER NOT NULL DEFAULT 1000,
  unit TEXT,
  unit_price_cents INTEGER NOT NULL DEFAULT 0,
  discount_type TEXT NOT NULL DEFAULT 'none' CHECK (discount_type IN ('none','percent','amount')),
  discount_value INTEGER NOT NULL DEFAULT 0,
  vat_rate_bp INTEGER NOT NULL DEFAULT 0 CHECK (vat_rate_bp BETWEEN 0 AND 10000),
  is_recurring INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_quote_lines ON quote_lines(quote_id, position);

CREATE TABLE quote_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quote_id INTEGER NOT NULL REFERENCES quotes(id) ON DELETE RESTRICT,
  version INTEGER NOT NULL,
  snapshot TEXT NOT NULL,
  snapshot_sha256 TEXT NOT NULL,
  pdf_path TEXT,
  pdf_sha256 TEXT,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (quote_id, version)
);

CREATE TABLE projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  service_type TEXT,
  status_id INTEGER REFERENCES project_statuses(id),
  start_date TEXT, due_date TEXT,
  contract_amount_cents INTEGER NOT NULL DEFAULT 0,
  quote_id INTEGER REFERENCES quotes(id),
  opportunity_id INTEGER REFERENCES opportunities(id),
  notes TEXT,
  completed_at TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_projects_company ON projects(company_id);

CREATE TABLE contracts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  service_id INTEGER REFERENCES services(id),
  title TEXT NOT NULL,
  description TEXT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  vat_rate_bp INTEGER NOT NULL DEFAULT 0,
  periodicity TEXT NOT NULL DEFAULT 'mensuel' CHECK (periodicity IN ('mensuel','trimestriel','semestriel','annuel')),
  start_date TEXT NOT NULL,
  next_invoice_date TEXT,
  renewal_date TEXT,
  end_date TEXT,
  termination_terms TEXT,
  status TEXT NOT NULL DEFAULT 'actif' CHECK (status IN ('actif','suspendu','resilie','termine')),
  auto_issue INTEGER NOT NULL DEFAULT 0,
  payment_terms_days INTEGER NOT NULL DEFAULT 30,
  quote_id INTEGER REFERENCES quotes(id),
  project_id INTEGER REFERENCES projects(id),
  notes TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uuid TEXT NOT NULL UNIQUE,
  number TEXT UNIQUE,
  kind TEXT NOT NULL DEFAULT 'facture' CHECK (kind IN ('facture','acompte','solde','avoir')),
  status TEXT NOT NULL DEFAULT 'brouillon'
    CHECK (status IN ('brouillon','emise','partiellement_payee','payee','annulee')),
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  contact_id INTEGER REFERENCES contacts(id),
  quote_id INTEGER REFERENCES quotes(id),
  project_id INTEGER REFERENCES projects(id),
  contract_id INTEGER REFERENCES contracts(id),
  credited_invoice_id INTEGER REFERENCES invoices(id),
  title TEXT NOT NULL DEFAULT '',
  issue_date TEXT,
  due_date TEXT,
  service_date TEXT,
  client_snapshot TEXT,
  seller_snapshot TEXT,
  global_discount_type TEXT NOT NULL DEFAULT 'none' CHECK (global_discount_type IN ('none','percent','amount')),
  global_discount_value INTEGER NOT NULL DEFAULT 0,
  payment_terms TEXT,
  legal_mentions TEXT,
  footer_notes TEXT,
  notes_internal TEXT,
  template_id INTEGER,
  total_ht_cents INTEGER NOT NULL DEFAULT 0,
  total_vat_cents INTEGER NOT NULL DEFAULT 0,
  total_ttc_cents INTEGER NOT NULL DEFAULT 0,
  totals_json TEXT,
  pdf_path TEXT,
  pdf_sha256 TEXT,
  issued_at TEXT,
  cancelled_at TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (status = 'brouillon' OR (number IS NOT NULL AND issue_date IS NOT NULL))
);
CREATE INDEX idx_invoices_company ON invoices(company_id);
CREATE INDEX idx_invoices_status ON invoices(status, due_date);

CREATE TABLE invoice_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'item' CHECK (kind IN ('item','section','text')),
  service_id INTEGER REFERENCES services(id),
  designation TEXT NOT NULL DEFAULT '',
  description TEXT,
  quantity_milli INTEGER NOT NULL DEFAULT 1000,
  unit TEXT,
  unit_price_cents INTEGER NOT NULL DEFAULT 0,
  discount_type TEXT NOT NULL DEFAULT 'none' CHECK (discount_type IN ('none','percent','amount')),
  discount_value INTEGER NOT NULL DEFAULT 0,
  vat_rate_bp INTEGER NOT NULL DEFAULT 0 CHECK (vat_rate_bp BETWEEN 0 AND 10000),
  is_recurring INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_invoice_lines ON invoice_lines(invoice_id, position);

CREATE TABLE number_sequences (
  series TEXT NOT NULL,
  year INTEGER NOT NULL,
  last_number INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (series, year)
);

CREATE TABLE payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  paid_at TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'virement' CHECK (method IN ('virement','carte','cheque','especes','prelevement','autre')),
  reference TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_payments_invoice ON payments(invoice_id);

CREATE TABLE payment_reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
  level TEXT NOT NULL CHECK (level IN ('avant_echeance','relance_1','relance_finale')),
  channel TEXT NOT NULL CHECK (channel IN ('copie','messagerie','smtp')),
  subject TEXT, body TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE contract_invoice_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE RESTRICT,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  invoice_id INTEGER REFERENCES invoices(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (contract_id, period_start)
);

-- Activités : appels, emails, rendez-vous, relances, tâches (y compris de projet)…
CREATE TABLE activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL CHECK (type IN ('appel','email','rdv','relance','audit','tache','note','reunion')),
  title TEXT NOT NULL,
  notes TEXT,
  company_id INTEGER REFERENCES companies(id),
  contact_id INTEGER REFERENCES contacts(id),
  opportunity_id INTEGER REFERENCES opportunities(id),
  project_id INTEGER REFERENCES projects(id),
  quote_id INTEGER REFERENCES quotes(id),
  invoice_id INTEGER REFERENCES invoices(id),
  due_at TEXT,
  duration_min INTEGER,
  priority TEXT NOT NULL DEFAULT 'normale' CHECK (priority IN ('basse','normale','haute','urgente')),
  status TEXT NOT NULL DEFAULT 'a_faire' CHECK (status IN ('a_faire','en_cours','fait','annule')),
  done_at TEXT,
  remind_at TEXT,
  reminded_at TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_activities_due ON activities(status, due_at);
CREATE INDEX idx_activities_company ON activities(company_id);
CREATE INDEX idx_activities_project ON activities(project_id);

CREATE TABLE doc_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  doc_type TEXT NOT NULL DEFAULT 'tous' CHECK (doc_type IN ('devis','facture','tous')),
  engine TEXT NOT NULL DEFAULT 'visuel' CHECK (engine IN ('visuel','docx')),
  background_type TEXT NOT NULL DEFAULT 'none' CHECK (background_type IN ('none','pdf','image')),
  background_path TEXT,
  background_pages INTEGER NOT NULL DEFAULT 0,
  docx_path TEXT,
  layout_json TEXT NOT NULL DEFAULT '{}',
  is_default_quote INTEGER NOT NULL DEFAULT 0,
  is_default_invoice INTEGER NOT NULL DEFAULT 0,
  is_builtin INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE email_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE signature_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT NOT NULL UNIQUE,
  quote_id INTEGER NOT NULL REFERENCES quotes(id),
  quote_version_id INTEGER NOT NULL REFERENCES quote_versions(id),
  channel TEXT NOT NULL DEFAULT 'local' CHECK (channel IN ('local','distance')),
  status TEXT NOT NULL DEFAULT 'ouverte' CHECK (status IN ('ouverte','signee','expiree','annulee')),
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE signatures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uuid TEXT NOT NULL UNIQUE,
  quote_id INTEGER NOT NULL REFERENCES quotes(id) ON DELETE RESTRICT,
  quote_version_id INTEGER NOT NULL REFERENCES quote_versions(id) ON DELETE RESTRICT,
  request_id INTEGER REFERENCES signature_requests(id),
  signer_name TEXT NOT NULL,
  signer_role TEXT,
  signer_email TEXT,
  consent_text TEXT NOT NULL,
  acceptance_mention TEXT NOT NULL,
  signed_at TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'locale_manuscrite',
  signature_image_path TEXT NOT NULL,
  signature_image_sha256 TEXT NOT NULL,
  original_pdf_path TEXT NOT NULL,
  original_sha256 TEXT NOT NULL,
  signed_pdf_path TEXT,
  signed_sha256 TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE signature_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER REFERENCES signature_requests(id),
  signature_id INTEGER REFERENCES signatures(id),
  quote_id INTEGER NOT NULL REFERENCES quotes(id),
  event TEXT NOT NULL,
  details TEXT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Bibliothèque documentaire (PDF émis, pièces jointes, versions).
CREATE TABLE documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  doc_type TEXT NOT NULL DEFAULT 'autre'
    CHECK (doc_type IN ('devis','devis_signe','facture','avoir','contrat','piece_jointe','modele','autre')),
  file_path TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime TEXT,
  size INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT,
  company_id INTEGER REFERENCES companies(id),
  project_id INTEGER REFERENCES projects(id),
  quote_id INTEGER REFERENCES quotes(id),
  invoice_id INTEGER REFERENCES invoices(id),
  contract_id INTEGER REFERENCES contracts(id),
  year INTEGER,
  version INTEGER NOT NULL DEFAULT 1,
  parent_document_id INTEGER REFERENCES documents(id),
  locked INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_documents_company ON documents(company_id);

-- Journal des événements (insertion seule).
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  entity_type TEXT NOT NULL,
  entity_id INTEGER,
  action TEXT NOT NULL,
  summary TEXT NOT NULL,
  details TEXT,
  company_id INTEGER
);
CREATE INDEX idx_audit_entity ON audit_log(entity_type, entity_id);
CREATE INDEX idx_audit_company ON audit_log(company_id);

-- ===== Protections contre les modifications silencieuses =====

CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_log
BEGIN ${LOCK('audit_log', "Le journal des événements ne peut pas être modifié")}; END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_log
BEGIN ${LOCK('audit_log', "Le journal des événements ne peut pas être supprimé")}; END;

CREATE TRIGGER invoice_issued_immutable BEFORE UPDATE ON invoices
WHEN OLD.status <> 'brouillon' AND (
  NEW.number IS NOT OLD.number OR NEW.kind IS NOT OLD.kind OR NEW.issue_date IS NOT OLD.issue_date
  OR NEW.due_date IS NOT OLD.due_date OR NEW.total_ht_cents IS NOT OLD.total_ht_cents
  OR NEW.total_vat_cents IS NOT OLD.total_vat_cents OR NEW.total_ttc_cents IS NOT OLD.total_ttc_cents
  OR NEW.client_snapshot IS NOT OLD.client_snapshot OR NEW.seller_snapshot IS NOT OLD.seller_snapshot
  OR NEW.totals_json IS NOT OLD.totals_json OR NEW.title IS NOT OLD.title
  OR NEW.credited_invoice_id IS NOT OLD.credited_invoice_id OR NEW.legal_mentions IS NOT OLD.legal_mentions
  OR NEW.payment_terms IS NOT OLD.payment_terms
  OR (OLD.pdf_sha256 IS NOT NULL AND NEW.pdf_sha256 IS NOT OLD.pdf_sha256)
  OR NEW.status = 'brouillon'
)
BEGIN ${LOCK('invoices', 'Facture émise : modification interdite. Utilisez un avoir pour la rectifier.')}; END;

CREATE TRIGGER invoice_issued_no_delete BEFORE DELETE ON invoices
WHEN OLD.status <> 'brouillon'
BEGIN ${LOCK('invoices', 'Une facture émise ne peut pas être supprimée.')}; END;

CREATE TRIGGER invoice_lines_lock_ins BEFORE INSERT ON invoice_lines
WHEN (SELECT status FROM invoices WHERE id = NEW.invoice_id) <> 'brouillon'
BEGIN ${LOCK('invoice_lines', 'Facture émise : lignes non modifiables.')}; END;
CREATE TRIGGER invoice_lines_lock_upd BEFORE UPDATE ON invoice_lines
WHEN (SELECT status FROM invoices WHERE id = OLD.invoice_id) <> 'brouillon'
BEGIN ${LOCK('invoice_lines', 'Facture émise : lignes non modifiables.')}; END;
CREATE TRIGGER invoice_lines_lock_del BEFORE DELETE ON invoice_lines
WHEN (SELECT status FROM invoices WHERE id = OLD.invoice_id) <> 'brouillon'
BEGIN ${LOCK('invoice_lines', 'Facture émise : lignes non modifiables.')}; END;

CREATE TRIGGER quote_lines_lock_ins BEFORE INSERT ON quote_lines
WHEN (SELECT status FROM quotes WHERE id = NEW.quote_id) <> 'brouillon'
BEGIN ${LOCK('quote_lines', 'Devis non modifiable dans ce statut : créez une nouvelle version.')}; END;
CREATE TRIGGER quote_lines_lock_upd BEFORE UPDATE ON quote_lines
WHEN (SELECT status FROM quotes WHERE id = OLD.quote_id) <> 'brouillon'
BEGIN ${LOCK('quote_lines', 'Devis non modifiable dans ce statut : créez une nouvelle version.')}; END;
CREATE TRIGGER quote_lines_lock_del BEFORE DELETE ON quote_lines
WHEN (SELECT status FROM quotes WHERE id = OLD.quote_id) <> 'brouillon'
BEGIN ${LOCK('quote_lines', 'Devis non modifiable dans ce statut : créez une nouvelle version.')}; END;

CREATE TRIGGER quote_locked_fields BEFORE UPDATE ON quotes
WHEN OLD.status NOT IN ('brouillon') AND NEW.status <> 'brouillon' AND (
  NEW.total_ttc_cents IS NOT OLD.total_ttc_cents OR NEW.total_ht_cents IS NOT OLD.total_ht_cents
  OR NEW.number IS NOT OLD.number OR NEW.version IS NOT OLD.version OR NEW.client_snapshot IS NOT OLD.client_snapshot
  OR NEW.title IS NOT OLD.title OR NEW.special_conditions IS NOT OLD.special_conditions
  OR NEW.payment_terms IS NOT OLD.payment_terms OR NEW.deposit_value IS NOT OLD.deposit_value
)
BEGIN ${LOCK('quotes', 'Devis verrouillé : créez une nouvelle version pour le modifier.')}; END;

CREATE TRIGGER quote_accepted_no_reopen BEFORE UPDATE ON quotes
WHEN OLD.status = 'accepte' AND NEW.status NOT IN ('accepte','brouillon','annule')
BEGIN ${LOCK('quotes', 'Un devis accepté ne peut pas changer de statut ainsi.')}; END;

CREATE TRIGGER quote_versions_immutable BEFORE UPDATE ON quote_versions
WHEN NEW.snapshot IS NOT OLD.snapshot OR NEW.snapshot_sha256 IS NOT OLD.snapshot_sha256
  OR (OLD.pdf_sha256 IS NOT NULL AND NEW.pdf_sha256 IS NOT OLD.pdf_sha256)
BEGIN ${LOCK('quote_versions', 'Une version de devis enregistrée est immuable.')}; END;
CREATE TRIGGER quote_versions_no_delete BEFORE DELETE ON quote_versions
BEGIN ${LOCK('quote_versions', 'Une version de devis ne peut pas être supprimée.')}; END;

CREATE TRIGGER quote_sent_no_delete BEFORE DELETE ON quotes
WHEN OLD.status <> 'brouillon' OR EXISTS (SELECT 1 FROM quote_versions WHERE quote_id = OLD.id)
BEGIN ${LOCK('quotes', 'Un devis envoyé ne peut pas être supprimé : archivez-le ou annulez-le.')}; END;

CREATE TRIGGER signatures_immutable BEFORE UPDATE ON signatures
WHEN NEW.signed_at IS NOT OLD.signed_at OR NEW.original_sha256 IS NOT OLD.original_sha256
  OR NEW.signer_name IS NOT OLD.signer_name OR NEW.signature_image_sha256 IS NOT OLD.signature_image_sha256
  OR NEW.quote_version_id IS NOT OLD.quote_version_id
  OR (OLD.signed_sha256 IS NOT NULL AND NEW.signed_sha256 IS NOT OLD.signed_sha256)
BEGIN ${LOCK('signatures', 'Une signature enregistrée est immuable.')}; END;
CREATE TRIGGER signatures_no_delete BEFORE DELETE ON signatures
BEGIN ${LOCK('signatures', 'Une signature ne peut pas être supprimée.')}; END;
CREATE TRIGGER signature_events_no_update BEFORE UPDATE ON signature_events
BEGIN ${LOCK('signature_events', 'Journal de signature non modifiable.')}; END;
CREATE TRIGGER signature_events_no_delete BEFORE DELETE ON signature_events
BEGIN ${LOCK('signature_events', 'Journal de signature non modifiable.')}; END;

CREATE TRIGGER documents_locked_no_delete BEFORE DELETE ON documents
WHEN OLD.locked = 1
BEGIN ${LOCK('documents', 'Document verrouillé (émis ou signé) : suppression interdite.')}; END;
CREATE TRIGGER documents_locked_no_update BEFORE UPDATE ON documents
WHEN OLD.locked = 1 AND (NEW.file_path IS NOT OLD.file_path OR NEW.sha256 IS NOT OLD.sha256 OR NEW.locked <> 1)
BEGIN ${LOCK('documents', 'Document verrouillé (émis ou signé) : modification interdite.')}; END;
`,
  },
  {
    version: 2,
    name: 'devis externes',
    sql: `
-- Devis réalisés en dehors de Signal Desk (enregistrés ou importés).
ALTER TABLE quotes ADD COLUMN origin TEXT NOT NULL DEFAULT 'signal_desk' CHECK (origin IN ('signal_desk','externe'));
ALTER TABLE quotes ADD COLUMN external_ref TEXT;
CREATE INDEX idx_quotes_external_ref ON quotes(external_ref);
`,
  },
  {
    version: 3,
    name: 'statuts commerciaux simplifiés',
    sql: `
ALTER TABLE companies ADD COLUMN lost_reason TEXT;
ALTER TABLE companies ADD COLUMN status_changed_at TEXT;
UPDATE companies SET commercial_status = 'a_contacter' WHERE commercial_status = 'a_qualifier';
UPDATE companies SET commercial_status = 'contacte' WHERE commercial_status = 'interesse';
UPDATE companies SET commercial_status = 'perdu' WHERE commercial_status = 'non_interesse';
UPDATE companies SET commercial_status = 'client' WHERE kind = 'client';
UPDATE companies SET commercial_status = 'nouveau'
  WHERE commercial_status NOT IN ('nouveau','a_contacter','contacte','rdv','devis_en_cours','devis_envoye','client','a_recontacter','perdu');
-- Les prospects ayant un devis en cours reçoivent le statut correspondant.
UPDATE companies SET commercial_status = 'devis_envoye'
  WHERE kind <> 'client' AND EXISTS (SELECT 1 FROM quotes q WHERE q.company_id = companies.id AND q.status IN ('envoye','attente_signature'));
UPDATE companies SET commercial_status = 'devis_en_cours'
  WHERE kind <> 'client' AND commercial_status NOT IN ('devis_envoye') AND EXISTS (SELECT 1 FROM quotes q WHERE q.company_id = companies.id AND q.status = 'brouillon');
`,
  },
  {
    version: 4,
    name: 'pipeline relié aux statuts des prospects',
    sql: `
-- Chaque étape du pipeline correspond à un statut commercial du prospect.
ALTER TABLE pipeline_stages ADD COLUMN status_key TEXT;
-- Opportunité créée automatiquement pour un prospect (remplacée par la première opportunité saisie).
ALTER TABLE opportunities ADD COLUMN is_auto INTEGER NOT NULL DEFAULT 0;
UPDATE pipeline_stages SET status_key = CASE name
  WHEN 'Nouveau prospect' THEN 'nouveau'
  WHEN 'À qualifier' THEN 'a_contacter'
  WHEN 'À contacter' THEN 'a_contacter'
  WHEN 'Contact établi' THEN 'contacte'
  WHEN 'Audit gratuit proposé' THEN 'rdv'
  WHEN 'Rendez-vous prévu' THEN 'rdv'
  WHEN 'Proposition commerciale envoyée' THEN 'devis_en_cours'
  WHEN 'Devis envoyé' THEN 'devis_envoye'
  WHEN 'Négociation' THEN 'devis_envoye'
  WHEN 'À recontacter' THEN 'a_recontacter'
  ELSE NULL END;
UPDATE pipeline_stages SET status_key = 'client' WHERE kind = 'won';
UPDATE pipeline_stages SET status_key = 'perdu' WHERE kind = 'lost';
`,
  },
  {
    version: 5,
    name: 'agent de prospection (tables indépendantes)',
    sql: `
-- Module « Agent de prospection » : uniquement des tables nouvelles.
-- Les tables existantes du CRM ne sont pas modifiées ; un prospect détecté
-- n'entre dans « companies » qu'après validation par l'utilisateur.
CREATE TABLE prospect_searches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  criteria TEXT NOT NULL DEFAULT '{}',
  cursor TEXT NOT NULL DEFAULT '{}',
  active INTEGER NOT NULL DEFAULT 1,
  last_run_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE prospect_candidates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  siren TEXT,
  siret TEXT,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  legal_form TEXT,
  naf_code TEXT,
  naf_label TEXT,
  headcount_range TEXT,
  created_on TEXT,
  address TEXT,
  postal_code TEXT,
  city TEXT,
  department TEXT,
  website TEXT,
  website_status TEXT NOT NULL DEFAULT 'inconnu'
    CHECK (website_status IN ('inconnu','trouve','verifie','absent','a_verifier','hors_ligne')),
  email TEXT,
  phone TEXT,
  linkedin_url TEXT,
  executives TEXT NOT NULL DEFAULT '[]',
  source TEXT NOT NULL,
  source_ref TEXT,
  search_id INTEGER REFERENCES prospect_searches(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'nouveau'
    CHECK (status IN ('nouveau','analyse','qualifie','ecarte','ajoute_crm','oppose')),
  score INTEGER CHECK (score IS NULL OR (score BETWEEN 0 AND 100)),
  score_detail TEXT,
  reject_reason TEXT,
  company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
  duplicate_company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
  found_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  analysed_at TEXT,
  decided_at TEXT,
  last_contact_at TEXT,
  purge_after TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX ux_prospect_candidates_siren ON prospect_candidates(siren) WHERE siren IS NOT NULL;
CREATE INDEX idx_prospect_candidates_status ON prospect_candidates(status, score);
CREATE INDEX idx_prospect_candidates_purge ON prospect_candidates(purge_after);

CREATE TABLE site_audits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_id INTEGER NOT NULL REFERENCES prospect_candidates(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  final_url TEXT,
  http_status INTEGER,
  https INTEGER,
  response_ms INTEGER,
  cms TEXT,
  mobile_viewport INTEGER,
  data TEXT NOT NULL DEFAULT '{}',
  pagespeed TEXT,
  fetched_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_site_audits_candidate ON site_audits(candidate_id);

CREATE TABLE audit_findings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  audit_id INTEGER NOT NULL REFERENCES site_audits(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('seo','technique','performance','mobile','securite','legal','contenu')),
  severity TEXT NOT NULL CHECK (severity IN ('info','mineur','important','critique')),
  message TEXT NOT NULL,
  evidence TEXT,
  service TEXT
);
CREATE INDEX idx_audit_findings_audit ON audit_findings(audit_id);

CREATE TABLE outreach_drafts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_id INTEGER REFERENCES prospect_candidates(id) ON DELETE CASCADE,
  company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
  channel TEXT NOT NULL CHECK (channel IN ('email','linkedin')),
  step INTEGER NOT NULL DEFAULT 0,
  recipient TEXT,
  subject TEXT,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'brouillon' CHECK (status IN ('brouillon','approuve','envoye','rejete','annule')),
  scheduled_for TEXT,
  approved_at TEXT,
  sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_outreach_drafts_status ON outreach_drafts(status, scheduled_for);

CREATE TABLE agent_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  started_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ended_at TEXT,
  status TEXT NOT NULL DEFAULT 'en_cours' CHECK (status IN ('en_cours','termine','erreur','interrompu')),
  stats TEXT NOT NULL DEFAULT '{}',
  error TEXT
);

CREATE TABLE agent_daily_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL UNIQUE,
  data TEXT NOT NULL DEFAULT '{}',
  generated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Liste d'opposition (RGPD) : consultée avant toute détection, tout brouillon et tout ajout au CRM.
CREATE TABLE prospecting_optout (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('siren','domaine','email')),
  value TEXT NOT NULL CHECK (length(trim(value)) > 0),
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (kind, value)
);

-- Journal de transparence : chaque requête réseau de l'agent est consignée.
CREATE TABLE agent_http_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  method TEXT NOT NULL,
  host TEXT NOT NULL,
  path TEXT NOT NULL,
  status INTEGER,
  bytes INTEGER,
  elapsed_ms INTEGER,
  purpose TEXT NOT NULL,
  error TEXT
);
CREATE INDEX idx_agent_http_log_at ON agent_http_log(at);
`,
  },
  {
    version: 6,
    name: 'agent de prospection opérationnel',
    sql: `
ALTER TABLE prospect_candidates ADD COLUMN enseigne TEXT;
ALTER TABLE prospect_candidates ADD COLUMN latitude REAL;
ALTER TABLE prospect_candidates ADD COLUMN longitude REAL;
ALTER TABLE prospect_candidates ADD COLUMN extra TEXT NOT NULL DEFAULT '{}';
ALTER TABLE prospect_candidates ADD COLUMN outcome TEXT;
ALTER TABLE prospect_candidates ADD COLUMN outcome_at TEXT;

-- Messages : ajout du canal « appel » et du statut « planifié » (relances futures).
CREATE TABLE outreach_drafts_v6 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_id INTEGER REFERENCES prospect_candidates(id) ON DELETE CASCADE,
  company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
  channel TEXT NOT NULL CHECK (channel IN ('email','linkedin','appel')),
  step INTEGER NOT NULL DEFAULT 0,
  recipient TEXT,
  subject TEXT,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'brouillon' CHECK (status IN ('planifie','brouillon','approuve','envoye','rejete','annule')),
  scheduled_for TEXT,
  approved_at TEXT,
  sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO outreach_drafts_v6 SELECT id, candidate_id, company_id, channel, step, recipient, subject, body, status, scheduled_for, approved_at, sent_at, created_at, updated_at FROM outreach_drafts;
DROP TABLE outreach_drafts;
ALTER TABLE outreach_drafts_v6 RENAME TO outreach_drafts;
CREATE INDEX idx_outreach_drafts_status ON outreach_drafts(status, scheduled_for);
CREATE INDEX idx_outreach_drafts_candidate ON outreach_drafts(candidate_id);

-- Rendez-vous lus dans l'agenda (iCal) : chaque événement n'est traité qu'une fois.
CREATE TABLE agent_calendar_events (
  uid TEXT PRIMARY KEY,
  starts_at TEXT,
  summary TEXT,
  candidate_id INTEGER REFERENCES prospect_candidates(id) ON DELETE SET NULL,
  company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
  activity_id INTEGER,
  seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
`,
  },
  {
    version: 7,
    name: 'contrats de prestation à signer',
    sql: `
-- Contrats de prestation (PDF importés) et leur suivi de signature.
-- Distincts des « contrats récurrents » (table contracts, facturation périodique).
CREATE TABLE agreements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  company_id INTEGER NOT NULL REFERENCES companies(id),
  quote_id INTEGER REFERENCES quotes(id),
  document_id INTEGER NOT NULL REFERENCES documents(id),
  signed_document_id INTEGER REFERENCES documents(id),
  status TEXT NOT NULL DEFAULT 'brouillon' CHECK (status IN ('brouillon','a_signer','signe','refuse','annule')),
  signature_channel TEXT,
  signer_name TEXT,
  signer_email TEXT,
  sent_at TEXT,
  signed_at TEXT,
  notes TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_agreements_company ON agreements(company_id);
CREATE INDEX idx_agreements_status ON agreements(status);
`,
  },
  {
    version: 8,
    name: 'contrats générés depuis la trame',
    sql: `
-- Paramètres de la trame (pour retrouver et régénérer un contrat) et lien vers la facturation récurrente.
ALTER TABLE agreements ADD COLUMN data TEXT;
ALTER TABLE agreements ADD COLUMN periodic_contract_id INTEGER REFERENCES contracts(id);
`,
  },
  {
    version: 9,
    name: 'consommation des services payants',
    sql: `
-- Chaque appel payant (API Claude, Google Places) est consigné : plafonds mensuels et transparence.
CREATE TABLE api_usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  service TEXT NOT NULL CHECK (service IN ('anthropic','places')),
  purpose TEXT NOT NULL,
  model TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  cost_usd_micro INTEGER NOT NULL DEFAULT 0,
  ok INTEGER NOT NULL DEFAULT 1,
  error TEXT
);
CREATE INDEX idx_api_usage_at ON api_usage(service, at);
`,
  },
  {
    version: 10,
    name: 'lecture des réponses de prospection',
    sql: `
-- Seuls les messages liés à un prospect contacté sont conservés (extrait court, pas le message entier).
CREATE TABLE inbox_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message_key TEXT NOT NULL UNIQUE,
  candidate_id INTEGER REFERENCES prospect_candidates(id) ON DELETE CASCADE,
  from_email TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  received_at TEXT,
  snippet TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL CHECK (kind IN ('reponse','pas_interesse','stop','absence','rebond')),
  status TEXT NOT NULL DEFAULT 'a_traiter' CHECK (status IN ('a_traiter','traite','ignore')),
  action TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_inbox_status ON inbox_messages(status, received_at);
CREATE INDEX idx_inbox_candidate ON inbox_messages(candidate_id);
`,
  },
  {
    version: 11,
    name: 'identifiant des emails de prospection (relances dans la même conversation)',
    sql: `
ALTER TABLE outreach_drafts ADD COLUMN message_id TEXT;
`,
  },
  {
    version: 12,
    name: 'fiabilité : état du site, adresse email, constats, garde-fous et suivi des envois',
    // Ajouts uniquement (aucune suppression, aucune réécriture) : les données historiques
    // restent telles quelles et les nouvelles colonnes valent NULL (= inconnu).
    sql: `
ALTER TABLE prospect_candidates ADD COLUMN site_state TEXT;
ALTER TABLE prospect_candidates ADD COLUMN site_source TEXT;
ALTER TABLE prospect_candidates ADD COLUMN site_confidence TEXT;
ALTER TABLE prospect_candidates ADD COLUMN site_checked_at TEXT;
ALTER TABLE prospect_candidates ADD COLUMN site_confirmed_at TEXT;
ALTER TABLE prospect_candidates ADD COLUMN no_site_confirmed_at TEXT;
ALTER TABLE prospect_candidates ADD COLUMN email_status TEXT;
ALTER TABLE prospect_candidates ADD COLUMN email_source TEXT;
ALTER TABLE prospect_candidates ADD COLUMN segment TEXT;

ALTER TABLE site_audits ADD COLUMN partial INTEGER;
ALTER TABLE site_audits ADD COLUMN partial_reason TEXT;

ALTER TABLE audit_findings ADD COLUMN url TEXT;
ALTER TABLE audit_findings ADD COLUMN observed_at TEXT;
ALTER TABLE audit_findings ADD COLUMN confidence TEXT;

ALTER TABLE outreach_drafts ADD COLUMN segment TEXT;
ALTER TABLE outreach_drafts ADD COLUMN campaign TEXT;
ALTER TABLE outreach_drafts ADD COLUMN variant TEXT;
ALTER TABLE outreach_drafts ADD COLUMN generator TEXT;
ALTER TABLE outreach_drafts ADD COLUMN prompt_version TEXT;
ALTER TABLE outreach_drafts ADD COLUMN sent_via TEXT;
ALTER TABLE outreach_drafts ADD COLUMN smtp_status TEXT;
ALTER TABLE outreach_drafts ADD COLUMN smtp_error TEXT;
ALTER TABLE outreach_drafts ADD COLUMN guard_errors TEXT;
ALTER TABLE outreach_drafts ADD COLUMN guard_checked_at TEXT;
ALTER TABLE outreach_drafts ADD COLUMN replied_at TEXT;
ALTER TABLE outreach_drafts ADD COLUMN reply_sentiment TEXT;
ALTER TABLE outreach_drafts ADD COLUMN bounced_at TEXT;
ALTER TABLE outreach_drafts ADD COLUMN opted_out_at TEXT;
ALTER TABLE outreach_drafts ADD COLUMN meeting_at TEXT;
CREATE INDEX IF NOT EXISTS idx_outreach_drafts_sent ON outreach_drafts(status, sent_at);
CREATE INDEX IF NOT EXISTS idx_outreach_drafts_recipient ON outreach_drafts(recipient);

-- Phase de sécurisation : les envois de prospection et les relances sont suspendus
-- jusqu'à leur réactivation par l'utilisateur (Réglages de l'agent).
UPDATE settings SET value = json_set(value, '$.sending_paused', json('true')) WHERE key = 'prospecting' AND json_valid(value);
`,
  },
  {
    version: 13,
    name: 'acquisition : campagnes, segments commerciaux et score V2',
    // Ajouts uniquement : nouvelle table des campagnes et nouvelles colonnes (NULL = inconnu).
    // Le score actuel (V1) est conservé tel quel ; le score V2 est calculé à côté.
    sql: `
CREATE TABLE IF NOT EXISTS campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  family TEXT NOT NULL CHECK (family IN ('direct','partenaire')),
  segments TEXT NOT NULL DEFAULT '[]',
  objective TEXT,
  zone TEXT NOT NULL DEFAULT '{}',
  daily_new_cap INTEGER NOT NULL DEFAULT 10,
  offer_key TEXT,
  template_key TEXT,
  status TEXT NOT NULL DEFAULT 'brouillon' CHECK (status IN ('brouillon','active','suspendue','archivee')),
  cursor TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

ALTER TABLE prospect_candidates ADD COLUMN campaign_id INTEGER REFERENCES campaigns(id) ON DELETE SET NULL;
ALTER TABLE prospect_candidates ADD COLUMN family TEXT;
ALTER TABLE prospect_candidates ADD COLUMN score_v2 INTEGER;
ALTER TABLE prospect_candidates ADD COLUMN score_v2_detail TEXT;
ALTER TABLE prospect_candidates ADD COLUMN score_v2_tier TEXT;
ALTER TABLE prospect_candidates ADD COLUMN score_v2_at TEXT;
CREATE INDEX IF NOT EXISTS idx_prospect_candidates_campaign ON prospect_candidates(campaign_id);

ALTER TABLE outreach_drafts ADD COLUMN campaign_id INTEGER REFERENCES campaigns(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_outreach_drafts_campaign ON outreach_drafts(campaign_id, status, sent_at);
`,
  },
  {
    version: 14,
    name: 'conversion : catégories des réponses, variantes A/B, validation du pilote, qualification des rendez-vous',
    // Ajouts uniquement. L'ancienne colonne « kind » des réponses est conservée telle quelle.
    sql: `
ALTER TABLE inbox_messages ADD COLUMN category TEXT;
ALTER TABLE inbox_messages ADD COLUMN category_reason TEXT;
ALTER TABLE inbox_messages ADD COLUMN reply_draft_id INTEGER;

ALTER TABLE outreach_drafts ADD COLUMN ab_variant TEXT;
ALTER TABLE outreach_drafts ADD COLUMN inbox_message_id INTEGER;

ALTER TABLE campaigns ADD COLUMN manual_review INTEGER NOT NULL DEFAULT 1;
ALTER TABLE prospect_candidates ADD COLUMN reviewed_at TEXT;

CREATE TABLE IF NOT EXISTS meeting_qualifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_id INTEGER NOT NULL UNIQUE REFERENCES prospect_candidates(id) ON DELETE CASCADE,
  need TEXT,
  service_type TEXT,
  current_situation TEXT,
  budget TEXT,
  budget_known INTEGER NOT NULL DEFAULT 0,
  deadline TEXT,
  decision_maker TEXT NOT NULL DEFAULT 'inconnu' CHECK (decision_maker IN ('oui','non','inconnu')),
  next_action TEXT,
  meeting_at TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
`,
  },
  {
    version: 15,
    name: 'V2 socle : modèle unifié (relation, opportunités, rendez-vous, interactions) et tables des nouveaux modules',
    // Lot 1 de la V2 : AJOUTS UNIQUEMENT. Aucune colonne supprimée ni renommée,
    // aucune ligne existante modifiée (les nouvelles colonnes valent NULL et sont
    // déduites à la lecture : relation = kind, montant connu = montant > 0).
    sql: `
ALTER TABLE companies ADD COLUMN relationship_status TEXT CHECK (relationship_status IS NULL OR relationship_status IN ('prospect','client','ancien_client','partenaire'));
ALTER TABLE companies ADD COLUMN do_not_contact INTEGER;

ALTER TABLE opportunities ADD COLUMN amount_known INTEGER;
ALTER TABLE opportunities ADD COLUMN source_campaign_id INTEGER REFERENCES campaigns(id) ON DELETE SET NULL;
ALTER TABLE opportunities ADD COLUMN candidate_id INTEGER REFERENCES prospect_candidates(id) ON DELETE SET NULL;
ALTER TABLE opportunities ADD COLUMN need TEXT;
CREATE INDEX IF NOT EXISTS idx_opp_candidate ON opportunities(candidate_id);

ALTER TABLE meeting_qualifications ADD COLUMN opportunity_id INTEGER REFERENCES opportunities(id) ON DELETE SET NULL;

ALTER TABLE activities ADD COLUMN meeting_mode TEXT CHECK (meeting_mode IS NULL OR meeting_mode IN ('visio','physique','telephone'));
ALTER TABLE activities ADD COLUMN location TEXT;
ALTER TABLE activities ADD COLUMN parent_id INTEGER REFERENCES activities(id) ON DELETE CASCADE;
ALTER TABLE activities ADD COLUMN estimate_minutes INTEGER;
ALTER TABLE activities ADD COLUMN category TEXT CHECK (category IS NULL OR category IN ('production','administratif','commercial'));
CREATE INDEX IF NOT EXISTS idx_activities_opportunity ON activities(opportunity_id);

ALTER TABLE quotes ADD COLUMN sales_session_id INTEGER;

CREATE TABLE IF NOT EXISTS objectives (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  period_kind TEXT NOT NULL CHECK (period_kind IN ('mois','trimestre','annee')),
  period_start TEXT NOT NULL,
  metric TEXT NOT NULL,
  target INTEGER NOT NULL CHECK (target >= 0),
  assumptions_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (period_kind, period_start, metric)
);

CREATE TABLE IF NOT EXISTS time_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
  activity_id INTEGER REFERENCES activities(id) ON DELETE SET NULL,
  date TEXT NOT NULL,
  minutes INTEGER NOT NULL DEFAULT 0 CHECK (minutes >= 0),
  category TEXT CHECK (category IS NULL OR category IN ('production','administratif','commercial')),
  note TEXT,
  source TEXT NOT NULL DEFAULT 'manuel' CHECK (source IN ('manuel','minuteur')),
  started_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_time_project ON time_entries(project_id, date);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  label TEXT NOT NULL CHECK (length(trim(label)) > 0),
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  category TEXT,
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
  recurring TEXT CHECK (recurring IS NULL OR recurring IN ('mensuel','trimestriel','annuel')),
  receipt_path TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(date);

CREATE TABLE IF NOT EXISTS cash_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  balance_cents INTEGER NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS sales_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
  opportunity_id INTEGER REFERENCES opportunities(id) ON DELETE SET NULL,
  candidate_id INTEGER REFERENCES prospect_candidates(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'preparation' CHECK (status IN ('preparation','decouverte','offre','conclusion','terminee','annulee')),
  meeting_at TEXT,
  mode TEXT CHECK (mode IS NULL OR mode IN ('visio','physique','telephone')),
  quote_id INTEGER REFERENCES quotes(id) ON DELETE SET NULL,
  outcome TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_sales_sessions_opp ON sales_sessions(opportunity_id);

CREATE TABLE IF NOT EXISTS sales_discovery_answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sales_sessions(id) ON DELETE CASCADE,
  question_key TEXT NOT NULL,
  question TEXT NOT NULL,
  answer TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (session_id, question_key)
);

CREATE TABLE IF NOT EXISTS sales_offer_configs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sales_sessions(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  lines_json TEXT NOT NULL DEFAULT '[]',
  total_ht_cents INTEGER NOT NULL DEFAULT 0,
  recurring_cents INTEGER NOT NULL DEFAULT 0,
  chosen INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS sales_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sales_sessions(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  private INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS sales_decks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'modele' CHECK (kind IN ('modele','session')),
  session_id INTEGER REFERENCES sales_sessions(id) ON DELETE CASCADE,
  template_deck_id INTEGER REFERENCES sales_decks(id) ON DELETE SET NULL,
  snapshot_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS sales_slides (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  deck_id INTEGER NOT NULL REFERENCES sales_decks(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  layout TEXT NOT NULL DEFAULT 'texte',
  title TEXT,
  blocks_json TEXT NOT NULL DEFAULT '[]',
  notes TEXT,
  hidden INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_sales_slides_deck ON sales_slides(deck_id, position);

CREATE TABLE IF NOT EXISTS references_verified (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_name TEXT NOT NULL,
  company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
  sector TEXT,
  description TEXT,
  url TEXT,
  result TEXT,
  proof TEXT,
  publishable INTEGER NOT NULL DEFAULT 0,
  verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Historique unifié en LECTURE SEULE : rien n'est copié, les écritures restent dans les tables d'origine.
CREATE VIEW IF NOT EXISTS v_interactions AS
  SELECT 'activite' AS source, a.id AS source_id, a.company_id, NULL AS candidate_id, a.opportunity_id,
         a.type AS kind, a.title, a.notes AS detail, COALESCE(a.done_at, a.due_at, a.created_at) AS at
    FROM activities a WHERE a.company_id IS NOT NULL
  UNION ALL
  SELECT 'email_envoye', d.id, COALESCE(d.company_id, c.company_id), d.candidate_id, NULL,
         d.channel, COALESCE(d.subject, ''), d.recipient, d.sent_at
    FROM outreach_drafts d LEFT JOIN prospect_candidates c ON c.id = d.candidate_id
   WHERE d.status = 'envoye' AND d.sent_at IS NOT NULL
  UNION ALL
  SELECT 'email_recu', m.id, c.company_id, m.candidate_id, NULL,
         COALESCE(m.category, m.kind), m.subject, m.snippet, COALESCE(m.received_at, m.created_at)
    FROM inbox_messages m LEFT JOIN prospect_candidates c ON c.id = m.candidate_id
  UNION ALL
  SELECT 'journal', l.id, l.company_id, NULL, NULL, l.action, l.summary, NULL, l.at
    FROM audit_log l WHERE l.company_id IS NOT NULL
  UNION ALL
  SELECT 'signature', e.id, q.company_id, NULL, q.opportunity_id, e.event, COALESCE(q.number, 'Devis'), e.details, e.at
    FROM signature_events e JOIN quotes q ON q.id = e.quote_id
  UNION ALL
  SELECT 'document', d.id, d.company_id, NULL, NULL, d.doc_type, d.title, d.file_name, d.created_at
    FROM documents d WHERE d.company_id IS NOT NULL AND d.archived_at IS NULL;
`,
  },
  {
    version: 17,
    name: 'V2 Messagerie et Accueil : état des conversations (report, traitée)',
    // Lot 3a de la V2 : AJOUT UNIQUEMENT (nouvelle table). Une conversation est
    // identifiée par sa clé (« p<id> » pour une piste, « e<id> » pour une entreprise).
    sql: `
CREATE TABLE IF NOT EXISTS conversation_states (
  thread_key TEXT PRIMARY KEY,
  snoozed_until TEXT,
  done_at TEXT,
  done_inbox_ids TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
`,
  },
  {
    version: 19,
    name: 'V2 Sales Studio (lot 4) : étape courante, liste de préparation, conclusion, réglages d’offre, instantanés d’offre non modifiables',
    // AJOUTS UNIQUEMENT : colonnes NULL par défaut, une table nouvelle et son déclencheur.
    sql: `
ALTER TABLE sales_sessions ADD COLUMN current_step TEXT;
ALTER TABLE sales_sessions ADD COLUMN checklist_json TEXT;
ALTER TABLE sales_sessions ADD COLUMN conclusion_json TEXT;
ALTER TABLE sales_sessions ADD COLUMN completed_at TEXT;

ALTER TABLE sales_offer_configs ADD COLUMN settings_json TEXT;
ALTER TABLE sales_offer_configs ADD COLUMN updated_at TEXT;

CREATE TABLE IF NOT EXISTS sales_offer_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sales_sessions(id) ON DELETE CASCADE,
  config_id INTEGER,
  quote_id INTEGER,
  reason TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  snapshot_sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_sales_offer_snapshots_session ON sales_offer_snapshots(session_id);
CREATE TRIGGER IF NOT EXISTS sales_offer_snapshots_immutable BEFORE UPDATE ON sales_offer_snapshots
BEGIN
  SELECT RAISE(ABORT, 'Instantané d''offre enregistré : il n''est plus modifiable.');
END;
`,
  },
  {
    version: 20,
    name: 'V2 Projets : jalons, livrables, modèles enrichis, fin du minuteur',
    // Lot 6 de la V2 : AJOUTS UNIQUEMENT. Les projets, tâches et modèles
    // existants restent tels quels (nouvelles colonnes à NULL).
    sql: `
CREATE TABLE IF NOT EXISTS project_milestones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  position INTEGER NOT NULL DEFAULT 0,
  due_date TEXT,
  done_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_milestones_project ON project_milestones(project_id, position);

CREATE TABLE IF NOT EXISTS project_deliverables (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  status TEXT NOT NULL DEFAULT 'a_faire' CHECK (status IN ('a_faire','en_cours','livre')),
  note TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  delivered_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_deliverables_project ON project_deliverables(project_id, position);

ALTER TABLE activities ADD COLUMN milestone_id INTEGER REFERENCES project_milestones(id) ON DELETE SET NULL;

ALTER TABLE project_template_tasks ADD COLUMN estimate_minutes INTEGER;
ALTER TABLE project_template_tasks ADD COLUMN milestone TEXT;
ALTER TABLE project_template_tasks ADD COLUMN subtasks_json TEXT;

CREATE TABLE IF NOT EXISTS project_template_milestones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  template_id INTEGER NOT NULL REFERENCES project_templates(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  offset_days INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS project_template_deliverables (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  template_id INTEGER NOT NULL REFERENCES project_templates(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  position INTEGER NOT NULL DEFAULT 0
);

-- Minuteur : une saisie « minuteur » sans fin est en cours (un seul à la fois).
ALTER TABLE time_entries ADD COLUMN ended_at TEXT;
`,
  },
  {
    version: 22,
    name: 'V2 Sales Studio (lot 5) : présentation, versions de support et projections non modifiables',
    // AJOUTS UNIQUEMENT : colonnes NULL par défaut, tables nouvelles et déclencheurs d'immuabilité.
    sql: `
ALTER TABLE sales_decks ADD COLUMN accent TEXT;
ALTER TABLE sales_decks ADD COLUMN archived_at TEXT;

CREATE TABLE IF NOT EXISTS sales_deck_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  deck_id INTEGER NOT NULL REFERENCES sales_decks(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  content_json TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (deck_id, version)
);
CREATE TRIGGER IF NOT EXISTS sales_deck_versions_immutable BEFORE UPDATE ON sales_deck_versions
BEGIN
  SELECT RAISE(ABORT, 'Version de support présentée : elle n''est plus modifiable.');
END;

CREATE TABLE IF NOT EXISTS sales_projections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  deck_id INTEGER NOT NULL,
  deck_version_id INTEGER NOT NULL REFERENCES sales_deck_versions(id),
  session_id INTEGER REFERENCES sales_sessions(id) ON DELETE SET NULL,
  mode TEXT NOT NULL CHECK (mode IN ('deux_ecrans','un_ecran')),
  offer_json TEXT,
  current_index INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ended_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_sales_projections_session ON sales_projections(session_id);
CREATE INDEX IF NOT EXISTS idx_sales_projections_deck ON sales_projections(deck_id);
CREATE TRIGGER IF NOT EXISTS sales_projections_fixed BEFORE UPDATE OF deck_id, deck_version_id, mode, offer_json, started_at ON sales_projections
BEGIN
  SELECT RAISE(ABORT, 'Projection enregistrée : support, mode et offre ne sont plus modifiables.');
END;
CREATE TRIGGER IF NOT EXISTS sales_projections_closed BEFORE UPDATE ON sales_projections WHEN OLD.ended_at IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'Projection terminée : elle n''est plus modifiable.');
END;

CREATE TABLE IF NOT EXISTS sales_projection_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  projection_id INTEGER NOT NULL REFERENCES sales_projections(id),
  kind TEXT NOT NULL CHECK (kind IN ('diapositive','ecran_noir','mode','incident','reprise','fin')),
  slide_index INTEGER,
  slide_title TEXT,
  detail TEXT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_sales_projection_events ON sales_projection_events(projection_id, id);
CREATE TRIGGER IF NOT EXISTS sales_projection_events_no_update BEFORE UPDATE ON sales_projection_events
BEGIN
  SELECT RAISE(ABORT, 'Journal de projection : non modifiable.');
END;
CREATE TRIGGER IF NOT EXISTS sales_projection_events_no_delete BEFORE DELETE ON sales_projection_events
BEGIN
  SELECT RAISE(ABORT, 'Journal de projection : non supprimable.');
END;
`,
  },
  {
    version: 23,
    name: 'Campagnes : activité « Autre » choisie librement',
    // AJOUT UNIQUEMENT : colonne NULL par défaut (aucune donnée existante modifiée).
    sql: `
ALTER TABLE campaigns ADD COLUMN custom_segment TEXT;
`,
  },
  {
    version: 24,
    name: 'fiabilité des envois : dates de réception ISO, rebonds analysés, exclusions et confirmations d’adresses',
    sql: `
ALTER TABLE inbox_messages ADD COLUMN received_iso TEXT;
ALTER TABLE inbox_messages ADD COLUMN bounce_type TEXT;
ALTER TABLE inbox_messages ADD COLUMN smtp_status TEXT;
ALTER TABLE inbox_messages ADD COLUMN smtp_diagnostic TEXT;
ALTER TABLE inbox_messages ADD COLUMN bounce_recipient TEXT;
ALTER TABLE inbox_messages ADD COLUMN duplicate_of INTEGER;
CREATE INDEX IF NOT EXISTS idx_inbox_received_iso ON inbox_messages(received_iso);
CREATE INDEX IF NOT EXISTS idx_inbox_bounce_recipient ON inbox_messages(bounce_recipient);
CREATE TABLE IF NOT EXISTS email_suppressions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE CHECK (length(trim(email)) > 3),
  status TEXT NOT NULL CHECK (status IN ('exclue','quarantaine')),
  reason TEXT NOT NULL,
  smtp_status TEXT,
  evidence TEXT,
  source TEXT NOT NULL DEFAULT 'rebond',
  inbox_message_id INTEGER,
  candidate_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  released_at TEXT,
  release_reason TEXT
);
CREATE TABLE IF NOT EXISTS email_confirmations (
  email TEXT PRIMARY KEY CHECK (length(trim(email)) > 3),
  candidate_id INTEGER,
  source TEXT NOT NULL CHECK (length(trim(source)) > 0),
  confirmed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
`,
  },
  {
    version: 25,
    name: 'suivi manuel de la prospection LinkedIn (actions datées par prospect)',
    sql: `
CREATE TABLE IF NOT EXISTS linkedin_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_id INTEGER NOT NULL REFERENCES prospect_candidates(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('invitation','acceptation','message_envoye','message_recu','relance','rdv','client')),
  at TEXT NOT NULL,
  sentiment TEXT CHECK (sentiment IN ('positive','negative','neutre')),
  due_at TEXT,
  done_at TEXT,
  amount_cents INTEGER CHECK (amount_cents IS NULL OR amount_cents >= 0),
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_linkedin_events_candidate ON linkedin_events(candidate_id, at);
CREATE INDEX IF NOT EXISTS idx_linkedin_events_kind ON linkedin_events(kind, at);
CREATE UNIQUE INDEX IF NOT EXISTS ux_linkedin_events_once ON linkedin_events(candidate_id, kind) WHERE kind IN ('invitation','acceptation','client');
`,
  },
  {
    version: 26,
    name: 'LinkedIn : qualification commerciale, interruption des relances, suivi manuel des publications',
    sql: `
CREATE TABLE IF NOT EXISTS linkedin_prospects (
  candidate_id INTEGER PRIMARY KEY REFERENCES prospect_candidates(id) ON DELETE CASCADE,
  need_at TEXT,
  problem TEXT,
  channel TEXT,
  objection TEXT,
  next_action TEXT,
  notes TEXT,
  followups_stopped_at TEXT,
  stop_event_id INTEGER,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS linkedin_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  published_on TEXT NOT NULL,
  subject TEXT NOT NULL,
  url TEXT,
  format TEXT NOT NULL DEFAULT 'texte' CHECK (format IN ('texte','image','carrousel','video','article','sondage','autre')),
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS linkedin_post_metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL REFERENCES linkedin_posts(id) ON DELETE CASCADE,
  checkpoint TEXT NOT NULL CHECK (checkpoint IN ('J+1','J+3','J+7','autre')),
  measured_on TEXT NOT NULL,
  impressions INTEGER CHECK (impressions IS NULL OR impressions >= 0),
  reactions INTEGER CHECK (reactions IS NULL OR reactions >= 0),
  comments INTEGER CHECK (comments IS NULL OR comments >= 0),
  reposts INTEGER CHECK (reposts IS NULL OR reposts >= 0),
  inbound_contacts INTEGER CHECK (inbound_contacts IS NULL OR inbound_contacts >= 0),
  rdv INTEGER CHECK (rdv IS NULL OR rdv >= 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_linkedin_posts_date ON linkedin_posts(published_on);
CREATE INDEX IF NOT EXISTS idx_linkedin_post_metrics_post ON linkedin_post_metrics(post_id, measured_on);
INSERT OR IGNORE INTO linkedin_prospects (candidate_id, followups_stopped_at, stop_event_id)
  SELECT e.candidate_id, e.at, e.id FROM linkedin_events e
   WHERE e.kind = 'message_recu' AND e.sentiment = 'negative'
     AND e.id = (SELECT x.id FROM linkedin_events x WHERE x.candidate_id = e.candidate_id AND x.kind = 'message_recu' ORDER BY x.at DESC, x.id DESC LIMIT 1)
     AND NOT EXISTS (SELECT 1 FROM linkedin_events y WHERE y.candidate_id = e.candidate_id AND y.kind IN ('rdv','client'));
`,
  },
];

/** Migrations en attente (pour sauvegarder la base avant de les appliquer). */
export async function pendingMigrations(db: Db): Promise<{ current: number; target: number; pending: number }> {
  await db.batch(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY, name TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`);
  const row = await db.get<{ v: number }>('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations');
  const current = row?.v ?? 0;
  const target = migrations[migrations.length - 1].version;
  return { current, target, pending: migrations.filter((m) => m.version > current).length };
}

export async function migrate(db: Db): Promise<number> {
  await db.batch(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY, name TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`);
  const row = await db.get<{ v: number }>('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations');
  const current = row?.v ?? 0;
  for (const m of migrations) {
    if (m.version <= current) continue;
    await db.tx(async (t) => {
      await t.batch(m.sql);
      await t.run('INSERT INTO schema_migrations (version, name) VALUES (?, ?)', [m.version, m.name]);
    });
  }
  return migrations[migrations.length - 1].version;
}

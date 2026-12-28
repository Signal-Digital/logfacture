/**
 * Relances de paiement préparées (V2, AC-FAC-06) : pour chaque facture émise,
 * échue et non soldée, un texte de relance est préparé depuis les modèles
 * d'email existants (« Relances de paiement »), sans IA. Rien n'est envoyé :
 * la personne relit, puis copie le texte ou l'ouvre dans sa messagerie ;
 * seul ce geste est journalisé (`recordReminder`, moteur existant).
 *
 * Lecture seule sur la facturation : aucune facture n'est modifiée.
 */
import type { Db } from '@/lib/db';
import { getAllSettings, sellerDisplayName, type AllSettings } from '@/domain/settings';
import { getEmailTemplate, mergeTemplate, unresolvedFields } from '@/domain/emails';
import { getInvoice, listInvoices, listReminders, type ReminderLevel } from '@/domain/invoices';
import { contactFullName } from '@/domain/companies';
import { formatDate, formatEuro, today } from '@/lib/format';

export const REMINDER_LABEL: Record<ReminderLevel, string> = {
  avant_echeance: 'Rappel avant échéance',
  relance_1: 'Première relance',
  relance_finale: 'Relance finale',
};

export const REMINDER_TEMPLATE: Record<ReminderLevel, string> = {
  avant_echeance: 'relance_avant_echeance',
  relance_1: 'relance_paiement_1',
  relance_finale: 'relance_paiement_finale',
};

export interface ReminderCandidate {
  invoice_id: number;
  number: string;
  company_id: number;
  company_name: string;
  due_date: string;
  due_cents: number;
  days_late: number;
  level: ReminderLevel;
  reminders_done: number;
  last_reminder_at: string | null;
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/** Niveau suggéré pour une facture échue : première relance, puis relance finale. */
function levelFor(done: { level: string }[]): ReminderLevel {
  return done.some((r) => r.level === 'relance_1') ? 'relance_finale' : 'relance_1';
}

/**
 * Factures à relancer : émises (ou partiellement payées), échues, avec un
 * reste dû positif. Jamais un brouillon, un avoir, une facture payée ou annulée.
 */
export async function reminderCandidates(db: Db, asOf = today()): Promise<ReminderCandidate[]> {
  const rows = (await listInvoices(db, {})).filter(
    (i) => i.kind !== 'avoir' && (i.status === 'emise' || i.status === 'partiellement_payee') && i.due_cents > 0 && !!i.due_date && i.due_date < asOf,
  );
  const out: ReminderCandidate[] = [];
  for (const i of rows) {
    const done = await listReminders(db, i.id);
    out.push({
      invoice_id: i.id, number: i.number!, company_id: i.company_id, company_name: i.company_name, due_date: i.due_date!, due_cents: i.due_cents,
      days_late: daysBetween(i.due_date!, asOf), level: levelFor(done), reminders_done: done.length, last_reminder_at: done[0]?.created_at ?? null,
    });
  }
  return out.sort((a, b) => b.days_late - a.days_late);
}

export interface PreparedReminder {
  invoice_id: number;
  level: ReminderLevel;
  template_key: string;
  template_name: string;
  to: string;
  subject: string;
  body: string;
  /** Champs du modèle restés vides (à compléter avant l'envoi). */
  missing: string[];
}

function values(s: AllSettings, ctx: { company: string; contact: { first_name: string | null; last_name: string | null } | null; number: string; title: string; date: string | null; due: string | null; ttc: number; remaining: number }): Record<string, string> {
  return {
    'client.nom': ctx.company,
    'contact.prenom': ctx.contact?.first_name || (ctx.contact ? '' : 'Madame, Monsieur'),
    'contact.nom': ctx.contact?.last_name ?? '',
    'contact.nom_complet': contactFullName(ctx.contact as never),
    'document.numero': ctx.number,
    'document.objet': ctx.title,
    'document.date': formatDate(ctx.date),
    'document.date_echeance': formatDate(ctx.due),
    'totaux.total_ttc': formatEuro(ctx.ttc),
    'totaux.reste_du': formatEuro(ctx.remaining),
    'entreprise.nom': s.company.trade_name,
    'entreprise.dirigeant': s.company.manager,
    'entreprise.denomination': sellerDisplayName(s.company),
    'paiement.iban': s.payment.iban,
    'paiement.bic': s.payment.bic,
    signature: s.email.signature,
  };
}

/**
 * Prépare le texte de relance d'une facture échue (null si la facture n'est
 * pas à relancer). Aucun envoi, aucune écriture.
 */
export async function prepareReminder(db: Db, invoiceId: number, asOf = today()): Promise<PreparedReminder | null> {
  const inv = await getInvoice(db, invoiceId);
  if (!inv || inv.kind === 'avoir' || !(inv.status === 'emise' || inv.status === 'partiellement_payee')) return null;
  if (inv.balance.due_cents <= 0 || !inv.due_date || inv.due_date >= asOf) return null;
  const level = levelFor(await listReminders(db, invoiceId));
  const key = REMINDER_TEMPLATE[level];
  const tpl = await getEmailTemplate(db, key);
  if (!tpl) return null;
  const s = await getAllSettings(db);
  const company = await db.get<{ name: string; email: string | null }>('SELECT name, email FROM companies WHERE id = ?', [inv.company_id]);
  // Mêmes valeurs que la préparation existante depuis la fiche facture (EmailComposer) : adressée à l'entreprise.
  const v = values(s, {
    company: company?.name ?? inv.company_name, contact: null, number: inv.number ?? '', title: inv.title, date: inv.issue_date, due: inv.due_date,
    ttc: inv.total_ttc_cents, remaining: inv.balance.due_cents,
  });
  const subject = mergeTemplate(tpl.subject, v);
  const body = mergeTemplate(tpl.body, v);
  return {
    invoice_id: invoiceId, level, template_key: key, template_name: tpl.name, to: company?.email || '',
    subject, body, missing: unresolvedFields(subject + body),
  };
}

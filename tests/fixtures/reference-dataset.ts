/**
 * Jeu de données de référence de Signal Desk 2.0 (lot 0) — ENTIÈREMENT FICTIF.
 *
 * Noms marqués « Exemple », SIREN fictifs (9000000xx / 99999999x), domaines
 * en .exemple ou exemple-*.fr : aucune entreprise, personne ni donnée réelle,
 * aucune copie de la base de production. Il sert aux tests unitaires
 * (tests/reference-dataset.test.ts) et aux parcours Playwright (e2e/), où il
 * est importé tel quel dans le navigateur par le serveur de développement.
 *
 * Il passe uniquement par les fonctions métier existantes : rien n'est écrit
 * « à la main » dans les tables de facturation.
 */
import type { Db } from '@/lib/db';
import { patchSetting } from '@/domain/settings';
import { createCompany } from '@/domain/companies';
import { createQuote, finalizeQuote, acceptQuote } from '@/domain/quotes';
import { createInvoiceFromQuote, issueInvoice, addPayment } from '@/domain/invoices';
import type { DocLine } from '@/domain/docCommon';
import { seedPilot } from './pilot';

const line = (designation: string, price: number, qty = 1000): DocLine => ({
  kind: 'item', designation, quantity_milli: qty, unit_price_cents: price, discount_type: 'none', discount_value: 0, vat_rate_bp: 2000, unit: 'forfait',
});

export interface ReferenceDataset {
  companies: { boulangerie: number; plombier: number; cabinet: number };
  /** Devis accepté, prêt à facturer (parcours devis → facture → paiement). */
  quoteAccepted: number;
  /** Devis envoyé, en attente de réponse. */
  quoteSent: number;
  /** Facture émise et partiellement payée. */
  invoicePartial: number;
  pilot: { direct: number; partner: number; ids: Record<string, number> };
}

/** Paramètres administratifs fictifs (nécessaires pour émettre devis et factures). */
export async function seedReferenceSettings(db: Db): Promise<void> {
  await patchSetting(db, 'company', {
    trade_name: 'Signal Digital (exemple)', manager: 'Gérant Exemple', email: 'contact@signal-digital.exemple',
    address_line1: '1 rue de l’Exemple', postal_code: '21000', city: 'Dijon', vat_number: 'FR00999999990',
  });
  await patchSetting(db, 'vat', { regime: 'reel_simplifie' });
  await patchSetting(db, 'payment', { iban: 'FR76 0000 0000 0000 0000 0000 000', bic: 'EXEMFRPP' });
}

export async function seedReferenceDataset(db: Db): Promise<ReferenceDataset> {
  await seedReferenceSettings(db);
  const boulangerie = await createCompany(db, {
    name: 'Exemple Boulangerie du Port', kind: 'client', address_line1: '2 quai de l’Exemple', postal_code: '21000', city: 'Dijon',
    email: 'contact@boulangerie-du-port.exemple', phone: '03 80 99 00 01', siren: '999999991',
  });
  const plombier = await createCompany(db, {
    name: 'Exemple Plomberie Durand', kind: 'prospect', address_line1: '5 rue Fictive', postal_code: '71100', city: 'Chalon-sur-Saône',
    email: 'contact@plomberie-durand.exemple', phone: '03 85 99 00 02', siren: '999999992',
  });
  const cabinet = await createCompany(db, {
    name: 'Exemple Cabinet Lemoine', kind: 'client', address_line1: '9 avenue Imaginaire', postal_code: '89000', city: 'Auxerre',
    email: 'contact@cabinet-lemoine.exemple', phone: '03 86 99 00 03', siren: '999999993',
  });

  const quoteAccepted = await createQuote(db, { company_id: boulangerie, title: 'Site vitrine (exemple)', lines: [line('Création du site vitrine', 150000), line('Référencement local', 35000)] });
  await finalizeQuote(db, quoteAccepted);
  await acceptQuote(db, quoteAccepted, { via: 'manuel', note: 'Accord fictif (jeu de référence)' });

  const quoteSent = await createQuote(db, { company_id: plombier, title: 'Refonte et SEO local (exemple)', lines: [line('Refonte du site', 180000)] });
  await finalizeQuote(db, quoteSent);

  const quoteCabinet = await createQuote(db, { company_id: cabinet, title: 'Maintenance annuelle (exemple)', lines: [line('Maintenance et sauvegardes', 60000)] });
  await finalizeQuote(db, quoteCabinet);
  await acceptQuote(db, quoteCabinet, { via: 'manuel', note: 'Accord fictif (jeu de référence)' });
  const invoicePartial = await createInvoiceFromQuote(db, quoteCabinet, 'totale');
  const snap = await issueInvoice(db, invoicePartial);
  await addPayment(db, invoicePartial, { amount_cents: 20000, paid_at: snap.issue_date, method: 'virement', reference: 'VIR-EXEMPLE-1' });

  const pilot = await seedPilot(db);
  return { companies: { boulangerie, plombier, cabinet }, quoteAccepted, quoteSent, invoicePartial, pilot };
}

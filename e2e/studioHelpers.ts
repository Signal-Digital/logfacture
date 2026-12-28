/** Lot 4 : opportunité fictive créée dans la page par les fonctions métier. */
import type { Page } from '@playwright/test';
import { inPage } from './helpers';

export async function createStudioOpportunity(page: Page): Promise<number> {
  return inPage<number>(page, `
    const { createCompany, createContact } = await import('/src/domain/companies.ts');
    const { createOpportunity } = await import('/src/domain/pipeline.ts');
    const company = await createCompany(ctx.db, { name: 'Exemple Toitures Valet', kind: 'prospect', address_line1: '4 rue Imaginaire', postal_code: '71100', city: 'Chalon-sur-Saône', email: 'contact@toitures-valet.invalid', siren: '999999995' });
    const contact = await createContact(ctx.db, { company_id: company, first_name: 'Jeanne', last_name: 'Exemple', job_title: 'Gérante', email: 'jeanne@toitures-valet.invalid' });
    return createOpportunity(ctx.db, { company_id: company, contact_id: contact, title: 'Site vitrine (exemple)' });
  `);
}

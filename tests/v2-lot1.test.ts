/** Lot 1 V2 — données de démonstration (.invalid, refus sur base non vide) et objectifs. */
import { describe, expect, it, vi } from 'vitest';
import { newCtx } from './helpers';
import { isDatabaseEmpty, loadDemoData, toInvalidEmail, toInvalidUrl } from '@/domain/v2/demo';
import { actualFor, listObjectives, periodBounds, periodLabel, saveObjective } from '@/domain/v2/objectives';
import { createCompany } from '@/domain/companies';
import { PILOT_NOW } from '@/domain/v2/demoPilot';
import { legacyTarget, legacySettingsSection, moduleOf, activeTab, MODULES } from '@/ui/shell/modules';
import { searchSettings } from '@/ui/shell/settingsSections';

describe('données de démonstration', () => {
  it('réécrit toute adresse en .invalid', () => {
    expect(toInvalidEmail('contact@exemple-digital.fr')).toBe('contact@exemple-digital.invalid');
    expect(toInvalidEmail('exemple.piscines@orange.fr')).toBe('exemple.piscines@orange.invalid');
    expect(toInvalidEmail('a@b.invalid')).toBe('a@b.invalid');
    expect(toInvalidUrl('https://charpente-exemple.fr/')).toBe('https://charpente-exemple.invalid/');
  });

  it('refusée hors développement et sur une base contenant déjà des données', async () => {
    const ctx = await newCtx();
    await expect(loadDemoData(ctx.db, { allowed: false })).rejects.toThrow(/développement/);
    await createCompany(ctx.db, { name: 'Déjà là', kind: 'client' });
    expect(await isDatabaseEmpty(ctx.db)).toBe(false);
    await expect(loadDemoData(ctx.db, { allowed: true })).rejects.toThrow(/déjà des données/);
    expect((await ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM companies'))!.n).toBe(1);
  });

  it('chargée sur base vide : uniquement des adresses .invalid, aucun envoi réel', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(PILOT_NOW));
    const ctx = await newCtx();
    const r = await loadDemoData(ctx.db, { allowed: true });
    vi.useRealTimers();
    expect(r.companies).toBeGreaterThanOrEqual(3);
    expect(r.candidates).toBeGreaterThan(10);
    const emails = [
      ...(await ctx.db.all<{ e: string }>('SELECT email AS e FROM companies WHERE email IS NOT NULL')),
      ...(await ctx.db.all<{ e: string }>('SELECT email AS e FROM prospect_candidates WHERE email IS NOT NULL')),
      ...(await ctx.db.all<{ e: string }>('SELECT email AS e FROM contacts WHERE email IS NOT NULL')),
      ...(await ctx.db.all<{ e: string }>('SELECT recipient AS e FROM outreach_drafts WHERE recipient IS NOT NULL')),
      ...(await ctx.db.all<{ e: string }>("SELECT value AS e FROM prospecting_optout WHERE kind = 'email'")),
    ].map((x) => x.e);
    expect(emails.length).toBeGreaterThan(10);
    for (const e of emails) expect(e).toMatch(/@[^@]+\.invalid$/);
    for (const w of await ctx.db.all<{ w: string }>('SELECT website AS w FROM prospect_candidates WHERE website IS NOT NULL')) expect(new URL(w.w).hostname).toMatch(/\.invalid$/);
    const company = JSON.parse((await ctx.db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'company'"))!.value);
    expect(company.email).toMatch(/\.invalid$/);
  });
});

describe('objectifs', () => {
  it('bornes et libellés de période', () => {
    expect(periodBounds('mois', '2026-12-15')).toEqual({ start: '2026-12-01', end: '2027-01-01' });
    expect(periodBounds('trimestre', '2026-11-01')).toEqual({ start: '2026-10-01', end: '2027-01-01' });
    expect(periodBounds('annee', '2026-05-01')).toEqual({ start: '2026-01-01', end: '2027-01-01' });
    expect(periodLabel('trimestre', '2026-11-01')).toBe('T4 2026');
  });

  it('réalisé calculé sur les données (CA signé, encaissé) ; cible unique par période et indicateur', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(PILOT_NOW));
    const ctx = await newCtx();
    await loadDemoData(ctx.db, { allowed: true });
    // SQLite date l'acceptation avec l'horloge réelle, pas l'horloge simulée du test.
    await ctx.db.run("UPDATE quotes SET accepted_at = ? WHERE accepted_at IS NOT NULL", [new Date(PILOT_NOW).toISOString()]);
    const month = (await ctx.db.get<{ m: string }>("SELECT substr(accepted_at, 1, 7) AS m FROM quotes WHERE status = 'accepte' LIMIT 1"))!.m;
    const signed = (await ctx.db.get<{ v: number }>("SELECT SUM(total_ht_cents) AS v FROM quotes WHERE status = 'accepte'"))!.v;
    expect(await actualFor(ctx.db, 'ca_signe', 'mois', `${month}-01`)).toBe(signed);
    expect(await actualFor(ctx.db, 'ca_encaisse', 'mois', `${month}-01`)).toBe(20000);
    await saveObjective(ctx.db, { period_kind: 'mois', period_start: `${month}-10`, metric: 'ca_signe', target: 400000 });
    await saveObjective(ctx.db, { period_kind: 'mois', period_start: `${month}-01`, metric: 'ca_signe', target: 500000 });
    const list = await listObjectives(ctx.db);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ target: 500000, actual: signed });
    await expect(saveObjective(ctx.db, { period_kind: 'mois', period_start: `${month}-01`, metric: 'rdv', target: 0 })).rejects.toThrow();
    vi.useRealTimers();
  });
});

describe('navigation V2', () => {
  it('10 modules, raccourcis 1 à 9 et virgule', () => {
    expect(MODULES.map((m) => m.key)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', ',']);
  });
  it('anciennes adresses → nouvelles', () => {
    expect(legacyTarget('/devis/12', '?x=1')).toBe('/facturation/devis/12?x=1');
    expect(legacyTarget('/agent', '?onglet=appels')).toBe('/messagerie/appels');
    expect(legacyTarget('/agent/prospects/4', '')).toBe('/prospection/pistes/4');
    expect(legacyTarget('/contacts', '')).toBe('/clients?onglet=contacts');
    expect(legacyTarget('/documents', '?document=3')).toBe('/parametres/documents?document=3&vue=documents');
    expect(legacySettingsSection('tva')).toBe('facturation');
    expect(legacySettingsSection('securite')).toBeNull();
  });
  it('module et sous-vue actifs', () => {
    const m = moduleOf('/facturation/factures/3')!;
    expect(m.id).toBe('facturation');
    expect(activeTab(m, '/facturation/factures/3')?.label).toBe('Factures');
    expect(activeTab(moduleOf('/finances/rapports')!, '/finances/rapports')?.label).toBe('Synthèse');
    expect(activeTab(moduleOf('/finances/tresorerie')!, '/finances/tresorerie')?.label).toBe('Trésorerie');
  });
  it('recherche des réglages', () => {
    expect(searchSettings('tva').map((s) => s.id)).toEqual(['facturation']);
    expect(searchSettings('thème').map((s) => s.id)).toEqual(['apparence']);
  });
});

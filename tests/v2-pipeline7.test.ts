/** Pipeline en 7 étapes validées : regroupement à l'affichage, aucune donnée modifiée. */
import { describe, expect, it } from 'vitest';
import { newCtx } from './helpers';
import { createCompany } from '@/domain/companies';
import { listStages } from '@/domain/pipeline';
import { STAGE_GROUPS, buildBoard, createDeal, groupTarget, listDeals, moveDeal, stageGroup } from '@/domain/v2/opportunities';

describe('7 étapes d’affaire (FUNCTIONAL_ARCHITECTURE § 3.2)', () => {
  it('chaque étape 0.13 a un groupe ; correspondance attendue', async () => {
    const { db } = await newCtx();
    const map = Object.fromEntries((await listStages(db)).map((s) => [s.name, stageGroup(s)]));
    expect(map).toEqual({
      'Nouveau prospect': 'a_qualifier', 'À qualifier': 'a_qualifier', 'À contacter': 'a_qualifier',
      'Contact établi': 'contact', 'À recontacter': 'contact',
      'Audit gratuit proposé': 'rdv', 'Rendez-vous prévu': 'rdv',
      'Proposition commerciale envoyée': 'besoin',
      'Devis envoyé': 'offre', 'Négociation': 'negociation',
      'Client gagné': 'gagnee', 'Perdu': 'perdue',
    });
    expect(STAGE_GROUPS.filter((g) => g.key !== 'a_qualifier').map((g) => g.label)).toEqual(['Contact établi', 'RDV planifié', 'Besoin qualifié', 'Offre envoyée', 'Négociation', 'Gagnée', 'Perdue']);
  });

  it('le tableau a 5 colonnes ouvertes ; les affaires restent à leur étape enregistrée ; aucune étape n’est modifiée', async () => {
    const { db } = await newCtx();
    const before = JSON.stringify(await db.all('SELECT * FROM pipeline_stages ORDER BY id'));
    const stages = await listStages(db);
    const id = (n: string) => stages.find((s) => s.name === n)!.id;
    const c = await createCompany(db, { name: 'Exemple Pipeline', kind: 'prospect', email: 'contact@pipeline.invalid' } as any);
    const a = await createDeal(db, { company_id: c, title: 'A', amount_cents: 100000, stage_id: id('Audit gratuit proposé') });
    await createDeal(db, { company_id: c, title: 'B', amount_cents: 200000, stage_id: id('Rendez-vous prévu') });
    let board = buildBoard(stages, await listDeals(db));
    expect(board.map((x) => x.label)).toEqual(['Contact établi', 'RDV planifié', 'Besoin qualifié', 'Offre envoyée', 'Négociation']);
    const rdv = board.find((x) => x.group === 'rdv')!;
    expect(rdv.deals.map((d) => d.title).sort()).toEqual(['A', 'B']);
    expect(rdv.deals.find((d) => d.title === 'A')!.stage_probability).toBe(30); // probabilité de l'étape enregistrée, inchangée
    // Une affaire 0.13 « À contacter » fait apparaître « À qualifier ».
    await createDeal(db, { company_id: c, title: 'C', amount_cents: null, stage_id: id('À contacter') });
    board = buildBoard(stages, await listDeals(db));
    expect(board[0].label).toBe('À qualifier');
    // Déplacer vers « Offre envoyée » = étape existante « Devis envoyé ».
    expect(groupTarget(stages, 'offre')!.name).toBe('Devis envoyé');
    await moveDeal(db, a, groupTarget(stages, 'offre')!.id);
    expect((await db.get<{ name: string }>('SELECT s.name FROM opportunities o JOIN pipeline_stages s ON s.id = o.stage_id WHERE o.id = ?', [a]))!.name).toBe('Devis envoyé');
    expect(JSON.stringify(await db.all('SELECT * FROM pipeline_stages ORDER BY id'))).toBe(before);
  });
});

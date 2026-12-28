/** Messagerie V2 — modèles de réponse et signature : pré-remplissage seulement, aucune IA, aucun envoi. */
import { describe, expect, it } from 'vitest';
import { newCtx } from './helpers';
import { patchSetting } from '@/domain/settings';
import { emailSignature, fillTemplate, listMessageTemplates, removeMessageTemplate, restoreDefaultTemplates, saveMessageTemplate } from '@/domain/v2/messageTemplates';

describe('modèles de réponse', () => {
  it('5 modèles fournis ; ajout, modification, retrait, rétablissement sans toucher aux modèles personnels', async () => {
    const { db } = await newCtx();
    expect((await listMessageTemplates(db)).map((t) => t.name)).toHaveLength(5);
    const id = await saveMessageTemplate(db, { name: 'Perso', subject: 'Re : {sujet}', body: 'Bonjour {prenom},\n\nTexte.\n\n{signature}' });
    await saveMessageTemplate(db, { id, name: 'Perso modifié', subject: '', body: 'X' });
    await removeMessageTemplate(db, 'opposition');
    expect((await listMessageTemplates(db)).map((t) => t.name)).not.toContain('Accuser réception d’une opposition');
    await restoreDefaultTemplates(db);
    const names = (await listMessageTemplates(db)).map((t) => t.name);
    expect(names).toContain('Accuser réception d’une opposition');
    expect(names).toContain('Perso modifié');
    expect(names).toHaveLength(6);
  });
  it('refuse une variable inconnue ou un modèle vide', async () => {
    const { db } = await newCtx();
    await expect(saveMessageTemplate(db, { name: 'X', subject: '', body: 'Bonjour {nom}' })).rejects.toThrow(/Variable inconnue : \{nom\}/);
    await expect(saveMessageTemplate(db, { name: ' ', subject: '', body: 'x' })).rejects.toThrow(/nom du modèle/);
  });
  it('remplit les variables ; une variable sans valeur ne laisse jamais « {…} »', async () => {
    const { db } = await newCtx();
    await patchSetting(db, 'email', { signature: 'G. Z.\nSignal Digital' });
    const t = (await listMessageTemplates(db)).find((x) => x.id === 'remerciement-rdv')!;
    const ctx = { contact: 'Paul Exemple', entreprise: 'Exemple SARL', sujet: 'RE: Votre site', signature: await emailSignature(db) };
    expect(fillTemplate(t.subject, ctx)).toBe('Re : Votre site');
    const body = fillTemplate(t.body, ctx);
    expect(body.startsWith('Bonjour Paul,')).toBe(true);
    expect(body).toContain('pour Exemple SARL');
    expect(body.endsWith('G. Z.\nSignal Digital')).toBe(true);
    const empty = fillTemplate(t.body, {});
    expect(empty).not.toMatch(/\{\w+\}/);
    expect(empty.startsWith('Bonjour,')).toBe(true);
  });
});

/**
 * Modèles de réponse et signature de la Messagerie (S-30).
 * Un modèle ne fait que PRÉ-REMPLIR l'éditeur : l'envoi reste explicite et
 * passe par le garde-fou d'envoi (validateur, opposition, suspension).
 * Aucun appel IA, aucune donnée transmise.
 */
import type { Db } from '@/lib/db';
import { BusinessError } from '@/domain/context';
import { getSetting, setSetting } from '../settings';
import { DEFAULT_MESSAGE_TEMPLATES, type MessageTemplateData } from './messageTemplateDefaults';

export type MessageTemplate = MessageTemplateData;
export const TEMPLATE_VARS = ['prenom', 'contact', 'entreprise', 'sujet', 'signature'] as const;

export async function listMessageTemplates(db: Db): Promise<MessageTemplate[]> {
  return getSetting(db, 'message_templates');
}

function check(t: Pick<MessageTemplate, 'name' | 'body' | 'subject'>) {
  if (!t.name.trim()) throw new BusinessError('Le nom du modèle est obligatoire.');
  if (!t.body.trim()) throw new BusinessError('Le texte du modèle est obligatoire.');
  if (t.name.length > 80 || t.subject.length > 200 || t.body.length > 5000) throw new BusinessError('Modèle trop long.');
  const unknown = [...`${t.subject} ${t.body}`.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((v) => !(TEMPLATE_VARS as readonly string[]).includes(v));
  if (unknown.length) throw new BusinessError(`Variable inconnue : {${unknown[0]}}. Variables possibles : ${TEMPLATE_VARS.map((v) => `{${v}}`).join(', ')}.`);
}

export async function saveMessageTemplate(db: Db, t: { id?: string; name: string; subject: string; body: string }): Promise<string> {
  check(t);
  const all = await listMessageTemplates(db);
  const id = t.id ?? `perso-${Date.now().toString(36)}`;
  const i = all.findIndex((x) => x.id === id);
  const next = { id, name: t.name.trim(), subject: t.subject.trim(), body: t.body, builtin: i >= 0 ? all[i].builtin : undefined };
  if (i >= 0) all[i] = next; else all.push(next);
  await setSetting(db, 'message_templates', all);
  return id;
}

/** Retire un modèle de la liste (sur confirmation dans l'interface) ; les modèles fournis peuvent être rétablis. */
export async function removeMessageTemplate(db: Db, id: string): Promise<void> {
  await setSetting(db, 'message_templates', (await listMessageTemplates(db)).filter((x) => x.id !== id));
}

/** Rétablit les modèles fournis manquants ou modifiés, sans toucher aux modèles personnels. */
export async function restoreDefaultTemplates(db: Db): Promise<void> {
  const perso = (await listMessageTemplates(db)).filter((x) => !x.builtin);
  await setSetting(db, 'message_templates', [...structuredClone(DEFAULT_MESSAGE_TEMPLATES), ...perso]);
}

export interface TemplateContext { contact?: string | null; entreprise?: string | null; sujet?: string | null; signature?: string | null }

/** Remplit un modèle ; une variable sans valeur est retirée proprement (jamais de « {prenom} » envoyé). */
export function fillTemplate(text: string, c: TemplateContext): string {
  const prenom = (c.contact ?? '').trim().split(/\s+/)[0] ?? '';
  const v: Record<string, string> = {
    prenom, contact: (c.contact ?? '').trim(), entreprise: (c.entreprise ?? '').trim(),
    sujet: (c.sujet ?? '').replace(/^(re|tr|fwd?)\s*:\s*/i, '').trim(), signature: (c.signature ?? '').trim(),
  };
  return text
    .replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '')
    .replace(/Bonjour ,/g, 'Bonjour,')
    .replace(/ pour \./g, '.')
    .replace(/Re : $/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd();
}

export async function emailSignature(db: Db): Promise<string> {
  return (await getSetting(db, 'email')).signature ?? '';
}

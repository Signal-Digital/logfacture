/**
 * Suivi manuel des publications LinkedIn : vous saisissez la publication puis des
 * relevés (J+1, J+3, J+7) qui s'ajoutent sans jamais écraser les précédents.
 * Aucune API, aucun scraping. Contacts entrants et rendez-vous sont saisis par vous :
 * aucune attribution commerciale n'est déduite.
 */
import type { Db } from '@/lib/db';
import { BusinessError } from '../context';
import { logEvent } from '../audit';
import { localStamp, periodRange, type StatPeriod } from './linkedin';

export type PostFormat = 'texte' | 'image' | 'carrousel' | 'video' | 'article' | 'sondage' | 'autre';
export const POST_FORMATS: Record<PostFormat, string> = {
  texte: 'Texte', image: 'Image', carrousel: 'Carrousel', video: 'Vidéo', article: 'Article', sondage: 'Sondage', autre: 'Autre',
};
export type Checkpoint = 'J+1' | 'J+3' | 'J+7' | 'autre';
export const CHECKPOINTS: Checkpoint[] = ['J+1', 'J+3', 'J+7', 'autre'];
export const METRIC_FIELDS = ['impressions', 'reactions', 'comments', 'reposts', 'inbound_contacts', 'rdv'] as const;
export type MetricField = (typeof METRIC_FIELDS)[number];
export const METRIC_LABELS: Record<MetricField, string> = {
  impressions: 'Impressions', reactions: 'Réactions', comments: 'Commentaires', reposts: 'Republications', inbound_contacts: 'Contacts entrants', rdv: 'Rendez-vous générés',
};

export interface PostMetrics extends Record<MetricField, number | null> {
  id: number;
  post_id: number;
  checkpoint: Checkpoint;
  measured_on: string;
}

export interface Post {
  id: number;
  published_on: string;
  subject: string;
  url: string | null;
  format: PostFormat;
  note: string | null;
  metrics: PostMetrics[];
  /** Dernier relevé (le plus récent) : valeurs affichées et cumulées. */
  latest: PostMetrics | null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function checkUrl(raw: string | null | undefined): string | null {
  const u = raw?.trim();
  if (!u) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`);
  } catch {
    throw new BusinessError('Lien LinkedIn invalide.');
  }
  if (!/(^|\.)linkedin\.com$/i.test(url.hostname)) throw new BusinessError('Le lien doit pointer vers linkedin.com.');
  url.search = '';
  url.hash = '';
  return url.toString();
}

export async function addPost(db: Db, p: { published_on: string; subject: string; url?: string | null; format?: PostFormat; note?: string | null }): Promise<number> {
  if (!DAY.test(p.published_on)) throw new BusinessError('Date de publication invalide.');
  if (p.published_on > localStamp().slice(0, 10)) throw new BusinessError('La date de publication ne peut pas être dans le futur.');
  const subject = p.subject.trim();
  if (subject.length < 2) throw new BusinessError('Indiquez le sujet de la publication.');
  const format = p.format ?? 'texte';
  if (!POST_FORMATS[format]) throw new BusinessError('Format inconnu.');
  const url = checkUrl(p.url);
  if (url && (await db.get('SELECT 1 FROM linkedin_posts WHERE url = ?', [url]))) throw new BusinessError('Cette publication est déjà enregistrée.');
  const id = (await db.run('INSERT INTO linkedin_posts (published_on, subject, url, format, note) VALUES (?, ?, ?, ?, ?)',
    [p.published_on, subject.slice(0, 300), url, format, p.note?.trim().slice(0, 2000) || null])).lastInsertId as number;
  await logEvent(db, { entity: 'prospection', action: 'linkedin_publication_creation', details: { post_id: id }, summary: `Publication LinkedIn enregistrée : ${subject.slice(0, 120)}` });
  return id;
}

/** Supprime une publication saisie par erreur (et ses relevés), après confirmation. */
export async function deletePost(db: Db, id: number): Promise<void> {
  const p = await db.get<{ subject: string }>('SELECT subject FROM linkedin_posts WHERE id = ?', [id]);
  if (!p) return;
  await db.run('DELETE FROM linkedin_posts WHERE id = ?', [id]);
  await logEvent(db, { entity: 'prospection', action: 'linkedin_publication_suppression', details: { post_id: id }, summary: `Publication LinkedIn supprimée : ${p.subject.slice(0, 120)}` });
}

/** Ajoute un relevé ; un relevé J+1, J+3 ou J+7 déjà saisi n'est jamais écrasé. */
export async function addMetrics(db: Db, postId: number, m: { checkpoint: Checkpoint; measured_on: string } & Partial<Record<MetricField, number | null>>): Promise<number> {
  const post = await db.get<{ published_on: string }>('SELECT published_on FROM linkedin_posts WHERE id = ?', [postId]);
  if (!post) throw new BusinessError('Publication introuvable.');
  if (!CHECKPOINTS.includes(m.checkpoint)) throw new BusinessError('Relevé inconnu.');
  if (!DAY.test(m.measured_on)) throw new BusinessError('Date du relevé invalide.');
  if (m.measured_on < post.published_on) throw new BusinessError('Le relevé ne peut pas précéder la publication.');
  if (m.measured_on > localStamp().slice(0, 10)) throw new BusinessError('Le relevé ne peut pas être daté dans le futur.');
  if (m.checkpoint !== 'autre' && (await db.get('SELECT 1 FROM linkedin_post_metrics WHERE post_id = ? AND checkpoint = ?', [postId, m.checkpoint]))) {
    throw new BusinessError(`Relevé ${m.checkpoint} déjà enregistré. Supprimez-le pour le corriger, ou ajoutez un relevé « autre ».`);
  }
  const vals = METRIC_FIELDS.map((f) => {
    const v = m[f];
    if (v == null) return null;
    if (!Number.isInteger(v) || v < 0) throw new BusinessError(`${METRIC_LABELS[f]} : nombre entier positif attendu.`);
    return v;
  });
  if (vals.every((v) => v == null)) throw new BusinessError('Renseignez au moins une valeur.');
  const id = (await db.run(
    `INSERT INTO linkedin_post_metrics (post_id, checkpoint, measured_on, ${METRIC_FIELDS.join(', ')}) VALUES (?, ?, ?, ${METRIC_FIELDS.map(() => '?').join(', ')})`,
    [postId, m.checkpoint, m.measured_on, ...vals],
  )).lastInsertId as number;
  await logEvent(db, { entity: 'prospection', action: 'linkedin_publication_releve', details: { post_id: postId }, summary: `Relevé ${m.checkpoint} du ${m.measured_on.split('-').reverse().join('/')} enregistré` });
  return id;
}

export async function deleteMetrics(db: Db, id: number): Promise<void> {
  const m = await db.get<{ post_id: number; checkpoint: string }>('SELECT post_id, checkpoint FROM linkedin_post_metrics WHERE id = ?', [id]);
  if (!m) return;
  await db.run('DELETE FROM linkedin_post_metrics WHERE id = ?', [id]);
  await logEvent(db, { entity: 'prospection', action: 'linkedin_publication_releve_suppression', details: { post_id: m.post_id }, summary: `Relevé ${m.checkpoint} supprimé` });
}

export type PostPeriod = StatPeriod | 'tout';

export async function listPosts(db: Db, period: PostPeriod, now = new Date()): Promise<{ posts: Post[]; totals: Record<MetricField, number> & { count: number; measured: number }; label: string }> {
  const r = period === 'tout' ? { from: '0000-00-00', to: '9999-99-99', label: 'depuis le début' } : periodRange(period, now);
  const posts = await db.all<Omit<Post, 'metrics' | 'latest'>>(
    'SELECT id, published_on, subject, url, format, note FROM linkedin_posts WHERE published_on >= ? AND published_on < ? ORDER BY published_on DESC, id DESC', [r.from, r.to],
  );
  const metrics = posts.length
    ? await db.all<PostMetrics>(`SELECT * FROM linkedin_post_metrics WHERE post_id IN (${posts.map(() => '?').join(',')}) ORDER BY measured_on, id`, posts.map((p) => p.id))
    : [];
  const totals = { count: posts.length, measured: 0, impressions: 0, reactions: 0, comments: 0, reposts: 0, inbound_contacts: 0, rdv: 0 };
  const out: Post[] = posts.map((p) => {
    const ms = metrics.filter((m) => m.post_id === p.id);
    const latest = ms.at(-1) ?? null;
    if (latest) {
      totals.measured += 1;
      for (const f of METRIC_FIELDS) totals[f] += latest[f] ?? 0;
    }
    return { ...p, metrics: ms, latest };
  });
  return { posts: out, totals, label: r.label };
}

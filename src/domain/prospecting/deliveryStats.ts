/**
 * Statistiques de distribution par moteur (ancien / nouveau), campagne et mois.
 * Dénominateur : adresses distinctes ayant reçu un premier email (étape 0) dans le
 * groupe. Échecs : adresses distinctes (doublons d'avis comptés une fois), au plus
 * grave (définitif > blocage > incertain/temporaire). Les retards et accusés de
 * lecture ne sont jamais comptés.
 */
import type { Db } from '@/lib/db';
import { countedBounceSql } from './dsn';

export type Engine = 'ancien' | 'nouveau';

export const ENGINE_LABELS: Record<Engine, string> = {
  ancien: 'Ancien moteur (avant les campagnes et la version des modèles)',
  nouveau: 'Nouveau moteur (campagnes, modèles versionnés)',
};

export interface DeliveryRow {
  engine: Engine;
  campaign: string;
  month: string;
  sent: number;
  definitive: number;
  uncertain: number;
  blockages: number;
  replies: number;
  positives: number;
  failureRate: number;
}

const POSITIVE = "('interet','renseignements','tarif','references')";

export async function deliveryStats(db: Db): Promise<DeliveryRow[]> {
  const firsts = await db.all<{ engine: Engine; campaign: string; month: string; r: string; candidate_id: number | null }>(
    `SELECT CASE WHEN d.prompt_version IS NULL AND d.campaign_id IS NULL THEN 'ancien' ELSE 'nouveau' END AS engine,
            COALESCE(c.name, d.campaign, 'Sans campagne') AS campaign, substr(d.sent_at, 1, 7) AS month,
            lower(trim(d.recipient)) AS r, d.candidate_id
       FROM outreach_drafts d LEFT JOIN campaigns c ON c.id = d.campaign_id
      WHERE d.channel = 'email' AND d.status = 'envoye' AND d.step = 0 AND d.recipient IS NOT NULL AND d.sent_at IS NOT NULL`,
  );
  const bounceRows = await db.all<{ r: string; t: string | null }>(`SELECT lower(trim(bounce_recipient)) AS r, bounce_type AS t FROM inbox_messages WHERE ${countedBounceSql()} AND bounce_recipient IS NOT NULL`);
  const rank = (t: string) => (t === 'definitif' ? 3 : t === 'blocage' ? 2 : 1);
  const worst = new Map<string, string>();
  for (const b of bounceRows) {
    const t = b.t ?? 'incertain';
    if (!worst.has(b.r) || rank(t) > rank(worst.get(b.r)!)) worst.set(b.r, t);
  }
  const replied = new Set((await db.all<{ id: number }>("SELECT DISTINCT candidate_id AS id FROM inbox_messages WHERE kind IN ('reponse','pas_interesse','stop') AND candidate_id IS NOT NULL")).map((x) => x.id));
  const positive = new Set((await db.all<{ id: number }>(`SELECT DISTINCT candidate_id AS id FROM inbox_messages WHERE category IN ${POSITIVE} AND candidate_id IS NOT NULL`)).map((x) => x.id));
  const groups = new Map<string, { row: DeliveryRow; addrs: Set<string>; cands: Set<number> }>();
  for (const f of firsts) {
    const key = `${f.engine}|${f.campaign}|${f.month}`;
    let g = groups.get(key);
    if (!g) {
      g = { row: { engine: f.engine, campaign: f.campaign, month: f.month, sent: 0, definitive: 0, uncertain: 0, blockages: 0, replies: 0, positives: 0, failureRate: 0 }, addrs: new Set(), cands: new Set() };
      groups.set(key, g);
    }
    g.addrs.add(f.r);
    if (f.candidate_id) g.cands.add(f.candidate_id);
  }
  const out: DeliveryRow[] = [];
  for (const g of groups.values()) {
    const r = g.row;
    r.sent = g.addrs.size;
    for (const a of g.addrs) {
      const t = worst.get(a);
      if (t === 'definitif') r.definitive += 1;
      else if (t === 'blocage') r.blockages += 1;
      else if (t) r.uncertain += 1;
    }
    for (const c of g.cands) {
      if (replied.has(c)) r.replies += 1;
      if (positive.has(c)) r.positives += 1;
    }
    r.failureRate = r.sent ? (r.definitive + r.uncertain + r.blockages) / r.sent : 0;
    out.push(r);
  }
  return out.sort((a, b) => (a.month < b.month ? 1 : a.month > b.month ? -1 : a.engine.localeCompare(b.engine) || a.campaign.localeCompare(b.campaign)));
}

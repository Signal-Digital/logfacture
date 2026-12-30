/**
 * Recalcul de l'historique (une fois, après la sauvegarde automatique d'avant migration) :
 * - date de réception ISO (`received_iso`) calculée depuis l'en-tête d'origine ;
 * - rebonds déjà enregistrés reclassés (définitif, incertain, blocage, retard…) depuis
 *   le texte conservé, adresse en échec retrouvée, doublons marqués (comptés une fois) ;
 * - adresses en échec inscrites : « exclue » si l'échec définitif est prouvé, sinon
 *   « quarantaine » (motif incertain, jamais classée inexistante) ;
 * - seuil d'échecs évalué : la suspension peut être posée, jamais levée.
 * Aucune donnée existante n'est supprimée ni modifiée : seules les nouvelles colonnes
 * et tables sont remplies. Rejouable sans effet.
 */
import type { Db } from '@/lib/db';
import { logEvent } from '../audit';
import { analyzeDsn, headerDateToIso, matchBounce, normalizeEmail, BOUNCE_TYPE_LABELS, COUNTED_BOUNCE_TYPES, type SentTarget } from './dsn';
import { enforceAutoSuspension, suppressAddress, suppressionFor } from './addressSafety';

export interface BackfillReport {
  dates: number;
  reclassified: number;
  duplicates: number;
  excluded: number;
  quarantined: number;
  unmatched: number;
}

export async function deliverabilityBackfill(db: Db, now = new Date()): Promise<BackfillReport> {
  const rep: BackfillReport = { dates: 0, reclassified: 0, duplicates: 0, excluded: 0, quarantined: 0, unmatched: 0 };
  await db.tx(async (t) => {
    // 1. Dates de réception.
    const rows = await t.all<{ id: number; received_at: string | null; created_at: string }>('SELECT id, received_at, created_at FROM inbox_messages WHERE received_iso IS NULL');
    for (const r of rows) {
      const iso = headerDateToIso(r.received_at) ?? headerDateToIso(r.created_at.includes('T') ? r.created_at : `${r.created_at.replace(' ', 'T')}Z`) ?? null;
      if (!iso) continue;
      await t.run('UPDATE inbox_messages SET received_iso = ? WHERE id = ?', [iso, r.id]);
      rep.dates += 1;
    }
    // 2. Rebonds historiques : classement, adresse en échec, doublons, exclusions.
    const bounces = await t.all<{ id: number; candidate_id: number | null; subject: string | null; snippet: string | null; received_iso: string | null }>(
      "SELECT id, candidate_id, subject, snippet, received_iso FROM inbox_messages WHERE kind = 'rebond' AND bounce_type IS NULL ORDER BY COALESCE(received_iso, created_at), id",
    );
    for (const b of bounces) {
      const text = b.snippet ?? '';
      const a = analyzeDsn({ subject: b.subject ?? '', text, content_type: '' });
      let recipient: string | null = null;
      if (b.candidate_id) {
        const targets = await t.all<SentTarget>(
          "SELECT candidate_id, lower(trim(recipient)) AS recipient, message_id FROM outreach_drafts WHERE candidate_id = ? AND channel = 'email' AND status = 'envoye' AND recipient IS NOT NULL AND (? IS NULL OR sent_at <= ?) ORDER BY sent_at DESC, id DESC",
          [b.candidate_id, b.received_iso, b.received_iso],
        );
        // Adresse citée dans l'avis ; à défaut (avis tronqué), la dernière adresse écrite avant l'avis.
        recipient = matchBounce(a, text, targets)?.recipient ?? (targets[0] ? normalizeEmail(targets[0].recipient) : null);
      }
      if (!recipient) rep.unmatched += 1;
      const counted = COUNTED_BOUNCE_TYPES.includes(a.type);
      const prev = counted && recipient
        ? await t.get<{ id: number }>("SELECT id FROM inbox_messages WHERE kind = 'rebond' AND bounce_recipient = ? AND duplicate_of IS NULL AND bounce_type IN ('definitif','incertain','temporaire','blocage') AND id <> ? ORDER BY id LIMIT 1", [recipient, b.id])
        : null;
      await t.run(
        'UPDATE inbox_messages SET bounce_type = ?, smtp_status = ?, smtp_diagnostic = ?, bounce_recipient = ?, duplicate_of = ? WHERE id = ?',
        [a.type, a.status, a.diagnostic, recipient, prev?.id ?? null, b.id],
      );
      rep.reclassified += 1;
      if (prev) rep.duplicates += 1;
      const sup = suppressionFor(a.type);
      if (sup && recipient) {
        const before = await t.get<{ status: string; released_at: string | null }>('SELECT status, released_at FROM email_suppressions WHERE email = ?', [recipient]);
        await suppressAddress(t, { email: recipient, status: sup, reason: `${BOUNCE_TYPE_LABELS[a.type]} (historique)`, smtpStatus: a.status, evidence: a.evidence, source: 'historique', inboxMessageId: b.id, candidateId: b.candidate_id });
        const after = await t.get<{ status: string }>('SELECT status FROM email_suppressions WHERE email = ?', [recipient]);
        if (!before || before.status !== after?.status) {
          if (after?.status === 'exclue') {
            rep.excluded += 1;
            if (before?.status === 'quarantaine') rep.quarantined -= 1;
          } else rep.quarantined += 1;
        }
      }
    }
    if (rep.reclassified || rep.dates) {
      await logEvent(t, {
        entity: 'prospection',
        action: 'recalcul_rebonds',
        summary: `Historique recalculé : ${rep.dates} date(s) de réception, ${rep.reclassified} avis de non-distribution reclassé(s) dont ${rep.duplicates} doublon(s), ${rep.excluded} adresse(s) exclue(s), ${rep.quarantined} en quarantaine`,
      });
    }
  });
  // 3. Seuil : suspension seulement (jamais de reprise automatique).
  await enforceAutoSuspension(db, now);
  return rep;
}

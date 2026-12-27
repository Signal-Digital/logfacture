/**
 * Interface de la phase 3 (conversion), avec les composants existants :
 * tableau de bord commercial (global et par campagne), fiche de qualification
 * et briefing de rendez-vous, diagnostic de délivrabilité en lecture seule.
 */
import { useState } from 'react';
import { ClipboardCheck, Gauge, ShieldCheck } from 'lucide-react';
import { useApp, useData } from '../../core/app';
import { Alert, Badge, Button, Card, Field, Kpi, Loading } from '../../components/ui';
import {
  QUALIFICATION_FIELDS, commercialDashboard, deliverabilityReport, getQualification, meetingBriefing, qualificationStatus, saveQualification,
  type MeetingQualification, type Rate,
} from '@/domain/prospecting/conversion';

function euros(cents: number): string {
  return `${Math.round(cents / 100).toLocaleString('fr-FR')} € HT`;
}

function RateCell({ r }: { r: Rate }) {
  return (
    <tr>
      <td>{r.label}</td>
      <td style={{ textAlign: 'right' }}><b>{r.pct == null ? '—' : `${r.pct.toLocaleString('fr-FR')} %`}</b></td>
      <td className="small muted" style={{ textAlign: 'right' }}>{r.num} / {r.den}</td>
    </tr>
  );
}

/** Tableau de bord commercial : indicateurs, taux avec dénominateurs explicites, A/B prudent. */
export function CommercialDashboardCard({ campaignId }: { campaignId?: number | null }) {
  const { data, loading, error } = useData((x) => commercialDashboard(x.db, { campaignId }), [campaignId ?? 0]);
  if (loading) return <Card title="Tableau de bord commercial"><Loading /></Card>;
  if (error || !data) return <Alert tone="danger">{error ?? 'Tableau de bord indisponible.'}</Alert>;
  const k = data.counts;
  return (
    <Card title={<div className="row"><Gauge size={16} /><h3>Tableau de bord commercial</h3><span className="small muted">{data.scope}</span></div>}>
      <div className="col" style={{ gap: 12 }}>
        <div className="grid-4">
          <Kpi label="Prospects analysés" value={k.analysed} hint={`${k.eligible} éligible(s)`} />
          <Kpi label="Nouveaux contactés" value={k.contacted} hint={`${k.emailsSent} email(s) accepté(s) par le serveur`} />
          <Kpi label="Rejets SMTP / rebonds" value={`${k.smtpRejected} / ${k.bounces}`} tone={k.bounces + k.smtpRejected ? 'warning' : undefined} />
          <Kpi label="Réponses humaines" value={k.humanReplies} hint={`${k.positive} positive(s) · ${k.negative} négative(s) · ${k.oppositions} opposition(s)`} />
          <Kpi label="Rendez-vous" value={k.meetings} hint={`${k.qualifiedMeetings} qualifié(s)`} tone={k.meetings ? 'success' : undefined} />
          <Kpi label="Devis" value={`${k.quotesSigned} / ${k.quotesSent}`} hint="signés / envoyés" />
          <Kpi label="CA signé" value={euros(k.signedCents)} tone={k.signedCents ? 'success' : undefined} />
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Taux</th><th style={{ textAlign: 'right' }}>Valeur</th><th style={{ textAlign: 'right' }}>Numérateur / dénominateur</th></tr></thead>
            <tbody>{data.rates.map((r) => <RateCell key={r.label} r={r} />)}</tbody>
          </table>
        </div>
        <div>
          <h4 style={{ margin: '4px 0 6px' }}>Variantes A / B des premiers emails</h4>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Variante</th><th>Contactés</th><th>Réponses humaines</th><th>Positives</th><th>RDV</th><th>Taux de réponse</th></tr></thead>
              <tbody>
                {data.ab.variants.map((v) => (
                  <tr key={v.variant}>
                    <td><Badge tone={v.variant === 'A' ? 'accent' : 'info'}>{v.variant === 'A' ? 'A — question simple' : 'B — proposition concrète'}</Badge></td>
                    <td>{v.contacted}</td><td>{v.humanReplies}</td><td>{v.positive}</td><td>{v.meetings}</td>
                    <td>{v.replyRate.pct == null ? '—' : `${v.replyRate.pct.toLocaleString('fr-FR')} %`} <span className="small muted">({v.replyRate.num} / {v.replyRate.den})</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Alert tone={data.ab.conclusive ? 'info' : 'warning'}>{data.ab.note}</Alert>
        </div>
        <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>{data.notes.map((n) => <li key={n}>{n}</li>)}</ul>
      </div>
    </Card>
  );
}

/** Fiche de qualification du rendez-vous et briefing (fiche prospect). */
export function MeetingCard({ candidateId }: { candidateId: number }) {
  const { ctx, run } = useApp();
  const { data, loading, reload } = useData(async (x) => ({ q: await getQualification(x.db, candidateId), b: await meetingBriefing(x, candidateId) }), [candidateId]);
  const [edit, setEdit] = useState<Partial<MeetingQualification> | null>(null);
  if (loading || !data) return <Card title="Rendez-vous"><Loading /></Card>;
  const q = { ...data.q, ...(edit ?? {}) };
  const st = qualificationStatus(q);
  const set = (p: Partial<MeetingQualification>) => setEdit((e) => ({ ...(e ?? {}), ...p }));
  const input = (key: keyof MeetingQualification, placeholder: string) => (
    <input className="input" value={(q[key] as string | null) ?? ''} placeholder={placeholder} onChange={(e) => set({ [key]: e.target.value } as Partial<MeetingQualification>)} />
  );
  return (
    <Card
      title={<div className="row"><ClipboardCheck size={16} /><h3>Qualification du rendez-vous</h3>{st.qualified ? <Badge tone="success">Qualifié</Badge> : <Badge tone="warning">Non qualifié</Badge>}</div>}
      actions={edit && <Button size="sm" variant="primary" onClick={async () => { if (await run(() => saveQualification(ctx.db, candidateId, edit), 'Fiche enregistrée')) { setEdit(null); reload(); } }}>Enregistrer</Button>}>
      <div className="col" style={{ gap: 10 }}>
        {!st.qualified && <Alert tone="warning" title="Un rendez-vous pris n'est pas automatiquement qualifié">Manque : {st.missing.join(' ; ')}.</Alert>}
        <div className="grid-2">
          <Field label={QUALIFICATION_FIELDS[0].label} required>{input('need', 'Ce que le prospect a exprimé, avec ses mots')}</Field>
          <Field label={QUALIFICATION_FIELDS[1].label} required>{input('service_type', 'Site vitrine, refonte, renfort, SEO…')}</Field>
          <Field label="Situation actuelle">{input('current_situation', 'Site existant, prestataire, aucun…')}</Field>
          <Field label="Budget annoncé" help={`Laisser vide si non annoncé (jamais estimé). Actuellement : ${st.budget}.`}>{input('budget', 'Uniquement ce que le prospect a dit')}</Field>
          <Field label="Échéance" required>{input('deadline', 'Ex. avant mars, pour la saison…')}</Field>
          <Field label="Décisionnaire" required>
            <select className="input" value={q.decision_maker} onChange={(e) => set({ decision_maker: e.target.value as MeetingQualification['decision_maker'] })}>
              <option value="inconnu">Inconnu</option><option value="oui">Oui</option><option value="non">Non</option>
            </select>
          </Field>
          <Field label="Prochaine action">{input('next_action', 'Envoyer un devis, rappeler le…')}</Field>
          <Field label="Date du rendez-vous" required><input className="input" type="datetime-local" value={(q.meeting_at ?? '').slice(0, 16)} onChange={(e) => set({ meeting_at: e.target.value || null })} /></Field>
        </div>
        <Field label="Notes">{input('notes', 'Notes libres')}</Field>
        <details>
          <summary><b>Briefing avant rendez-vous</b> <span className="small muted">(informations vérifiées et questions à poser)</span></summary>
          <div className="col small" style={{ gap: 8, marginTop: 8 }}>
            <div><b>Faits vérifiés</b><ul style={{ margin: 0, paddingLeft: 18 }}>{data.b.verified.map((v) => <li key={v}>{v}</li>)}</ul></div>
            {data.b.clues.length > 0 && <div><b>Indices (à confirmer)</b><ul style={{ margin: 0, paddingLeft: 18 }}>{data.b.clues.map((v) => <li key={v}>{v}</li>)}</ul></div>}
            {data.b.unknowns.length > 0 && <div><b>Inconnu</b><ul style={{ margin: 0, paddingLeft: 18 }}>{data.b.unknowns.map((v) => <li key={v}>{v}</li>)}</ul></div>}
            <div><b>Historique des échanges</b>{data.b.exchanges.length ? (
              <ul style={{ margin: 0, paddingLeft: 18 }}>{data.b.exchanges.map((e, i) => <li key={i}><span className="muted">{e.at?.slice(0, 10).split('-').reverse().join('/')} · {e.who} :</span> {e.text.slice(0, 280)}{e.text.length > 280 ? '…' : ''}</li>)}</ul>
            ) : <div className="muted">Aucun échange enregistré.</div>}</div>
            <div><b>Questions à poser</b><ol style={{ margin: 0, paddingLeft: 18 }}>{data.b.questions.map((v) => <li key={v}>{v}</li>)}</ol></div>
          </div>
        </details>
      </div>
    </Card>
  );
}

const LEVEL_TONE: Record<string, string> = { ok: 'success', warn: 'warning', bad: 'danger', info: 'info' };
const LEVEL_LABEL: Record<string, string> = { ok: 'OK', warn: 'À vérifier', bad: 'Problème', info: 'Info' };

/** Diagnostic de délivrabilité en lecture seule (aucune modification DNS, aucun envoi). */
export function DeliverabilityReportCard() {
  const { ctx, run } = useApp();
  const [r, setR] = useState<Awaited<ReturnType<typeof deliverabilityReport>> | null>(null);
  return (
    <Card title={<div className="row"><ShieldCheck size={16} /><h3>Diagnostic de délivrabilité</h3><span className="small muted">lecture seule</span></div>}
      actions={<Button size="sm" onClick={async () => { const x = await run(() => deliverabilityReport(ctx)); if (x) setR(x); }}>Lancer le diagnostic</Button>}>
      {!r ? <div className="small muted">Vérifie SPF, DKIM, DMARC et MX du domaine d'expédition, la configuration SMTP/IMAP, la cohérence des domaines et l'historique des rejets et rebonds. Rien n'est modifié, aucun email n'est envoyé.</div> : (
        <div className="col" style={{ gap: 10 }}>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Point</th><th>État</th><th>Détail</th></tr></thead>
              <tbody>
                {(r.dns ?? []).map((d) => <tr key={d.key}><td>{d.label}</td><td><Badge tone={LEVEL_TONE[d.level]}>{LEVEL_LABEL[d.level]}</Badge></td><td className="small">{d.found ? <code style={{ wordBreak: 'break-all' }}>{d.found}</code> : null} {d.advice}</td></tr>)}
                {r.checks.map((c) => <tr key={c.label}><td>{c.label}</td><td><Badge tone={LEVEL_TONE[c.level]}>{LEVEL_LABEL[c.level]}</Badge></td><td className="small">{c.detail}</td></tr>)}
              </tbody>
            </table>
          </div>
          {r.dnsError && <Alert tone="warning">DNS non vérifié : {r.dnsError}</Alert>}
          <div className="small">30 derniers jours : {r.history.sent30} email(s) accepté(s) par le serveur, {r.history.smtpFailures30} rejet(s) SMTP, {r.history.bounces30} rebond(s).{r.history.lastErrors.length > 0 && <> Dernières erreurs : {r.history.lastErrors.join(' · ')}</>}</div>
          <details open>
            <summary><b>Procédure de test vers vos propres adresses Gmail et Outlook</b></summary>
            <ol className="small" style={{ margin: '6px 0 0', paddingLeft: 18 }}>{r.testProcedure.map((s) => <li key={s}>{s}</li>)}</ol>
          </details>
          <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>{r.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        </div>
      )}
    </Card>
  );
}

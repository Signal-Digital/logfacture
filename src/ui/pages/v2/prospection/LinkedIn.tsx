/**
 * Prospection → LinkedIn : suivi manuel (aucune connexion à LinkedIn, aucune IA).
 * Statistiques du jour, de la semaine et du mois (filtrables par secteur), pistes
 * suivies avec leurs relances, et actions en un clic, datées, versées dans l'historique.
 */
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApp, useQ } from '../../../core/app';
import type { Domain } from '../../../core/query';
import { Button, Dialog, EmptyState, Pill, QueryView } from '../../../ds/components';
import {
  LINKEDIN_KIND_LABELS, SENTIMENT_LABELS, addLinkedInProspect, closeFollowUp, linkedInBoard, linkedInEvents, linkedInStats, recordLinkedIn, removeFromLinkedIn,
  setLinkedInUrl, undoLinkedIn, type LinkedInKind, type Sentiment, type StatPeriod,
} from '@/domain/prospecting/linkedin';
import { formatDate, formatEuro } from '@/lib/format';
import { ProsHead } from './common';

const INV: { invalidate: Domain[] } = { invalidate: ['prospection', 'objectifs', 'opportunites', 'clients', 'accueil'] };
const PERIODS: { key: StatPeriod; label: string }[] = [{ key: 'jour', label: 'Jour' }, { key: 'semaine', label: 'Semaine' }, { key: 'mois', label: 'Mois' }];
const STAGE_TONE: Partial<Record<LinkedInKind, 'ok' | 'warn' | 'err' | 'info' | 'acc'>> = { acceptation: 'info', message_recu: 'acc', rdv: 'ok', client: 'ok' };
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function LinkedInPage() {
  const [params, setParams] = useSearchParams();
  const period = (params.get('periode') as StatPeriod) || 'semaine';
  const sector = params.get('secteur') || '';
  const [open, setOpen] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const set = (k: string, v: string) => {
    const n = new URLSearchParams(params);
    if (v) n.set(k, v); else n.delete(k);
    setParams(n, { replace: true });
  };
  const { ctx, run, confirm } = useApp();
  const remove = async (id: number, name: string) => {
    const ok = await confirm({
      title: `Supprimer ${name} ?`,
      message: 'Ses actions LinkedIn sont supprimées et ne comptent plus dans les statistiques. Un prospect ajouté depuis LinkedIn est supprimé ; une piste issue d’une campagne ou liée à une fiche client est conservée, seul son suivi LinkedIn est retiré.',
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (ok) await run(async () => { await removeFromLinkedIn(ctx.db, id); }, 'Prospect supprimé de la liste LinkedIn', INV);
  };
  const stats = useQ('prospection', ['linkedin-stats', period, sector], (c) => linkedInStats(c.db, period, { sector: sector || null }));
  const board = useQ('prospection', ['linkedin-board', sector], (c) => linkedInBoard(c.db, { sector: sector || null }));
  return (
    <>
      <ProsHead actions={<><Link className="v-btn v-btn-secondary" to="/prospection/pistes">Toutes les pistes</Link><Button variant="primary" onClick={() => setAdding(true)}>Ajouter un prospect LinkedIn</Button></>} />
      <div className="v-filters">
        <div role="group" aria-label="Période" className="v-row" style={{ gap: 4 }}>
          {PERIODS.map((p) => <Button key={p.key} size="sm" variant={p.key === period ? 'primary' : 'secondary'} aria-pressed={p.key === period} onClick={() => set('periode', p.key)}>{p.label}</Button>)}
        </div>
        <label className="v-sm" htmlFor="li-sector">Secteur</label>
        <select id="li-sector" className="v-select" style={{ width: 'auto' }} value={sector} onChange={(e) => set('secteur', e.target.value)}>
          <option value="">Tous les secteurs</option>
          {(stats.data?.sectors ?? []).map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>
      <QueryView q={stats}>
        {(s) => (
          <ul className="v-kpis" aria-label={`Résultats LinkedIn ${s.label}`} style={{ listStyle: 'none', padding: 0 }} data-testid="linkedin-kpis">
            <Kpi label="Invitations envoyées" value={s.invitations} />
            <Kpi label="Invitations acceptées" value={s.accepted} />
            <Kpi label="Taux d’acceptation" value={s.cohort.rate == null ? '—' : `${String(s.cohort.rate).replace('.', ',')} %`} foot={`cohorte ${s.label} : ${s.cohort.accepted} / ${s.cohort.invited} invitations`} />
            <Kpi label="Premiers messages" value={s.firstMessages} />
            <Kpi label="Réponses positives" value={s.positive} foot={`${s.negative} négative${s.negative > 1 ? 's' : ''} · ${s.neutral} neutre${s.neutral > 1 ? 's' : ''}`} />
            <Kpi label="Rendez-vous obtenus" value={s.rdv} />
            <Kpi label="Clients signés" value={s.clients} />
            <Kpi label="Chiffre d’affaires" value={formatEuro(s.revenueCents)} foot="montants HT saisis à la signature" />
          </ul>
        )}
      </QueryView>
      <div className="v-sec-h"><h2>Prospects suivis</h2><span className="v-meta">relances dues en premier</span></div>
      <QueryView q={board} empty={(rows) => (rows.length ? null : <EmptyState title="Aucun prospect suivi sur LinkedIn">Ajoutez un prospect, ou renseignez son profil LinkedIn depuis sa fiche piste.</EmptyState>)}>
        {(rows) => (
          <table className="v-tbl" aria-label="Prospects suivis sur LinkedIn">
            <thead><tr><th scope="col">Prospect</th><th scope="col">Secteur</th><th scope="col">Étape</th><th scope="col">Relance</th><th scope="col">Dernière action</th><th scope="col" /></tr></thead>
            <tbody>
              {rows.map((r) => {
                const late = r.nextFollowUp && r.nextFollowUp.due <= today();
                return (
                  <tr key={r.id}>
                    <td className="v-main-c">{r.name}{r.city ? <span className="v-faint v-sm"> · {r.city}</span> : null}</td>
                    <td className="v-sm">{r.sector}</td>
                    <td>{r.stage ? <Pill tone={STAGE_TONE[r.stage]}>{LINKEDIN_KIND_LABELS[r.stage]}{r.stage === 'message_recu' && r.lastSentiment ? ` (${SENTIMENT_LABELS[r.lastSentiment]})` : ''}</Pill> : <span className="v-faint v-sm">Profil renseigné</span>}</td>
                    <td>{r.nextFollowUp ? <Pill tone={late ? 'warn' : undefined}>{late ? 'À faire · ' : ''}{formatDate(r.nextFollowUp.due)}</Pill> : <span className="v-faint">—</span>}</td>
                    <td className="v-sm">{r.lastAt ? formatDate(r.lastAt.slice(0, 10)) : '—'}</td>
                    <td>
                      <div className="v-row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                        <Button size="sm" onClick={() => setOpen(r.id)}>Saisir une action</Button>
                        <Button size="sm" variant="ghost" aria-label={`Supprimer ${r.name} de la liste LinkedIn`} onClick={() => remove(r.id, r.name)}>Supprimer</Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </QueryView>
      {open != null && (
        <Dialog title={`LinkedIn · ${board.data?.find((r) => r.id === open)?.name ?? ''}`} size="lg" onClose={() => setOpen(null)} footer={<Button onClick={() => setOpen(null)}>Fermer</Button>}>
          <LinkedInActions candidateId={open} url={board.data?.find((r) => r.id === open)?.url ?? null} />
        </Dialog>
      )}
      {adding && <AddProspect onClose={() => setAdding(false)} onAdded={(id) => { setAdding(false); setOpen(id); }} />}
    </>
  );
}

function Kpi({ label, value, foot }: { label: string; value: number | string; foot?: string }) {
  return (
    <li className="v-kpi">
      <div className="v-kpi-l">{label}</div>
      <div className="v-kpi-v">{value}</div>
      {foot && <div className="v-kpi-f">{foot}</div>}
    </li>
  );
}

function AddProspect({ onClose, onAdded }: { onClose: () => void; onAdded: (id: number) => void }) {
  const { ctx, run } = useApp();
  const [f, setF] = useState({ name: '', url: '', city: '', sector: '' });
  const field = (k: keyof typeof f, label: string, placeholder?: string) => (
    <div className="v-field">
      <label htmlFor={`li-add-${k}`}>{label}</label>
      <input id={`li-add-${k}`} className="v-input" value={f[k]} placeholder={placeholder} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </div>
  );
  const save = async () => {
    const id = await run(() => addLinkedInProspect(ctx.db, f), 'Prospect ajouté', INV);
    if (id) onAdded(id);
  };
  return (
    <Dialog title="Ajouter un prospect LinkedIn" onClose={onClose}
      footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={!f.name.trim() || !f.url.trim()} onClick={save}>Ajouter</Button></>}>
      <div className="v-stack">
        {field('name', 'Entreprise ou personne')}
        {field('url', 'Profil LinkedIn', 'https://www.linkedin.com/in/…')}
        {field('city', 'Ville (facultatif)')}
        {field('sector', 'Secteur d’activité (facultatif)', 'Ex. Plomberie')}
        <p className="v-sm v-faint" style={{ margin: 0 }}>Un profil déjà suivi, ou un nom déjà présent dans la même ville, est refusé : la piste existante est indiquée.</p>
      </div>
    </Dialog>
  );
}

/** Actions LinkedIn d'une piste : en un clic, datées (aujourd'hui par défaut), annulables. */
export function LinkedInActions({ candidateId, url }: { candidateId: number; url: string | null }) {
  const { ctx, run, confirm } = useApp();
  const q = useQ('prospection', ['linkedin-events', candidateId], (c) => linkedInEvents(c.db, candidateId));
  const [profile, setProfile] = useState(url ?? '');
  const [date, setDate] = useState(today());
  const [note, setNote] = useState('');
  const rec = async (kind: LinkedInKind, extra: { sentiment?: Sentiment; due_at?: string; amount_cents?: number | null } = {}) => {
    const ok = await run(() => recordLinkedIn(ctx.db, candidateId, { kind, at: date, note, ...extra }), LINKEDIN_KIND_LABELS[kind], INV);
    if (ok) setNote('');
  };
  const followUp = async () => {
    const d = new Date(); d.setDate(d.getDate() + 7);
    const v = await confirm({ title: 'Programmer une relance', message: 'Date de la relance LinkedIn (AAAA-MM-JJ).', confirmLabel: 'Programmer', input: { label: 'Date de relance', initial: d.toISOString().slice(0, 10), required: true } });
    if (typeof v === 'string') await rec('relance', { due_at: v.trim() });
  };
  const client = async () => {
    const v = await confirm({ title: 'Client signé', message: 'Montant HT signé (facultatif), pour le chiffre d’affaires généré par LinkedIn.', confirmLabel: 'Enregistrer', input: { label: 'Montant HT (€)', initial: '' } });
    if (typeof v !== 'string') return;
    const n = v.trim() ? Number(v.replace(/\s/g, '').replace(',', '.')) : null;
    await rec('client', { amount_cents: n == null || Number.isNaN(n) ? null : Math.round(n * 100) });
  };
  const evs = q.data ?? [];
  const has = (k: LinkedInKind) => evs.some((e) => e.kind === k);
  const pending = evs.find((e) => e.kind === 'relance' && !e.done_at);
  return (
    <div className="v-stack" data-testid="linkedin-actions">
      <div className="v-row" style={{ gap: 8, alignItems: 'flex-end' }}>
        <div className="v-field" style={{ flex: 1 }}>
          <label htmlFor={`li-url-${candidateId}`}>Profil LinkedIn</label>
          <input id={`li-url-${candidateId}`} className="v-input" value={profile} placeholder="https://www.linkedin.com/in/…" onChange={(e) => setProfile(e.target.value)} />
        </div>
        <Button disabled={!profile.trim() || profile.trim() === url} onClick={() => run(async () => { setProfile(await setLinkedInUrl(ctx.db, candidateId, profile)); }, 'Profil enregistré', INV)}>Enregistrer</Button>
        {url && <a className="v-btn v-btn-ghost" href={url} target="_blank" rel="noreferrer">Ouvrir</a>}
      </div>
      <div className="v-row" style={{ gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <div className="v-field">
          <label htmlFor={`li-date-${candidateId}`}>Date de l’action</label>
          <input id={`li-date-${candidateId}`} type="date" className="v-input" value={date} max={today()} onChange={(e) => setDate(e.target.value || today())} />
        </div>
        <div className="v-field" style={{ flex: 1 }}>
          <label htmlFor={`li-note-${candidateId}`}>Note (facultatif)</label>
          <input id={`li-note-${candidateId}`} className="v-input" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
      <div className="v-row" style={{ gap: 6, flexWrap: 'wrap' }} role="group" aria-label="Actions LinkedIn">
        <Button size="sm" disabled={has('invitation')} onClick={() => rec('invitation')}>Invitation envoyée</Button>
        <Button size="sm" disabled={!has('invitation') || has('acceptation')} onClick={() => rec('acceptation')}>Invitation acceptée</Button>
        <Button size="sm" onClick={() => rec('message_envoye')}>Message envoyé</Button>
        <Button size="sm" onClick={() => rec('message_recu', { sentiment: 'positive' })}>Réponse positive</Button>
        <Button size="sm" onClick={() => rec('message_recu', { sentiment: 'neutre' })}>Réponse neutre</Button>
        <Button size="sm" onClick={() => rec('message_recu', { sentiment: 'negative' })}>Réponse négative</Button>
        <Button size="sm" onClick={followUp}>Programmer une relance</Button>
        <Button size="sm" onClick={() => rec('rdv')}>Rendez-vous obtenu</Button>
        <Button size="sm" disabled={has('client')} onClick={client}>Client signé</Button>
      </div>
      {pending && (
        <p className="v-sm" style={{ margin: 0 }}>
          Relance prévue le {formatDate(pending.due_at!)}. <Button size="sm" variant="ghost" onClick={() => run(() => closeFollowUp(ctx.db, pending.id), 'Relance faite', INV)}>Marquer comme faite</Button>
        </p>
      )}
      <QueryView q={q} empty={(e) => (e.length ? null : <p className="v-sm v-faint" style={{ margin: 0 }}>Aucune action LinkedIn enregistrée.</p>)}>
        {(e) => (
          <ul className="pro-hist" aria-label="Actions LinkedIn enregistrées">
            {e.map((x) => (
              <li key={x.id}>
                <time dateTime={x.at}>{formatDate(x.at.slice(0, 10))}</time>
                <span>
                  {LINKEDIN_KIND_LABELS[x.kind]}
                  {x.sentiment ? ` — ${SENTIMENT_LABELS[x.sentiment]}` : ''}
                  {x.due_at ? ` pour le ${formatDate(x.due_at)}${x.done_at ? ' (faite)' : ''}` : ''}
                  {x.amount_cents ? ` — ${formatEuro(x.amount_cents)} HT` : ''}
                  {x.note ? <span className="v-faint"> · {x.note}</span> : null}
                  {' '}<Button size="sm" variant="ghost" aria-label={`Annuler : ${LINKEDIN_KIND_LABELS[x.kind]} du ${formatDate(x.at.slice(0, 10))}`} onClick={() => run(() => undoLinkedIn(ctx.db, x.id), 'Saisie annulée', INV)}>Annuler</Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </QueryView>
    </div>
  );
}

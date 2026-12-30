/**
 * S-24 — Panneau piste (non modal, à droite de la file) : score commercial
 * unique et ses critères, faits / indices / inconnus avec leur source,
 * blocages, doublons et rattachement, premier message et historique.
 * Toutes les actions passent par le moteur existant.
 */
import { AddressBadge, ConfirmAddressButton } from './AddressConfirm';
import { LinkedInActions } from './LinkedIn';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Info, X } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, IconButton, QueryView, Tabs } from '../../../ds/components';
import { generateDrafts, updateDraft } from '@/domain/prospecting/candidates';
import { sendDraftBySmtp } from '@/domain/prospecting/smtp';
import {
  MESSAGE_STATE_LABELS, approveFirstMessage, checkFirstMessage, excludePiste, pisteDetail, postponeFirstMessage, sendReadiness, setDuplicateChoice, validatePiste,
  type MessageState, type PisteDetail,
} from '@/domain/v2/prospection';
import { formatDate, formatDateTime, today } from '@/lib/format';
import { CategoryPill, EVIDENCE_LABELS } from './common';

type Tab = 'analyse' | 'message' | 'linkedin' | 'historique';

interface Props {
  id: number;
  position: { index: number; total: number } | null;
  nextId: number | null;
  prevId: number | null;
  onOpen(id: number): void;
  onClose(): void;
}

interface PanelData {
  d: PisteDetail;
  guard: { ok: boolean; errors: string[] } | null;
  ready: { ok: true } | { ok: false; reason: string } | null;
}

export function PistePanel(props: Props) {
  const q = useQ('prospection', ['piste', props.id], async (c): Promise<PanelData | null> => {
    const d = await pisteDetail(c.db, props.id);
    if (!d) return null;
    const draft = d.firstEmail;
    // Validateur d'affirmations relancé sur le texte actuel (résultat enregistré avec le message).
    const guard = draft && draft.status !== 'envoye' ? await checkFirstMessage(c.db, draft.id) : null;
    const ready = draft && draft.status === 'approuve' ? await sendReadiness(c, draft.id) : null;
    return { d, guard, ready };
  });
  const titleId = useId();
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { ref.current?.querySelector<HTMLElement>('h2')?.focus(); }, []);
  return (
    <aside ref={ref} className="v-sheet pro-sheet" aria-labelledby={titleId} data-testid="piste-panel"
      onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); props.onClose(); } }}>
      <QueryView q={q}>
        {(data) => (data ? <Panel {...props} data={data} titleId={titleId} /> : (
          <div className="v-sheet-b">
            <h2 id={titleId} tabIndex={-1}>Piste introuvable</h2>
            <Button onClick={props.onClose}>Fermer le panneau</Button>
          </div>
        ))}
      </QueryView>
    </aside>
  );
}

function nextBusinessDay(): string {
  const d = new Date(`${today()}T12:00:00`);
  do d.setDate(d.getDate() + 1); while (d.getDay() === 0 || d.getDay() === 6);
  return d.toISOString().slice(0, 10);
}

function Panel({ id, position, nextId, prevId, onOpen, onClose, data, titleId }: Props & { data: PanelData; titleId: string }) {
  const { ctx, run, confirm, toast } = useApp();
  const { d, guard, ready } = data;
  const c = d.candidate;
  const validated = !!c.company_id || c.status === 'ajoute_crm';
  const [tab, setTab] = useState<Tab>(validated && d.messageState === 'a_approuver' ? 'message' : 'analyse');
  const state: MessageState | null = d.messageState;
  // AC-PRO-21 : la piste suivante n'est proposée qu'une fois le premier message approuvé ou reporté.
  const mustDecide = validated && state === 'a_approuver';
  const navBlocked = mustDecide ? 'Approuvez ou reportez d’abord le premier message.' : null;
  const go = (pid: number | null) => { if (pid && !navBlocked) onOpen(pid); };
  const inv = { invalidate: ['prospection', 'clients', 'messagerie'] as const };

  const validate = async () => {
    const r = await run(() => validatePiste(ctx, id), undefined, { invalidate: [...inv.invalidate] });
    if (r) {
      toast(`${d.name} validée${r.attached ? ' et rattachée à l’entreprise existante' : ' et ajoutée à Clients'} · ${r.drafted ? 'premier message préparé, à approuver' : 'premier message à préparer'} · rien n’est envoyé`, 'success');
      setTab('message');
    }
  };
  const exclude = async () => {
    const reason = await confirm({ title: `Exclure « ${d.name} » ?`, message: 'La piste sort des files et ses messages en attente sont annulés. Elle reste consultable avec le filtre « Exclues ».', confirmLabel: 'Exclure', danger: true, input: { label: 'Motif de l’exclusion (obligatoire)', required: true, multiline: true } });
    if (reason === false) return;
    await run(() => excludePiste(ctx.db, id, reason), 'Piste exclue', { invalidate: ['prospection'] });
  };

  return (
    <>
      <div className="v-sheet-h">
        <div className="pro-sheet-meta v-faint v-sm">
          <span>Piste · {d.campaign?.name ?? 'Sans campagne (historique)'}{position ? ` · ${position.index} sur ${position.total}` : ''}</span>
          <span className="v-sp" />
          <IconButton label="Piste précédente" disabled={!prevId || !!navBlocked} title={navBlocked ?? 'Piste précédente'} onClick={() => go(prevId)}><ChevronUp size={16} aria-hidden="true" /></IconButton>
          <IconButton label="Piste suivante" disabled={!nextId || !!navBlocked} title={navBlocked ?? 'Piste suivante'} onClick={() => go(nextId)}><ChevronDown size={16} aria-hidden="true" /></IconButton>
          <IconButton label="Fermer le panneau (Échap)" onClick={onClose}><X size={16} aria-hidden="true" /></IconButton>
        </div>
        <div className="v-row" style={{ alignItems: 'flex-start', marginTop: 8 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 id={titleId} className="v-sheet-t" tabIndex={-1} style={{ margin: 0 }}>{d.name}</h2>
            <div className="v-faint v-sm">
              {[c.legal_form, c.siren ? `SIREN ${c.siren}` : null, c.city, `détectée le ${formatDate(c.found_at)}`].filter(Boolean).join(' · ')}
            </div>
          </div>
          <div className="v-score-box">
            <div className="v-score-big" aria-label={d.score == null ? 'Score commercial non calculé' : `Score commercial ${d.score} sur 100`}><b>{d.score ?? '—'}</b><span className="v-faint">/100</span></div>
            <CategoryPill category={d.category} />
          </div>
        </div>
        <Tabs<Tab> label="Sections de la piste" value={tab} onChange={setTab} tabs={[
          { key: 'analyse', label: 'Analyse' },
          { key: 'message', label: 'Premier message' },
          { key: 'linkedin', label: 'LinkedIn' },
          { key: 'historique', label: 'Historique', count: d.history.length },
        ]} />
      </div>

      {tab === 'analyse' && (
        <>
          <div className="v-sheet-b" role="tabpanel" aria-label="Analyse">
            {validated && (
              <div className="pro-ok-line" role="status">
                <CheckCircle2 size={16} aria-hidden="true" style={{ color: 'var(--success)' }} />
                <span>Piste validée{c.reviewed_at ? ` le ${formatDate(c.reviewed_at)}` : ''}{c.company_id ? <> · <Link to={`/clients/${c.company_id}`}>voir l’entreprise dans Clients</Link></> : null}</span>
              </div>
            )}
            {c.status === 'ecarte' && <div className="v-banner info" role="note">Piste exclue{c.reject_reason ? ` : ${c.reject_reason}` : ''}.</div>}
            {d.blockers.length > 0 && (
              <div className="pro-blockers" role="note">
                <b>Bloquée : aucun contact possible</b>, quel que soit le score.
                <ul>{d.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
              </div>
            )}
            <Duplicates d={d} />

            <h3>Score commercial</h3>
            <p className="v-faint v-sm" style={{ margin: '0 0 6px' }}>{d.score == null ? 'Analyse non terminée : score non calculé.' : `${d.score} = somme des ${d.criteria.length} critères`}</p>
            {d.criteria.map((k) => (
              <div className="v-crit" key={k.label}>
                <span>{k.label}</span>
                <div className="v-bar" aria-hidden="true"><i style={{ width: `${k.max ? Math.round((k.points / k.max) * 100) : 0}%` }} /></div>
                <span className="v-num v-sm">{k.points} / {k.max}</span>
              </div>
            ))}

            <h3>Observations</h3>
            <ul className="v-ev-list pro-ev" style={{ listStyle: 'none', padding: 0, margin: 0 }} aria-label="Faits, indices et inconnus">
              {d.evidence.map((e, i) => (
                <li className="v-e" key={i}>
                  <span><span className={`v-tag-ev ${EVIDENCE_LABELS[e.kind].cls}`}>{EVIDENCE_LABELS[e.kind].label}</span></span>
                  <span>{e.label}<span className="v-src">Source : {e.source}</span></span>
                </li>
              ))}
            </ul>

            <h3>Coordonnées</h3>
            <dl className="v-kv">
              <dt>Site</dt><dd>{c.website ?? <span className="v-unknown">Inconnu</span>}</dd>
              <dt>Email</dt><dd>{c.email ? <>{c.email} <AddressBadge address={d.address} />{d.address && d.address.level === 'non_verifiee' && !d.address.suppression && <> <ConfirmAddressButton email={d.address.email} candidateId={c.id} candidateEmail={c.email} name={d.name} /></>}</> : <span className="v-unknown">Aucune adresse</span>}</dd>
              <dt>Téléphone</dt><dd>{c.phone ?? <span className="v-unknown">Inconnu</span>}</dd>
              <dt>Activité</dt><dd>{c.naf_label ?? c.naf_code ?? <span className="v-unknown">Inconnue</span>}</dd>
            </dl>
            <p className="v-faint v-sm" style={{ marginTop: 16 }}>Fiche détaillée de la version 0.13 : <Link to={`/prospection/ancienne/pistes/${id}`}>ancienne interface</Link>.</p>
          </div>
          {!validated && c.status !== 'oppose' && c.status !== 'ecarte' && (
            <>
              {!d.eligibility.ok && (
                <div className="pro-why" id={`why-${id}`}>
                  Validation impossible :
                  <ul>{d.eligibility.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                </div>
              )}
              <div className="v-sheet-f">
                <Button variant="ghost" onClick={exclude}>Exclure…</Button>
                <span className="v-sp" />
                <Button variant="primary" disabled={!d.eligibility.ok} aria-describedby={d.eligibility.ok ? undefined : `why-${id}`} onClick={validate}>Valider la piste</Button>
              </div>
            </>
          )}
        </>
      )}

      {tab === 'message' && <MessageTab d={d} guard={guard} ready={ready} nextId={nextId} onOpen={onOpen} onNext={() => (nextId ? onOpen(nextId) : onClose())} />}

      {tab === 'linkedin' && (
        <div className="v-sheet-b" role="tabpanel" aria-label="LinkedIn">
          <LinkedInActions key={c.id} candidateId={c.id} url={c.linkedin_url} />
        </div>
      )}

      {tab === 'historique' && (
        <div className="v-sheet-b" role="tabpanel" aria-label="Historique">
          <ul className="pro-hist">
            {d.history.map((h, i) => <li key={i}><time dateTime={h.at}>{formatDateTime(h.at)}</time><span>{h.summary}</span></li>)}
          </ul>
        </div>
      )}
    </>
  );
}

function Duplicates({ d }: { d: PisteDetail }) {
  const { ctx, run } = useApp();
  const id = d.candidate.id;
  const inv = { invalidate: ['prospection'] as ('prospection')[] };
  if (d.candidate.company_id) return null;
  if (d.dup === 'rattacher' && d.dupChoice?.choice === 'rattacher') {
    return (
      <div className="v-banner info pro-dup" role="note">
        <Info className="v-i" size={16} aria-hidden="true" />
        <span>À la validation, la piste sera <b>rattachée à « {d.dupChoice.name} »</b> : aucune nouvelle entreprise ne sera créée.</span>
        <Button className="v-act" size="sm" variant="ghost" onClick={() => run(() => setDuplicateChoice(ctx.db, id, null), 'Choix annulé', inv)}>Annuler ce choix</Button>
      </div>
    );
  }
  if (d.dup === 'distinct') {
    return (
      <div className="v-banner info pro-dup" role="note">
        <Info className="v-i" size={16} aria-hidden="true" />
        <span>Vous avez indiqué que ce n’est pas la même entreprise que {d.duplicates.map((x) => `« ${x.name} »`).join(', ')}.</span>
        <Button className="v-act" size="sm" variant="ghost" onClick={() => run(() => setDuplicateChoice(ctx.db, id, null), 'Choix annulé', inv)}>Annuler ce choix</Button>
      </div>
    );
  }
  if (d.dup !== 'a_resoudre') return null;
  return (
    <div className="v-dup pro-dup" role="note" data-testid="dup-box">
      <div className="v-row"><AlertTriangle size={16} aria-hidden="true" style={{ color: 'var(--warning)' }} /><b>Doublon possible : à résoudre avant validation</b></div>
      <ul>
        {d.duplicates.map((x) => <li key={x.companyId}><b>{x.name}</b> <span className="v-faint">· {x.reasons.join(', ')}</span></li>)}
      </ul>
      <div className="v-row v-wrap" style={{ gap: 8 }}>
        {d.duplicates.map((x) => (
          <span key={x.companyId} className="v-row" style={{ gap: 8 }}>
            <Button size="sm" onClick={() => run(() => setDuplicateChoice(ctx.db, id, { attachTo: x.companyId }), `Rattachement à « ${x.name} » choisi`, inv)}>Rattacher à {x.name}</Button>
            <Link className="v-btn v-btn-ghost v-btn-sm" to={`/clients/${x.companyId}`}>Comparer<span className="v-sr"> avec {x.name}</span></Link>
          </span>
        ))}
        <Button size="sm" variant="ghost" onClick={() => run(() => setDuplicateChoice(ctx.db, id, { distinct: true }), 'Noté : entreprise distincte', inv)}>Ce n’est pas la même entreprise</Button>
      </div>
    </div>
  );
}

function MessageTab({ d, guard, ready, nextId, onNext }: { d: PisteDetail; guard: PanelData['guard']; ready: PanelData['ready']; nextId: number | null; onOpen(id: number): void; onNext(): void }) {
  const { ctx, run, confirm, toast } = useApp();
  const c = d.candidate;
  const draft = d.firstEmail;
  const validated = !!c.company_id || c.status === 'ajoute_crm';
  const state = d.messageState;
  const [subject, setSubject] = useState(draft?.subject ?? '');
  const [body, setBody] = useState(draft?.body ?? '');
  const [postpone, setPostpone] = useState(false);
  const [until, setUntil] = useState(nextBusinessDay());
  const [why, setWhy] = useState('');
  useEffect(() => { setSubject(draft?.subject ?? ''); setBody(draft?.body ?? ''); }, [draft?.id, draft?.subject, draft?.body]);
  const dirty = !!draft && (subject !== (draft.subject ?? '') || body !== draft.body);
  const editable = !!draft && draft.status === 'brouillon';
  const inv = { invalidate: ['prospection', 'messagerie'] as ('prospection' | 'messagerie')[] };

  if (!validated) {
    return (
      <div className="v-sheet-b" role="tabpanel" aria-label="Premier message">
        <p className="v-muted v-sm">Le premier message est préparé après la validation de la piste. Rien n’est envoyé sans votre approbation, puis votre clic « Envoyer ».</p>
      </div>
    );
  }
  const step = state === 'envoye' ? 3 : state === 'en_file' ? 2 : 1;
  const approve = async () => {
    if (!draft) return;
    if (dirty) await run(() => updateDraft(ctx.db, draft.id, { subject, body }), undefined, inv);
    const ok = await run(async () => { await approveFirstMessage(ctx.db, c.id, draft.id); return true; }, undefined, inv);
    if (ok) {
      toast('Message approuvé · placé dans la file d’envoi, non envoyé', 'success');
      onNext();
    }
  };
  const doPostpone = async () => {
    const ok = await run(async () => { await postponeFirstMessage(ctx.db, c.id, until, why); return true; }, `Premier message reporté au ${formatDate(until)}`, inv);
    if (ok) { setPostpone(false); onNext(); }
  };
  const send = async () => {
    if (!draft) return;
    if (await confirm({ title: `Envoyer le premier email à ${d.name} ?`, message: `Destinataire : ${draft.recipient ?? c.email ?? '—'}. L’email part maintenant par votre serveur d’envoi ; il ne pourra pas être rappelé.`, confirmLabel: 'Envoyer' }))
      await run(() => sendDraftBySmtp(ctx, draft.id), 'Email accepté par le serveur d’envoi', inv);
  };

  return (
    <>
      <div className="v-sheet-b" role="tabpanel" aria-label="Premier message">
        <ol className="v-flow" aria-label="Étapes du premier message" style={{ listStyle: 'none', padding: 0 }}>
          {[['Approuver', 'par vous, après le validateur'], ['En file d’envoi', 'attend votre clic « Envoyer »'], ['Envoyé', 'accepté par le serveur']].map(([t, s], i) => (
            <li key={t} className={`v-fl ${step === i + 1 ? 'cur' : ''}`} aria-current={step === i + 1 ? 'step' : undefined}>
              <span className="v-n" aria-hidden="true">{i + 1}</span><span><b>{t}</b><br /><span className="v-faint">{s}</span></span>
            </li>
          ))}
        </ol>
        <p className="v-sm" style={{ marginTop: 12 }}>État : <b data-testid="message-state">{state ? MESSAGE_STATE_LABELS[state] : '—'}</b>
          {state === 'reporte' && d.postponed ? ` jusqu’au ${formatDate(d.postponed.until)}${d.postponed.reason ? ` (${d.postponed.reason})` : ''}` : ''}
          {state === 'envoye' && draft?.sent_at ? ` le ${formatDateTime(draft.sent_at)}` : ''}</p>

        {!draft && (
          <>
            <p className="v-muted v-sm">Aucun premier message préparé pour cette piste.</p>
            <Button onClick={() => run(async () => { const n = await generateDrafts(ctx.db, c.id, { ctx }); if (!n) throw new Error('Aucun message n’a pu être préparé (adresse ou offre manquante).'); }, 'Premier message préparé : à relire et approuver', inv)}>Préparer le premier message</Button>
          </>
        )}

        {draft && (
          <>
            <div className="v-field pro-msg-field">
              <label htmlFor={`rc-${draft.id}`}>Destinataire</label>
              <div className="v-row">
                <input id={`rc-${draft.id}`} className="v-input ro" readOnly value={draft.recipient ?? c.email ?? ''} />
                <AddressBadge address={d.address} />
                {d.address && d.address.level === 'non_verifiee' && !d.address.suppression && <ConfirmAddressButton email={d.address.email} candidateId={c.id} candidateEmail={c.email} name={d.name} />}
              </div>
            </div>
            <div className="v-field pro-msg-field">
              <label htmlFor={`sj-${draft.id}`}>Objet</label>
              <input id={`sj-${draft.id}`} className={`v-input ${editable ? '' : 'ro'}`} readOnly={!editable} value={subject} onChange={(e) => setSubject(e.target.value)} />
            </div>
            <div className="v-field pro-msg-field">
              <label htmlFor={`bd-${draft.id}`}>Message{draft.variant ? ` (variante ${draft.variant})` : ''}</label>
              <textarea id={`bd-${draft.id}`} className={`v-textarea ${editable ? '' : 'ro'}`} readOnly={!editable} rows={12} value={body} onChange={(e) => setBody(e.target.value)} />
              {dirty && <span className="v-help">Modifié : le validateur sera relancé à l’enregistrement.</span>}
            </div>
            {dirty && <Button size="sm" style={{ marginTop: 8 }} onClick={() => run(() => updateDraft(ctx.db, draft.id, { subject, body }), 'Message enregistré et revérifié', inv)}>Enregistrer et revérifier</Button>}

            {guard && (guard.ok ? (
              <div className="v-valid" role="status" data-testid="guard-ok">
                <CheckCircle2 className="v-i" size={16} aria-hidden="true" style={{ color: 'var(--success)' }} />
                <span className="v-sm"><b>Validateur d’affirmations :</b> aucune affirmation non prouvée, aucune promesse ni chiffre inventé.</span>
              </div>
            ) : (
              <div className="pro-guard-ko" role="alert" data-testid="guard-ko">
                <AlertTriangle size={16} aria-hidden="true" style={{ color: 'var(--danger)', flex: 'none' }} />
                <div className="v-sm"><b>Validateur d’affirmations : approbation impossible</b><ul>{guard.errors.map((e) => <li key={e}>{e}</li>)}</ul></div>
              </div>
            ))}
            {d.blockers.length > 0 && state !== 'envoye' && (
              <div className="pro-guard-ko" role="note">
                <AlertTriangle size={16} aria-hidden="true" style={{ color: 'var(--danger)', flex: 'none' }} />
                <div className="v-sm"><b>Piste bloquée : premier message non approuvable</b><ul>{d.blockers.map((b) => <li key={b}>{b}</li>)}</ul></div>
              </div>
            )}
            {state === 'en_file' && ready && (
              ready.ok
                ? <p className="v-sm" style={{ marginTop: 12 }}>Envoi possible maintenant, dans les limites du jour.</p>
                : <div className="v-banner warn" role="note" style={{ marginTop: 12 }} data-testid="send-blocked"><AlertTriangle className="v-i" size={16} aria-hidden="true" /><span>Envoi impossible pour l’instant : {ready.reason}</span></div>
            )}
            {postpone && (
              <div className="v-panel" style={{ marginTop: 12 }}>
                <div className="v-panel-b v-stack" style={{ gap: 10 }}>
                  <div className="v-field"><label htmlFor={`pp-${draft.id}`}>Reporter jusqu’au</label><input id={`pp-${draft.id}`} className="v-input" type="date" min={nextBusinessDay()} value={until} onChange={(e) => setUntil(e.target.value)} /></div>
                  <div className="v-field"><label htmlFor={`pw-${draft.id}`}>Motif (facultatif)</label><input id={`pw-${draft.id}`} className="v-input" value={why} onChange={(e) => setWhy(e.target.value)} /></div>
                  <div className="v-row"><Button size="sm" variant="ghost" onClick={() => setPostpone(false)}>Annuler</Button><Button size="sm" onClick={doPostpone}>Confirmer le report</Button></div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
      <div className="v-sheet-f">
        {draft && state === 'a_approuver' && !postpone && <Button variant="ghost" onClick={() => setPostpone(true)}>Reporter…</Button>}
        <span className="v-sp" />
        <Button disabled={state === 'a_approuver' || !nextId} title={state === 'a_approuver' ? 'Approuvez ou reportez d’abord le premier message.' : undefined} onClick={onNext}>Passer à la suivante</Button>
        {state === 'a_approuver' && draft && (
          <Button variant="primary" disabled={!!guard && !guard.ok || d.blockers.length > 0} onClick={approve}>Approuver{nextId ? ' → suivante' : ''}</Button>
        )}
        {state === 'en_file' && ready?.ok && <Button variant="primary" onClick={send}>Envoyer…</Button>}
      </div>
    </>
  );
}

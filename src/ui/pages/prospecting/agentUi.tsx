/** Composants partagés de l'agent de prospection. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarCheck, Copy, ExternalLink, Linkedin, Mail, Phone, Send, ShieldAlert, X } from 'lucide-react';
import { useApp } from '../../core/app';
import { Alert, Badge, Button, Card, Checkbox, Field, Progress } from '../../components/ui';
import { agentRunner, type RunProgress } from '@/domain/prospecting/runner';
import { confirmCandidateEmail, discardDraft, getCandidate, guardInfo, markDraftSent, promoteCandidate, updateDraft, type Candidate, type Draft } from '@/domain/prospecting/candidates';
import { assertCanSend, draftBlockers } from '@/domain/prospecting/sendGuard';
import { SITE_SOURCE_LABELS, SITE_STATE_LABELS, type SiteSource, type SiteState } from '@/domain/prospecting/website';
import { EMAIL_STATUS_LABELS, type EmailStatus } from '@/domain/prospecting/contacts';
import { dueFollowUps, sendDraftBySmtp, sendFollowUpBatch, smtpStatus, type BatchResult } from '@/domain/prospecting/smtp';
import { checkEmail } from '@/domain/prospecting/deliverability';
import { AUDIT_ATTACHED_LINE, hasAudit, sendDraftWithAudit } from '@/domain/prospecting/auditReport';
import { displayName } from '@/domain/prospecting/sirene';
import { useData } from '../../core/app';
import { approveFirstEmail, manualReviewCampaign } from '@/domain/prospecting/conversion';
import { mailtoLink } from '@/domain/emails';
import { formatDate, formatDateTime } from '@/lib/format';

export function useRunner(): RunProgress {
  const [p, setP] = useState<RunProgress>(agentRunner.progress);
  useEffect(() => agentRunner.subscribe(setP), []);
  return p;
}

export function ScoreBadge({ score, large }: { score: number | null; large?: boolean }) {
  if (score == null) return <span className="muted small">—</span>;
  const tone = score >= 70 ? 'success' : score >= 50 ? 'accent' : score >= 35 ? 'warning' : 'neutral';
  return (
    <span className={`badge ${tone}`} style={large ? { fontSize: 20, padding: '6px 12px', fontWeight: 700 } : { fontWeight: 700 }}>
      {score}{large ? <span style={{ fontSize: 12, fontWeight: 500 }}>&nbsp;/ 100</span> : ''}
    </span>
  );
}

const SITE_TONE: Record<SiteState, string> = {
  confirme: 'success', probable: 'info', non_trouve: 'neutral', inaccessible: 'warning', parking: 'warning', contradictoire: 'danger', protege: 'warning',
};

/**
 * Situation du site : état, source et niveau de confiance (détail au survol).
 * Analyse antérieure à cette information : « à réanalyser ».
 */
export function SiteBadge({ c }: { c: Pick<Candidate, 'site_state' | 'site_source' | 'site_confidence' | 'no_site_confirmed_at' | 'site_confirmed_at' | 'extra' | 'website_status'> }) {
  const how = (() => { try { return JSON.parse(c.extra ?? '{}')?.website_how ?? ''; } catch { return ''; } })();
  if (!c.site_state) {
    return <span title="Analyse faite avant la vérification détaillée des sites : relancez l'analyse pour connaître la situation exacte."><Badge tone="neutral">Site : à réanalyser</Badge></span>;
  }
  const st = c.site_state as SiteState;
  const label = st === 'non_trouve' && c.no_site_confirmed_at ? 'Absence de site confirmée' : SITE_STATE_LABELS[st] ?? st;
  const src = c.site_source ? SITE_SOURCE_LABELS[c.site_source as SiteSource] ?? c.site_source : null;
  const detail = [src && `source : ${src}`, c.site_confidence && `confiance ${c.site_confidence}`, c.site_confirmed_at && 'confirmé par vous'].filter(Boolean).join(' · ');
  return (
    <span title={[how, st === 'non_trouve' && !c.no_site_confirmed_at ? "Non trouvé ≠ inexistant : aucun message n'affirmera l'absence de site sans votre confirmation." : ''].filter(Boolean).join('\n')}>
      <Badge tone={st === 'non_trouve' && c.no_site_confirmed_at ? 'success' : SITE_TONE[st] ?? 'neutral'}>{label}</Badge>
      {detail && <span className="small muted"> {detail}</span>}
    </span>
  );
}

/** Fiabilité de l'adresse email retenue. */
export function EmailStatusBadge({ status }: { status: string | null | undefined }) {
  if (!status) return <Badge tone="warning">Adresse à vérifier</Badge>;
  const tone = status === 'confirmee' || status === 'manuelle' ? 'success' : status === 'tiers' ? 'danger' : 'warning';
  return <Badge tone={tone}>{EMAIL_STATUS_LABELS[status as EmailStatus] ?? status}</Badge>;
}

export const CHANNEL: Record<Draft['channel'], { label: string; icon: typeof Mail }> = {
  email: { label: 'Email', icon: Mail },
  linkedin: { label: 'LinkedIn', icon: Linkedin },
  appel: { label: 'Appel', icon: Phone },
};

export const DRAFT_STATUS: Record<Draft['status'], { label: string; tone: string }> = {
  planifie: { label: 'Planifié', tone: 'neutral' },
  brouillon: { label: 'À envoyer', tone: 'warning' },
  approuve: { label: 'Ouvert, à confirmer', tone: 'info' },
  envoye: { label: 'Envoyé', tone: 'success' },
  rejete: { label: 'Écarté', tone: 'neutral' },
  annule: { label: 'Annulé', tone: 'neutral' },
};

export function stepLabel(d: Pick<Draft, 'channel' | 'step'>): string {
  if (d.channel === 'linkedin') return 'Invitation + message';
  if (d.channel === 'appel') return "Script d'appel";
  if (d.step === 30) return 'Réponse au prospect (à relire)';
  return d.step === 0 ? 'Premier email' : `Relance n° ${d.step}`;
}

/**
 * Recherche LinkedIn ouverte dans votre navigateur : le dirigeant (personnes) s'il est connu,
 * sinon la page de l'entreprise (entreprises). Le nom de la ville est omis : il fait échouer la recherche.
 */
export function linkedinSearchUrl(exec: { first_name?: string; last_name?: string } | undefined, companyName: string): string {
  const person = exec ? [exec.first_name, exec.last_name].filter(Boolean).join(' ').trim() : '';
  return person
    ? `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(person)}`
    : `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(companyName)}`;
}

function linkedinParts(body: string): { note: string; message: string } {
  const m = body.match(/INVITATION[^\n]*\n([\s\S]*?)\n\nMESSAGE APRÈS ACCEPTATION :\n([\s\S]*)$/);
  return m ? { note: m[1].trim(), message: m[2].trim() } : { note: body, message: body };
}

/**
 * Carte d'un message : relecture, modification, puis envoi PAR VOUS
 * (messagerie, LinkedIn, téléphone) et confirmation.
 */
export function DraftCard({ draft, candidateName, candidateId, inCrm, linkedinUrl, linkedinSearch, showCandidate }: {
  draft: Draft;
  candidateName: string;
  candidateId: number;
  inCrm: boolean;
  linkedinUrl?: string | null;
  /** Adresse de recherche LinkedIn (cf. linkedinSearchUrl). */
  linkedinSearch?: string;
  showCandidate?: boolean;
}) {
  const { ctx, run, confirm, platform, toast } = useApp();
  const [subject, setSubject] = useState(draft.subject ?? '');
  const [body, setBody] = useState(draft.body);
  const [recipient, setRecipient] = useState(draft.recipient ?? '');
  const [opened, setOpened] = useState(draft.status === 'approuve');
  useEffect(() => {
    setSubject(draft.subject ?? '');
    setBody(draft.body);
    setRecipient(draft.recipient ?? '');
  }, [draft.id, draft.updated_at]);
  const editable = ['brouillon', 'approuve', 'planifie'].includes(draft.status);
  const { data: smtp } = useData((c) => (draft.channel === 'email' ? smtpStatus(c) : Promise.resolve({ ready: false })), [draft.channel]);
  // Jamais de pièce jointe dans un premier email (réputation de l'adresse d'envoi, confiance du destinataire).
  const canAttach = draft.channel === 'email' && (draft.step === 20 || draft.step === 21) && editable;
  const { data: cand } = useData((c) => getCandidate(c.db, candidateId), [candidateId, draft.updated_at]);
  // Pilote : premier email à approuver explicitement après relecture, prospect validé au préalable.
  const { data: pilot } = useData((c) => manualReviewCampaign(c.db, draft), [draft.id, draft.campaign_id, draft.step]);
  const pilotPending = !!pilot && draft.status === 'brouillon';
  const guard = guardInfo(draft);
  const blockers = draft.channel === 'email' && cand ? draftBlockers(draft, cand, draft.recipient, draft.step) : guard.errors;
  const { data: auditOk } = useData((c) => (canAttach ? hasAudit(c, candidateId) : Promise.resolve(false)), [canAttach, candidateId]);
  const [attach, setAttach] = useState(false);
  const toggleAttach = (on: boolean) => {
    setAttach(on);
    if (on && !body.includes(AUDIT_ATTACHED_LINE)) {
      // Phrase insérée avant la proposition de rendez-vous (dernier paragraphe avant la signature si possible).
      const parts = body.split('\n\n');
      parts.splice(Math.min(2, parts.length), 0, AUDIT_ATTACHED_LINE);
      setBody(parts.join('\n\n'));
    }
    if (!on) setBody(body.replace(`${AUDIT_ATTACHED_LINE}\n\n`, '').replace(`\n\n${AUDIT_ATTACHED_LINE}`, ''));
  };
  const sendNow = async () => {
    if (!recipient.trim()) return toast("Indiquez l'adresse du destinataire.", 'error');
    const ok = await confirm({ title: 'Envoyer cet email ?', message: `À : ${recipient.trim()}\nObjet : ${subject}${attach ? '\nPièce jointe : audit offert (PDF)' : ''}\n\nL'email part immédiatement depuis votre adresse${draft.step === 0 ? ' ; les relances (emails et appels) seront planifiées' : ''}.`, confirmLabel: 'Envoyer' });
    if (!ok) return;
    if (!(await save()) || !(await ensureCrm())) return;
    const res = await run(() => (attach && draft.step !== 0 ? sendDraftWithAudit(ctx, draft.id) : sendDraftBySmtp(ctx, draft.id)));
    if (!res) return;
    const what = attach ? 'Email et audit envoyés' : 'Email envoyé';
    toast(`${what}${res.sentCopy ? ` (copie dans « ${res.sentCopy} »)` : ''}${draft.step === 0 ? ' — relances planifiées' : ''}`, 'success');
    if (res.warning) toast(res.warning, 'error');
  };
  const dirty = subject !== (draft.subject ?? '') || body !== draft.body || recipient !== (draft.recipient ?? '');
  const Icon = CHANNEL[draft.channel].icon;

  const save = async () => {
    if (!dirty) return true;
    return !!(await run(async () => { await updateDraft(ctx.db, draft.id, { subject: draft.channel === 'email' ? subject : undefined, body, recipient: draft.channel === 'email' ? recipient : undefined }); return true; }));
  };

  /** Validation humaine : le prospect entre dans le CRM avant le premier envoi. */
  const ensureCrm = async () => {
    if (inCrm) return true;
    const ok = await confirm({ title: 'Valider ce prospect', message: `${candidateName} sera ajouté à votre CRM (fiche prospect, contact, carte dans le pipeline) avant l'envoi. Confirmez-vous ?`, confirmLabel: 'Valider et ajouter au CRM' });
    if (!ok) return false;
    return !!(await run(() => promoteCandidate(ctx, candidateId), 'Prospect ajouté au CRM'));
  };

  const open = async () => {
    if (!(await save()) || !(await ensureCrm())) return;
    if (draft.channel === 'email') {
      if (!recipient.trim()) return toast("Indiquez l'adresse du destinataire.", 'error');
      // Mêmes garde-fous que l'envoi direct (suspension, plafonds, validateur, adresse, doublons, réponses).
      if (!(await run(async () => { await assertCanSend(ctx, draft.id); return true; }))) return;
      await platform.copyText(body).catch(() => undefined);
      await ctx.db.run("UPDATE outreach_drafts SET status = 'approuve', approved_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status = 'brouillon'", [draft.id]);
      await platform.openUrl(mailtoLink(recipient.trim(), subject, body));
      toast('Message ouvert dans votre messagerie (texte aussi copié). Envoyez-le, puis confirmez ici.', 'info');
    } else if (draft.channel === 'linkedin') {
      await platform.copyText(linkedinParts(body).note);
      await ctx.db.run("UPDATE outreach_drafts SET status = 'approuve', approved_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status = 'brouillon'", [draft.id]);
      const url = linkedinUrl || linkedinSearch || linkedinSearchUrl(undefined, candidateName);
      await platform.openUrl(url);
      toast("Note d'invitation copiée. Sur LinkedIn : « Se connecter » → « Ajouter une note » → coller.", 'info');
    } else {
      await ctx.db.run("UPDATE outreach_drafts SET status = 'approuve', approved_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status = 'brouillon'", [draft.id]);
      if (draft.recipient) await platform.openUrl(`tel:${draft.recipient.replace(/[^\d+]/g, '')}`).catch(() => undefined);
    }
    setOpened(true);
    run(async () => undefined);
  };

  const sent = async () => {
    const note = draft.channel === 'appel' ? await confirm({ title: 'Appel passé', message: "Résumé de l'appel (facultatif). Si un rendez-vous a été fixé, indiquez-le ensuite avec « Rendez-vous pris ».", confirmLabel: 'Enregistrer', input: { label: 'Résumé', multiline: true } }) : 'ok';
    if (note === false) return;
    await run(() => markDraftSent(ctx, draft.id, { note: draft.channel === 'appel' && note !== 'ok' ? note : undefined }), draft.channel === 'email' && draft.step === 0 ? 'Envoi enregistré — relances planifiées' : 'Envoi enregistré');
  };

  return (
    <div className="card" style={{ padding: 14 }}>
      <div className="row wrap" style={{ marginBottom: 10 }}>
        <Icon size={16} />
        <span className="strong">{CHANNEL[draft.channel].label}</span>
        <span className="muted small">· {stepLabel(draft)}</span>
        {showCandidate && <Link to={`/agent/prospects/${candidateId}`} className="small strong">{candidateName}</Link>}
        <span className="grow" />
        {draft.scheduled_for && draft.status === 'planifie' && <span className="small muted">prévu le {formatDate(draft.scheduled_for)}</span>}
        {draft.sent_at && <span className="small muted">envoyé le {formatDateTime(draft.sent_at)}</span>}
        <Badge tone={DRAFT_STATUS[draft.status].tone} plain>{DRAFT_STATUS[draft.status].label}</Badge>
      </div>
      {draft.channel === 'email' && (
        <div className="grid-2" style={{ marginBottom: 8 }}>
          <Field label={<span className="row" style={{ gap: 6, alignItems: 'center' }}>Destinataire {draft.recipient && <EmailCheckBadge email={draft.recipient} />}</span>}><input className="input" value={recipient} disabled={!editable} onChange={(e) => setRecipient(e.target.value)} placeholder="contact@entreprise.fr" /></Field>
          <Field label="Objet"><input className="input" value={subject} disabled={!editable} onChange={(e) => setSubject(e.target.value)} /></Field>
        </div>
      )}
      {draft.channel === 'appel' && draft.recipient && <div className="small" style={{ marginBottom: 6 }}>Numéro : <b>{draft.recipient}</b></div>}
      {cand && draft.step === 0 && editable && (
        <div className="row wrap small" style={{ gap: 8, marginBottom: 8, alignItems: 'center' }}>
          <SiteBadge c={cand} />
          {draft.channel === 'email' && <EmailStatusBadge status={cand.email && recipient.trim().toLowerCase() === cand.email.toLowerCase() ? cand.email_status : 'manuelle'} />}
          {draft.generator && <span className="muted">· {draft.generator === 'ia' ? 'rédigé par l’IA' : draft.generator === 'modele_secours' ? 'modèle intégré (texte de l’IA refusé)' : 'modèle intégré'}</span>}
        </div>
      )}
      {editable && blockers.length > 0 && (
        <Alert tone="danger">
          <div className="row" style={{ gap: 6, alignItems: 'center' }}><ShieldAlert size={14} /> <b>Envoi bloqué</b></div>
          <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{blockers.map((e) => <li key={e}>{e}</li>)}</ul>
          {cand && draft.channel === 'email' && cand.email && !['confirmee', 'manuelle'].includes(cand.email_status ?? '') && recipient.trim().toLowerCase() === cand.email.toLowerCase() && (
            <div style={{ marginTop: 6 }}>
              <Button size="sm" onClick={async () => { const ok = await confirm({ title: "Confirmer l'adresse", message: `Avez-vous vérifié que ${cand.email} appartient bien à ${candidateName} (et pas à un prestataire, une agence ou un homonyme) ?`, confirmLabel: 'Oui, adresse vérifiée' }); if (ok) await run(() => confirmCandidateEmail(ctx.db, candidateId), 'Adresse confirmée'); }}>Confirmer l'adresse</Button>
            </div>
          )}
        </Alert>
      )}
      {editable && guard.fallback.length > 0 && blockers.length === 0 && (
        <div className="small muted" style={{ marginBottom: 8 }} title={guard.fallback.join('\n')}>Texte de l'IA refusé par le validateur ({guard.fallback.length} raison{guard.fallback.length > 1 ? 's' : ''}, au survol) : modèle intégré utilisé.</div>
      )}
      <textarea className="input" rows={draft.channel === 'email' ? 14 : 10} value={body} disabled={!editable} onChange={(e) => setBody(e.target.value)} style={{ fontFamily: 'inherit', lineHeight: 1.45 }} aria-label="Texte du message" />
      {canAttach && auditOk && draft.status !== 'planifie' && (
        <div className="row" style={{ marginTop: 8, gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {smtp?.ready
            ? <Checkbox checked={attach} onChange={toggleAttach} label={<span>Joindre l'<b>audit offert</b> en PDF (et le ranger dans la fiche client)</span>} />
            : <span className="small muted">Astuce : téléchargez l'audit offert (PDF) depuis la fiche du prospect et joignez-le à votre email.</span>}
          <Button size="sm" variant="ghost" onClick={() => run(async () => { const { renderAuditPdf } = await import('@/domain/prospecting/auditReport'); const r = await renderAuditPdf(ctx, candidateId); await platform.saveFile(r.filename, r.bytes, { label: 'PDF', extensions: ['pdf'] }); return true; })}>Voir l'audit (PDF)</Button>
        </div>
      )}
      {editable && draft.status !== 'planifie' && (
        <div className="row wrap" style={{ marginTop: 10 }}>
          {dirty && <Button size="sm" onClick={save}>Enregistrer les modifications</Button>}
          {pilotPending && <Button size="sm" variant="primary" icon={CalendarCheck} disabled={blockers.length > 0 || dirty} title={dirty ? 'Enregistrez d’abord vos modifications' : `Campagne pilote « ${pilot!.name} » : approbation requise avant envoi`} onClick={() => run(() => approveFirstEmail(ctx.db, draft.id), 'Premier email approuvé')}>Approuver ce premier email</Button>}
          {!!pilot && !!cand && !cand.reviewed_at && <span className="small muted">Prospect à valider dans la campagne avant envoi.</span>}
          {draft.channel === 'email' && smtp?.ready && <Button size="sm" variant="accent" icon={Send} onClick={sendNow} disabled={blockers.length > 0 || pilotPending}>Envoyer</Button>}
          <Button size="sm" disabled={pilotPending} variant={opened || (draft.channel === 'email' && smtp?.ready) ? 'default' : 'primary'} icon={draft.channel === 'email' ? Send : draft.channel === 'linkedin' ? ExternalLink : Phone} onClick={open}>
            {draft.channel === 'email' ? 'Ouvrir dans ma messagerie' : draft.channel === 'linkedin' ? 'Copier la note et ouvrir LinkedIn' : 'Appeler'}
          </Button>
          {draft.channel === 'linkedin' && <Button size="sm" icon={Copy} onClick={async () => { await platform.copyText(linkedinParts(body).message); toast('Message après acceptation copié', 'success'); }}>Copier le message</Button>}
          {draft.channel === 'email' && <Button size="sm" icon={Copy} onClick={async () => { await platform.copyText(body); toast('Texte copié', 'success'); }}>Copier</Button>}
          {opened && <Button size="sm" variant="accent" icon={CalendarCheck} onClick={sent}>{draft.channel === 'appel' ? 'Appel passé' : draft.channel === 'email' ? "J'ai envoyé l'email" : "J'ai envoyé le message"}</Button>}
          <span className="grow" />
          <Button size="sm" variant="ghost" icon={X} onClick={async () => { const ok = await confirm({ title: 'Écarter ce message', message: 'Ce message ne sera pas envoyé.', confirmLabel: 'Écarter' }); if (ok) await run(() => discardDraft(ctx.db, draft.id)); }}>Écarter</Button>
        </div>
      )}
      {editable && draft.status === 'planifie' && <div className="small muted" style={{ marginTop: 8 }}>Cette relance passera dans « À envoyer » le {formatDate(draft.scheduled_for)}, sauf si le prospect répond avant.</div>}
    </div>
  );
}

/** Badge de vérification de l'adresse (syntaxe, domaine qui reçoit les emails). */
export function EmailCheckBadge({ email }: { email: string }) {
  const { data } = useData((c) => (email.trim() ? checkEmail(c, email) : Promise.resolve(null)), [email]);
  if (!data) return null;
  const tone = data.level === 'ok' ? 'success' : data.level === 'warn' ? 'warning' : 'danger';
  const label = data.level === 'ok' ? 'Adresse vérifiée' : data.level === 'warn' ? 'Adresse incertaine' : 'Adresse invalide';
  return <span title={data.reasons.join('\n')}><Badge tone={tone}>{label}</Badge></span>;
}

/** Relances du jour : relecture rapide, sélection, envoi en une fois. */
export function FollowUpBatch() {
  const { ctx, confirm, toast, invalidate } = useApp();
  const { data: due } = useData((c) => dueFollowUps(c), []);
  const { data: smtp } = useData((c) => smtpStatus(c), []);
  const [picked, setPicked] = useState<Set<number> | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<BatchResult | null>(null);
  if (!due?.length && !result) return null;
  const list = due ?? [];
  const sel = picked ?? new Set(list.filter((d) => d.recipient).map((d) => d.id));
  const toggle = (id: number, on: boolean) => {
    const n = new Set(sel);
    if (on) n.add(id); else n.delete(id);
    setPicked(n);
  };
  const send = async () => {
    const ids = list.filter((d) => sel.has(d.id)).map((d) => d.id);
    if (!ids.length) return;
    const ok = await confirm({ title: `Envoyer ${ids.length} relance${ids.length > 1 ? 's' : ''} ?`, message: `Les réponses sont d'abord vérifiées dans votre boîte mail (relances bloquées si la lecture échoue). Les emails partent ensuite depuis votre adresse, espacés selon votre réglage, dans la limite des plafonds du jour. Les adresses invalides sont automatiquement écartées.`, confirmLabel: 'Envoyer' });
    if (!ok) return;
    setResult(null);
    setProgress({ done: 0, total: ids.length });
    try {
      const r = await sendFollowUpBatch(ctx, ids, { onProgress: (done, total) => setProgress({ done, total }) });
      setResult(r);
      toast(`${r.sent} relance${r.sent > 1 ? 's' : ''} envoyée${r.sent > 1 ? 's' : ''}${r.failed.length ? `, ${r.failed.length} en échec` : ''}`, r.failed.length ? 'error' : 'success');
      if (r.copyWarning) toast(r.copyWarning, 'error');
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      setProgress(null);
      setPicked(null);
      invalidate();
    }
  };
  return (
    <Card title={`Relances du jour (${list.length})`}>
      <div className="col" style={{ gap: 10 }}>
        {!smtp?.ready && <Alert tone="warning">Envoi groupé indisponible : {smtp?.reason ?? '…'} Vous pouvez toujours envoyer chaque relance ci-dessous depuis votre messagerie.</Alert>}
        {list.map((d) => (
          <div key={d.id} className="col" style={{ gap: 4, borderBottom: '1px solid var(--border)', paddingBottom: 6 }}>
            <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <Checkbox checked={sel.has(d.id)} onChange={(v) => toggle(d.id, v)} label={<b>{displayName({ name: d.candidate_name, enseigne: d.candidate_enseigne })}</b>} />
              <span className="small muted">Relance {d.step} · {d.recipient || 'adresse manquante'}</span>
              {d.recipient && <EmailCheckBadge email={d.recipient} />}
              <button className="btn ghost sm" onClick={() => setOpen(open === d.id ? null : d.id)}>{open === d.id ? 'Masquer' : 'Aperçu'}</button>
            </div>
            {open === d.id && <div className="small" style={{ whiteSpace: 'pre-wrap', background: 'var(--surface-2, #f6f6f6)', padding: 8, borderRadius: 6 }}><b>{d.subject}</b>{'\n\n'}{d.body}</div>}
          </div>
        ))}
        {progress && <div className="col" style={{ gap: 4 }}><Progress value={(progress.done / progress.total) * 100} /><span className="small muted">Envoi {progress.done}/{progress.total}…</span></div>}
        {result && (
          <Alert tone={result.failed.length ? 'warning' : 'success'}>
            {result.sent} envoyée(s).{result.failed.map((f) => <div key={f.id}>{f.name} : {f.error}</div>)}
          </Alert>
        )}
        <div className="row" style={{ gap: 8 }}>
          <Button variant="primary" icon={Send} disabled={!smtp?.ready || !!progress || !list.some((d) => sel.has(d.id))} onClick={send}>
            Envoyer les {list.filter((d) => sel.has(d.id)).length} relances sélectionnées
          </Button>
        </div>
      </div>
    </Card>
  );
}

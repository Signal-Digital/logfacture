/** Composants partagés de l'agent de prospection. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarCheck, Copy, ExternalLink, Linkedin, Mail, Phone, Send, X } from 'lucide-react';
import { useApp } from '../../core/app';
import { Badge, Button, Field } from '../../components/ui';
import { agentRunner, type RunProgress } from '@/domain/prospecting/runner';
import { discardDraft, markDraftSent, promoteCandidate, updateDraft, type Draft } from '@/domain/prospecting/candidates';
import { sendDraftBySmtp, smtpStatus } from '@/domain/prospecting/smtp';
import { useData } from '../../core/app';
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
  const sendNow = async () => {
    if (!recipient.trim()) return toast("Indiquez l'adresse du destinataire.", 'error');
    const ok = await confirm({ title: 'Envoyer cet email ?', message: `À : ${recipient.trim()}\nObjet : ${subject}\n\nL'email part immédiatement depuis votre adresse ; les relances seront planifiées.`, confirmLabel: 'Envoyer' });
    if (!ok) return;
    if (!(await save()) || !(await ensureCrm())) return;
    await run(() => sendDraftBySmtp(ctx, draft.id), 'Email envoyé — relances planifiées');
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
          <Field label="Destinataire"><input className="input" value={recipient} disabled={!editable} onChange={(e) => setRecipient(e.target.value)} placeholder="contact@entreprise.fr" /></Field>
          <Field label="Objet"><input className="input" value={subject} disabled={!editable} onChange={(e) => setSubject(e.target.value)} /></Field>
        </div>
      )}
      {draft.channel === 'appel' && draft.recipient && <div className="small" style={{ marginBottom: 6 }}>Numéro : <b>{draft.recipient}</b></div>}
      <textarea className="input" rows={draft.channel === 'email' ? 14 : 10} value={body} disabled={!editable} onChange={(e) => setBody(e.target.value)} style={{ fontFamily: 'inherit', lineHeight: 1.45 }} aria-label="Texte du message" />
      {editable && draft.status !== 'planifie' && (
        <div className="row wrap" style={{ marginTop: 10 }}>
          {dirty && <Button size="sm" onClick={save}>Enregistrer les modifications</Button>}
          {draft.channel === 'email' && smtp?.ready && <Button size="sm" variant="accent" icon={Send} onClick={sendNow}>Envoyer</Button>}
          <Button size="sm" variant={opened || (draft.channel === 'email' && smtp?.ready) ? 'default' : 'primary'} icon={draft.channel === 'email' ? Send : draft.channel === 'linkedin' ? ExternalLink : Phone} onClick={open}>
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

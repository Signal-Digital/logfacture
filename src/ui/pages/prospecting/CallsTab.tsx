/**
 * Session d'appels du jour : un prospect à la fois, son numéro, les points de
 * l'audit à citer, le script, et l'issue de l'appel en un clic.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarCheck, Clock, Phone, PhoneOff, ThumbsDown, Ban, SkipForward } from 'lucide-react';
import { useApp, useData } from '../../core/app';
import { Badge, Button, Card, Empty, Field, Loading, Modal } from '../../components/ui';
import { DateInput, DateTimeInput } from '../../components/inputs';
import { CALL_OUTCOMES, MAX_CALL_ATTEMPTS, callQueue, logCall, type CallItem, type CallOutcome } from '@/domain/prospecting/calls';
import { formatDate } from '@/lib/format';

export function CallsTab() {
  const { ctx, run, confirm, toast } = useApp();
  const { data, loading } = useData((c) => callQueue(c.db), []);
  const [skipped, setSkipped] = useState<number[]>([]);
  const [modal, setModal] = useState<{ item: CallItem; outcome: 'rdv' | 'rappeler' } | null>(null);
  const [note, setNote] = useState('');
  const [showScript, setShowScript] = useState(true);
  if (loading && !data) return <Loading />;
  const list = data ?? [];
  const queue = [...list.filter((x) => !skipped.includes(x.draft.id)), ...list.filter((x) => skipped.includes(x.draft.id))];
  const cur = queue[0];

  const done = async (item: CallItem, outcome: CallOutcome, at?: string) => {
    if (outcome === 'stop') {
      const ok = await confirm({ title: 'Ne plus contacter ?', message: `${item.name} sera ajouté à la liste d'opposition : plus aucun message ni appel.`, confirmLabel: 'Confirmer', danger: true });
      if (!ok) return;
    }
    const r = await run(() => logCall(ctx, item.draft.id, outcome, { at, note }));
    if (r) {
      setNote('');
      setModal(null);
      setSkipped((s) => s.filter((x) => x !== item.draft.id));
      toast(r.message, 'success');
    }
  };

  if (!cur) {
    return <Empty icon={Phone} title="Aucun appel à passer aujourd'hui" text="Les relances téléphoniques apparaissent ici le jour prévu (par défaut 2 et 7 jours après l'email). Les premiers appels des prospects à valider aussi." />;
  }

  const relances = list.filter((x) => x.kind === 'relance').length;
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <Badge tone="info">{list.length} appel{list.length > 1 ? 's' : ''} à passer</Badge>
        {relances > 0 && <Badge tone="neutral">{relances} relance{relances > 1 ? 's' : ''} après email</Badge>}
        <span className="muted small">Ordre : relances après l'email d'abord, puis premiers appels par score.</span>
      </div>

      <Card
        title={<span className="row" style={{ gap: 8 }}>{cur.name}{cur.city && <span className="muted">— {cur.city}</span>}{cur.kind === 'relance' ? <Badge tone="info">Relance après email</Badge> : <Badge tone="neutral">Premier appel</Badge>}{cur.attempts > 0 && <Badge tone="warning">{cur.attempts} essai{cur.attempts > 1 ? 's' : ''} sans réponse</Badge>}</span>}
        actions={<Link className="btn sm ghost" to={`/agent/prospects/${cur.candidateId}`}>Ouvrir la fiche</Link>}
      >
        <div className="col" style={{ gap: 14 }}>
          <div className="row wrap" style={{ gap: 18, alignItems: 'center' }}>
            <a href={`tel:${cur.phone.replace(/\s/g, '')}`} className="btn primary" style={{ fontSize: 18 }}><Phone size={18} /> {cur.phone}</a>
            <div>
              {cur.contact ? <div><b>{cur.contact}</b>{cur.role && <span className="muted"> — {cur.role}</span>}</div> : <div className="muted">Dirigeant non identifié : demandez le responsable.</div>}
              <div className="small muted">
                {cur.emailSentAt ? `Email envoyé le ${formatDate(cur.emailSentAt)}` : 'Aucun email envoyé pour l\'instant'}
                {cur.website ? <> · <a href={cur.website} target="_blank" rel="noreferrer">{cur.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a></> : ' · pas de site'}
                {cur.score != null && <> · score {cur.score}/100</>}
              </div>
            </div>
          </div>

          {cur.pitches.length > 0 && (
            <div>
              <div className="small muted" style={{ marginBottom: 4 }}>À citer (audit) :</div>
              <ul style={{ margin: 0, paddingLeft: 18 }}>{cur.pitches.map((p) => <li key={p}>{p}</li>)}</ul>
            </div>
          )}

          <div>
            <button className="chip" onClick={() => setShowScript(!showScript)}>{showScript ? 'Masquer le script' : 'Afficher le script'}</button>
            {showScript && <pre className="small" style={{ whiteSpace: 'pre-wrap', marginTop: 8, padding: 12, background: 'var(--bg-subtle, rgba(127,127,127,.08))', borderRadius: 8, maxHeight: 320, overflow: 'auto' }}>{cur.draft.body}</pre>}
          </div>

          <Field label="Note (facultative, ajoutée à la fiche du CRM)">
            <textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex. : rappeler après 17 h, a déjà un prestataire…" />
          </Field>

          <div className="row wrap" style={{ gap: 8 }}>
            <Button variant="primary" icon={CalendarCheck} onClick={() => setModal({ item: cur, outcome: 'rdv' })}>{CALL_OUTCOMES.rdv}</Button>
            <Button icon={Clock} onClick={() => setModal({ item: cur, outcome: 'rappeler' })}>{CALL_OUTCOMES.rappeler}</Button>
            <Button icon={PhoneOff} onClick={() => done(cur, 'injoignable')} title={`Nouvel essai dans 2 jours ouvrés (${MAX_CALL_ATTEMPTS} essais au maximum)`}>{CALL_OUTCOMES.injoignable}</Button>
            <Button icon={ThumbsDown} onClick={() => done(cur, 'pas_interesse')}>{CALL_OUTCOMES.pas_interesse}</Button>
            <Button variant="ghost" icon={Ban} onClick={() => done(cur, 'stop')}>{CALL_OUTCOMES.stop}</Button>
            <Button variant="ghost" icon={SkipForward} onClick={() => setSkipped((s) => [...s.filter((x) => x !== cur.draft.id), cur.draft.id])} disabled={queue.length < 2}>Passer</Button>
          </div>
          <div className="small muted">
            « RDV pris » : rendez-vous dans le CRM, relances annulées, confirmation écrite et rappel de la veille préparés (à valider). « Pas joignable » : nouvel essai dans 2 jours ouvrés, puis l'appel est retiré après {MAX_CALL_ATTEMPTS} essais (les emails continuent).
          </div>
        </div>
      </Card>

      {queue.length > 1 && (
        <Card title="Ensuite">
          <div className="col" style={{ gap: 6 }}>
            {queue.slice(1, 15).map((x) => (
              <div key={x.draft.id} className="row between small list-row">
                <span><b>{x.name}</b>{x.city && <span className="muted"> — {x.city}</span>}</span>
                <span className="muted">{x.kind === 'relance' ? 'relance' : 'premier appel'}{x.score != null ? ` · ${x.score}/100` : ''}</span>
              </div>
            ))}
            {queue.length > 15 && <div className="small muted">… et {queue.length - 15} autre(s).</div>}
          </div>
        </Card>
      )}

      {modal && <WhenModal item={modal.item} outcome={modal.outcome} onClose={() => setModal(null)} onSave={(at) => done(modal.item, modal.outcome, at)} />}
    </div>
  );
}

function WhenModal({ item, outcome, onClose, onSave }: { item: CallItem; outcome: 'rdv' | 'rappeler'; onClose: () => void; onSave: (at: string) => Promise<void> }) {
  const [at, setAt] = useState<string | null>(null);
  return (
    <Modal
      title={outcome === 'rdv' ? `Rendez-vous avec ${item.name}` : `Rappeler ${item.name}`}
      onClose={onClose}
      footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={!at} onClick={() => at && onSave(at)}>Enregistrer</Button></>}
    >
      {outcome === 'rdv' ? (
        <Field label="Date et heure du rendez-vous" help="Le rendez-vous est ajouté au CRM ; une confirmation et un rappel la veille sont préparés (envoi après votre validation).">
          <DateTimeInput value={at} onChange={setAt} />
        </Field>
      ) : (
        <Field label="Rappeler le" help="L'appel réapparaîtra dans cette liste ce jour-là (jour ouvré).">
          <DateInput value={at} onChange={setAt} min={new Date().toISOString().slice(0, 10)} />
        </Field>
      )}
    </Modal>
  );
}

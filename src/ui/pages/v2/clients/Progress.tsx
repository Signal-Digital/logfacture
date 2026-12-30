/**
 * Avancement commercial d'une fiche (Nouveau → À contacter → Contacté → RDV →
 * Devis → Gagné, plus À recontacter et Perdu), modifiable depuis la liste
 * Clients et la fiche. Même échelle et même moteur que l'ancienne interface
 * (`setCommercialStatus`) : l'opportunité du pipeline suit automatiquement.
 */
import { useState } from 'react';
import { useApp } from '../../../core/app';
import type { Domain } from '../../../core/query';
import { Button, Dialog } from '../../../ds/components';
import { COMMERCIAL_STATUS_DEFS, LOST_REASONS, setCommercialStatus, statusDef, type CommercialStatus } from '@/domain/prospectStatus';
import { addDays, today } from '@/lib/format';

const INVALIDATE: Domain[] = ['clients', 'opportunites', 'accueil', 'objectifs'];

export function ProgressDot({ status }: { status: string }) {
  return <span className="cli-dot" style={{ background: statusDef(status).color }} aria-hidden="true" />;
}

/** Liste déroulante d'avancement ; les statuts qui demandent une précision ouvrent une fenêtre. */
export function ProgressSelect({ companyId, name, status, label }: { companyId: number; name: string; status: string; label?: string }) {
  const { ctx, run } = useApp();
  const [pending, setPending] = useState<CommercialStatus | null>(null);
  const cur = statusDef(status);
  const change = async (next: CommercialStatus) => {
    if (next === cur.key) return;
    if (next === 'perdu' || next === 'a_recontacter' || next === 'client') { setPending(next); return; }
    await run(() => setCommercialStatus(ctx.db, companyId, next, { source: 'liste Clients' }), `${name} : ${statusDef(next).label}`, { invalidate: INVALIDATE });
  };
  return (
    <span className="cli-progress">
      <ProgressDot status={cur.key} />
      <select className="v-select cli-progress-sel" aria-label={label ?? `Avancement de ${name}`} value={cur.key} title={cur.hint}
        onChange={(e) => change(e.target.value as CommercialStatus)} onClick={(e) => e.stopPropagation()}>
        {COMMERCIAL_STATUS_DEFS.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
      </select>
      {pending && <ProgressDialog companyId={companyId} name={name} status={pending} onClose={() => setPending(null)} />}
    </span>
  );
}

function ProgressDialog({ companyId, name, status, onClose }: { companyId: number; name: string; status: CommercialStatus; onClose: () => void }) {
  const { ctx, run } = useApp();
  const lost = status === 'perdu';
  const won = status === 'client';
  const [reason, setReason] = useState(LOST_REASONS[0]);
  const [other, setOther] = useState('');
  const [date, setDate] = useState(addDays(today(), 30));
  const [amount, setAmount] = useState('');
  const cents = Math.round(Number(amount.replace(/\s/g, '').replace(',', '.')) * 100);
  const amountBad = amount.trim() !== '' && (!Number.isFinite(cents) || cents < 0);
  const dateBad = !lost && !won && !/^\d{4}-\d{2}-\d{2}$/.test(date);
  const save = async () => {
    const ok = await run(async () => {
      if (won) await setCommercialStatus(ctx.db, companyId, status, { signedCents: amount.trim() ? cents : null, source: 'liste Clients' });
      else if (lost) await setCommercialStatus(ctx.db, companyId, status, { reason: reason === 'Autre' ? other : reason, source: 'liste Clients' });
      else await setCommercialStatus(ctx.db, companyId, status, { followUpDate: date, reason: other.trim() || null, source: 'liste Clients' });
      return true;
    }, `${name} : ${statusDef(status).label}`, { invalidate: INVALIDATE });
    if (ok) onClose();
  };
  const title = won ? `« ${name} » : client gagné` : lost ? `Marquer « ${name} » comme perdu` : `« ${name} » à recontacter`;
  return (
    <Dialog title={title} onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={amountBad || dateBad || (lost && reason === 'Autre' && !other.trim())} onClick={save}>Valider</Button></>}>
      <div className="v-stack">
        {won && (
          <div className="v-field">
            <label htmlFor="pg-amount">Montant signé (HT, en €)</label>
            <input id="pg-amount" className="v-input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Ex. 1 500" data-autofocus />
            <span className="v-help">La fiche devient client et l’affaire passe en « gagnée ». Laissez vide si un devis accepté existe déjà. Aucun devis ni aucune facture n’est créé.</span>
            {amountBad && <span className="v-help" role="alert">Montant invalide.</span>}
          </div>
        )}
        {lost && (
          <>
            <div className="v-field">
              <label htmlFor="pg-reason">Motif</label>
              <select id="pg-reason" className="v-select" value={reason} onChange={(e) => setReason(e.target.value)} data-autofocus>
                {LOST_REASONS.map((r) => <option key={r}>{r}</option>)}
              </select>
            </div>
            {reason === 'Autre' && <div className="v-field"><label htmlFor="pg-other">Précisez</label><input id="pg-other" className="v-input" value={other} onChange={(e) => setOther(e.target.value)} /></div>}
            <p className="v-sm v-faint">La fiche et son historique sont conservés ; vous pourrez la réactiver à tout moment.</p>
          </>
        )}
        {!won && !lost && (
          <>
            <div className="v-field">
              <label htmlFor="pg-date">Date de relance</label>
              <input id="pg-date" type="date" className="v-input" min={today()} value={date} onChange={(e) => setDate(e.target.value)} data-autofocus />
              <span className="v-help">Une relance est ajoutée à vos activités à cette date.</span>
            </div>
            <div className="v-field"><label htmlFor="pg-note">Note (facultatif)</label><input id="pg-note" className="v-input" value={other} onChange={(e) => setOther(e.target.value)} placeholder="Rappeler après la saison…" /></div>
          </>
        )}
      </div>
    </Dialog>
  );
}

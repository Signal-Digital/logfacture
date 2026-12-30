/**
 * Preuve de l'adresse exacte (publiée / confirmée par vous / boîte vérifiée),
 * blocage éventuel (exclue, quarantaine) et confirmation manuelle avec la source.
 */
import { useState } from 'react';
import { useApp } from '../../../core/app';
import type { Domain } from '../../../core/query';
import { Button, Dialog, Pill } from '../../../ds/components';
import { ADDRESS_EVIDENCE_HELP, ADDRESS_EVIDENCE_LABELS, SUPPRESSION_LABELS, confirmAddress, type AddressCheck, type Suppression } from '@/domain/prospecting/addressSafety';
import { confirmCandidateEmail } from '@/domain/prospecting/candidates';

const INV: Domain[] = ['prospection', 'messagerie', 'accueil'];

export function AddressBadge({ address }: { address: (AddressCheck & { suppression: Suppression | null }) | null }) {
  if (!address) return null;
  if (address.suppression) {
    return <span title={address.suppression.reason}><Pill tone={address.suppression.status === 'exclue' ? 'err' : 'warn'}>{SUPPRESSION_LABELS[address.suppression.status]}</Pill></span>;
  }
  const tone = address.level === 'non_verifiee' ? 'warn' : 'ok';
  return <span title={`${ADDRESS_EVIDENCE_HELP[address.level]} ${address.detail}`}><Pill tone={tone}>{ADDRESS_EVIDENCE_LABELS[address.level]}</Pill></span>;
}

/**
 * Bouton « Confirmer l'adresse » : la source est obligatoire. Pour l'adresse de la
 * fiche du prospect (`candidateEmail`), la fiche passe aussi à « confirmée par vous ».
 */
export function ConfirmAddressButton({ email, candidateId, candidateEmail, name, size = 'sm' }: { email: string; candidateId?: number | null; candidateEmail?: string | null; name?: string; size?: 'sm' | 'lg' }) {
  const { ctx, run } = useApp();
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setError(null);
    const same = candidateId && candidateEmail && candidateEmail.trim().toLowerCase() === email.trim().toLowerCase();
    const ok = await run(async () => {
      if (same) await confirmCandidateEmail(ctx.db, candidateId!, source);
      else await confirmAddress(ctx.db, email, source, candidateId ?? null);
      return true;
    }, 'Adresse confirmée', { invalidate: INV });
    if (ok) setOpen(false);
    else setError('Confirmation impossible : vérifiez la source indiquée.');
  };
  return (
    <>
      <Button size={size} onClick={() => { setSource(''); setOpen(true); }}>Confirmer l’adresse</Button>
      {open && (
        <Dialog title="Confirmer l’adresse exacte" onClose={() => setOpen(false)}
          footer={<><Button onClick={() => setOpen(false)}>Annuler</Button><Button variant="primary" disabled={source.trim().length < 4} onClick={save}>Confirmer</Button></>}>
          <div className="v-stack">
            <p className="v-sm">Adresse : <b>{email}</b>{name ? <> — {name}</> : null}</p>
            <p className="v-sm v-muted">Confirmez seulement une adresse que vous avez vue publiée par l’entreprise ou reçue d’elle. Une adresse devinée (prenom@domaine…) ne doit jamais être confirmée. Un domaine qui reçoit des emails ne prouve pas que la boîte existe.</p>
            <div className="v-field">
              <label htmlFor="addr-src">Où avez-vous trouvé cette adresse ?</label>
              <input id="addr-src" className="v-input" autoFocus value={source} placeholder="Ex. page Contact du site, carte de visite, donnée au téléphone" onChange={(e) => setSource(e.target.value)} />
            </div>
            {error && <p className="v-sm" role="alert" style={{ color: 'var(--err)' }}>{error}</p>}
          </div>
        </Dialog>
      )}
    </>
  );
}

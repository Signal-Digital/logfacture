/**
 * Vue client de l'offre et affichage plein écran « un écran » : uniquement les
 * informations commerciales destinées au prospect (aucune note privée, aucune
 * limite de remise, aucun catalogue, aucune information interne).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { Button } from '../../../ds/components';
import { useFocusTrap } from '../../../ds/components';
import { formatEuro, formatRate } from '@/lib/format';
import { computeOffer, type OfferLine, type OfferSummary } from '@/domain/v2/studioOffer';
import { SummaryRows } from './OfferStep';

export function ClientOffer({ companyName, label, lines, sum, franchise }: { companyName: string; label: string; lines: OfferLine[]; sum: OfferSummary; franchise: boolean }) {
  const lineTotal = (l: OfferLine) => {
    try { return computeOffer([{ ...l, recurring: false }], undefined, undefined, franchise ? 'franchise' : null); } catch { return null; }
  };
  return (
    <div className="v-client-frame" data-testid="vue-client">
      <div className="v-cf-bar v-cap"><Eye size={14} aria-hidden="true" />Vue client : uniquement les informations commerciales destinées au prospect</div>
      <div className="v-cf-body">
        <div className="v-cf-main">
          <div className="ss-kick">Proposition</div>
          <h2 className="v-cf-t">{label} — {companyName}</h2>
          <div className="v-cf-lines">
            {lines.map((l, i) => {
              const t = lineTotal(l);
              return (
                <div className="v-cf-l" key={i}>
                  <div><b>{l.designation}</b>{l.description && <div className="v-muted v-sm">{l.description}</div>}</div>
                  <div className="v-num ss-r">
                    {l.recurring ? <b>{formatEuro(t?.ht_cents ?? 0)} / mois</b> : (
                      <>
                        {l.discount_bp > 0 && <span className="v-faint v-sm ss-strike">{formatEuro(t?.gross_cents ?? 0)}</span>}{' '}
                        <b>{formatEuro(t?.ht_cents ?? 0)}</b>
                        {l.discount_bp > 0 && <div className="v-cap v-acc">remise {formatRate(l.discount_bp)}</div>}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="v-cf-steps v-sm">
            <div><span className="v-n">1</span>Signature{sum.deposit_bp > 0 ? ` · acompte ${formatEuro(sum.deposit_ttc_cents)}` : ''}</div>
            <div><span className="v-n">2</span>Réalisation</div>
            <div><span className="v-n">3</span>Livraison{sum.deposit_bp > 0 ? ` · solde ${formatEuro(sum.balance_ttc_cents)}` : ''}</div>
            {sum.recurring.lines > 0 && <div><span className="v-n">4</span>Abonnement · {formatEuro(sum.recurring.monthly_ht_cents)} HT / mois</div>}
          </div>
        </div>
        <aside>
          <div className="v-panel v-sum">
            <div className="v-panel-h"><b>Votre investissement</b><span className="v-sp" /><span className="v-cap v-faint">montants HT</span></div>
            <div className="v-panel-b"><SummaryRows sum={sum} franchise={franchise} /></div>
          </div>
        </aside>
      </div>
    </div>
  );
}

/**
 * Mode un écran : la vue client occupe tout l'écran ; aucune note ni donnée
 * interne n'est présente dans le DOM. À la sortie (Échap), un écran neutre
 * reste affiché jusqu'à la confirmation que le partage est arrêté.
 */
export function OneScreenView({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const [ended, setEnded] = useState(false);
  const ref = useFocusTrap(() => setEnded(true));
  const box = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = box.current;
    try { void el?.requestFullscreen?.().catch(() => undefined); } catch { /* plein écran indisponible : affichage dans la fenêtre */ }
    return () => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined); };
  }, []);
  return (
    <div ref={(el) => { (ref as any).current = el; box.current = el; }} className="ss-mono" role="dialog" aria-modal="true" aria-label={ended ? 'Présentation terminée' : 'Offre en plein écran, mode un écran'}>
      {ended ? (
        <div className="ss-mono-end">
          <ShieldCheck size={32} aria-hidden="true" />
          <h2>Présentation terminée</h2>
          <p>Vos notes privées et les informations internes restent masquées tant que vous n’avez pas confirmé que le partage d’écran est arrêté.</p>
          <div className="v-row" style={{ justifyContent: 'center', gap: 8 }}>
            <Button variant="primary" icon={<EyeOff size={14} aria-hidden="true" />} onClick={onClose}>Partage arrêté · afficher Signal Desk</Button>
            <Button onClick={() => setEnded(false)}>Reprendre l’affichage</Button>
          </div>
        </div>
      ) : (
        <>
          <div className="ss-mono-body">{children}</div>
          <div className="ss-mono-hud v-cap">
            <span className="v-pill">Un écran · aucune note affichée</span>
            <Button size="sm" onClick={() => setEnded(true)}>Terminer (Échap)</Button>
          </div>
        </>
      )}
    </div>
  );
}

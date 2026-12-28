/** Étape 5 — Brouillon de devis : créé par le moteur de devis existant depuis l'offre retenue ; contrôles avant finalisation. */
import { Link } from 'react-router-dom';
import { AlertTriangle, ChevronRight, CircleCheck, FilePlus, Repeat } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, Pill, QueryView } from '../../../ds/components';
import { formatEuro, formatQuantity, formatRate } from '@/lib/format';
import { QUOTE_STATUSES } from '@/domain/quotes';
import type { SalesSession } from '@/domain/v2/studio';
import { chosenOfferConfig, prepareQuoteDraft, quoteDraftMissing, sessionQuote } from '@/domain/v2/studioOffer';
import { studioPath, useStudioRefresh } from './shared';
import type { StudioOpp } from './StudioPage';

export function QuoteStep({ opp, session }: { opp: StudioOpp; session: SalesSession }) {
  const { ctx, run, settings } = useApp();
  const refresh = useStudioRefresh();
  const q = useQ('opportunites', ['studio', opp.id, 'quote', session.id], async (c) => ({
    sq: await sessionQuote(c.db, session.id),
    missing: await quoteDraftMissing(c.db, session.id),
    chosen: await chosenOfferConfig(c.db, session.id),
  }));
  const prepare = async () => {
    await run(() => prepareQuoteDraft(ctx.db, session.id), undefined, { invalidate: ['opportunites', 'facturation'] });
    void refresh(opp.id);
  };
  return (
    <QueryView q={q}>
      {({ sq, missing, chosen }) => {
        const draft = sq?.quote.status === 'brouillon';
        return (
          <div className="v-grid-2b">
            <section aria-labelledby="ss-devis-h">
              <div className="v-sec-h"><h2 id="ss-devis-h">Brouillon de devis</h2><span className="v-meta">pré-rempli depuis l’offre retenue{chosen ? ` (« ${chosen.label} »)` : ''}</span></div>
              {missing.length > 0 && (
                <div className="v-banner warn" role="status">
                  <AlertTriangle className="v-i" size={16} aria-hidden="true" />
                  <span>
                    <b>Pour {sq ? 'mettre à jour' : 'préparer'} le devis, il manque :</b>
                    <ul className="ss-missing">{missing.map((m, i) => <li key={i}>{m}</li>)}</ul>
                  </span>
                  <Link className="v-btn v-btn-secondary v-btn-sm v-act" to={studioPath(opp.id, 'offre')}>Aller à l’offre</Link>
                </div>
              )}
              {!sq ? (
                <div className="v-subtle v-sm">
                  <p style={{ marginTop: 0 }}>Aucun devis n’est encore lié à cette session. Le brouillon reprend, sans ressaisie, le client, le contact, l’objet, les lignes, les quantités, les prix, les remises, l’acompte et les modalités.</p>
                  <Button variant="primary" icon={<FilePlus size={16} aria-hidden="true" />} disabled={missing.length > 0} onClick={prepare}>Préparer le devis (brouillon)</Button>
                </div>
              ) : (
                <>
                  <div className="v-row" style={{ marginBottom: 10 }}>
                    <span className="v-strong">{sq.quote.number}</span>
                    <Pill tone={draft ? undefined : 'info'}>{QUOTE_STATUSES.find((s) => s.key === sq.quote.status)?.label ?? sq.quote.status}</Pill>
                    <span className="v-faint v-sm">{sq.quote.title}</span>
                  </div>
                  <table className="v-tbl ss-quote-tbl" aria-label="Lignes du devis">
                    <colgroup><col /><col style={{ width: '9%' }} /><col style={{ width: '16%' }} /><col style={{ width: '12%' }} /><col style={{ width: '17%' }} /></colgroup>
                    <thead><tr><th scope="col">Désignation</th><th scope="col" className="num">Qté</th><th scope="col" className="num">Prix HT</th><th scope="col" className="num">Remise</th><th scope="col" className="num">Total HT</th></tr></thead>
                    <tbody>
                      {sq.quote.lines.filter((l) => l.kind === 'item').map((l, i) => {
                        const r = sq.quote.totals.lines[sq.quote.lines.indexOf(l)];
                        return (
                          <tr key={i}>
                            <td className="main-c wrap">{l.designation}{l.description && <span className="v-sub">{l.description}</span>}</td>
                            <td className="v-num">{formatQuantity(l.quantity_milli)}</td>
                            <td className="v-num">{formatEuro(l.unit_price_cents)}</td>
                            <td className="v-num">{l.discount_type === 'percent' ? formatRate(l.discount_value) : l.discount_type === 'amount' ? formatEuro(l.discount_value) : <span className="v-faint">—</span>}</td>
                            <td className="v-num">{formatEuro(r?.ht_cents ?? 0)}</td>
                          </tr>
                        );
                      })}
                      <tr className="tot"><td className="main-c">Total HT</td><td /><td /><td /><td className="v-num v-strong">{formatEuro(sq.quote.totals.total_ht_cents)}</td></tr>
                      {settings.vat.regime !== 'franchise' && <tr><td>TVA</td><td /><td /><td /><td className="v-num">{formatEuro(sq.quote.totals.total_vat_cents)}</td></tr>}
                      <tr><td className="main-c">Total TTC{settings.vat.regime === 'franchise' ? ' · TVA non applicable' : ''}</td><td /><td /><td /><td className="v-num v-strong">{formatEuro(sq.quote.totals.total_ttc_cents)}</td></tr>
                    </tbody>
                  </table>
                  <dl className="v-kv" style={{ marginTop: 14 }}>
                    <dt>Acompte</dt><dd className="v-num">{sq.quote.deposit_type === 'percent' ? `${formatRate(sq.quote.deposit_value)} · ${formatEuro(sq.quote.deposit_ttc_cents)} TTC` : 'aucun'}</dd>
                    <dt>Modalités</dt><dd>{sq.quote.payment_terms || '—'}</dd>
                    <dt>Validité</dt><dd>{sq.quote.validity_date ?? '—'}</dd>
                    <dt>Conditions particulières</dt><dd className="v-prewrap" style={{ whiteSpace: 'pre-line' }}>{sq.quote.special_conditions || '—'}</dd>
                  </dl>
                  {sq.quote.special_conditions && /récurrentes/.test(sq.quote.special_conditions) && (
                    <div className="v-banner info" style={{ marginTop: 14 }}><Repeat className="v-i" size={16} aria-hidden="true" /><span>Les mensualités ne sont pas des lignes du devis : elles sont mentionnées dans les conditions et feront l’objet d’un abonnement (Facturation › Contrats).</span></div>
                  )}
                </>
              )}
            </section>
            <aside className="v-stack-l">
              {sq && (
                <section aria-labelledby="ss-checks-h">
                  <div className="v-sec-h"><h2 id="ss-checks-h">Contrôles avant finalisation</h2></div>
                  {sq.check ? (
                    <div className="v-alerts v-sm">
                      {sq.check.errors.map((e, i) => <div key={`e${i}`} className="v-row"><AlertTriangle size={14} className="v-neg" aria-hidden="true" /><span><span className="v-sr">Bloquant : </span>{e}</span></div>)}
                      {sq.check.warnings.map((w, i) => <div key={`w${i}`} className="v-row"><AlertTriangle size={14} className="v-wrn" aria-hidden="true" /><span><span className="v-sr">Avertissement : </span>{w}</span></div>)}
                      {!sq.check.errors.length && !sq.check.warnings.length && <div className="v-row"><CircleCheck size={14} className="v-pos" aria-hidden="true" />Aucun manque détecté</div>}
                    </div>
                  ) : <p className="v-sm v-muted">Devis finalisé : version figée dans Facturation.</p>}
                </section>
              )}
              <section>
                <p className="v-cap v-muted">Finalisation, numéro définitif, PDF figé et envoi pour signature : dans Facturation, avec votre validation. Rien n’est envoyé depuis cet écran.</p>
                <div className="v-row v-wrap" style={{ gap: 8 }}>
                  {sq && draft && <Button disabled={missing.length > 0} onClick={prepare}>Mettre à jour depuis l’offre</Button>}
                  {sq && <Link className="v-btn v-btn-secondary" to={`/facturation/devis/${sq.quote.id}`}>Ouvrir dans Facturation</Link>}
                  <Link className="v-btn v-btn-ghost" to={studioPath(opp.id, 'conclusion')}>Conclusion<ChevronRight size={14} aria-hidden="true" /></Link>
                </div>
              </section>
            </aside>
          </div>
        );
      }}
    </QueryView>
  );
}

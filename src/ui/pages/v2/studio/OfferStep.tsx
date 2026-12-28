/**
 * Étape 4 — Configurateur d'offre : catalogue, quantités, prix, remises,
 * mensualités, acompte et modalités ; plusieurs propositions, une retenue.
 * Vue client (sans note, limite de remise ni catalogue) et affichage plein
 * écran sur un seul écran.
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Check, Copy, FilePlus, Lock, Monitor, Plus, Trash2, X } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, EmptyState, IconButton } from '../../../ds/components';
import { formatEuro, formatRate } from '@/lib/format';
import { bpToInput, centsToInput, milliToInput, parsePercent, parseQuantity } from '@/lib/money';
import { getDiscovery, discoveryText, type SalesSession } from '@/domain/v2/studio';
import {
  chooseOfferConfig, computeOffer, confirmDiscount, createOfferConfig, deleteOfferConfig, discountLimitBp, duplicateOfferConfig, lineFromCatalog,
  listOfferConfigs, offerCatalog, prepareQuoteDraft, snapshotOffer, suggestFromDiscovery, updateOfferConfig,
  type CatalogItem, type OfferConfig, type OfferLine, type OfferSettings, type OfferSummary,
} from '@/domain/v2/studioOffer';
import { FreshView, parseEurosSafe, studioPath, useAutosave, useSave, useStudioRefresh } from './shared';
import { ClientOffer, OneScreenView } from './ClientOffer';
import type { StudioOpp } from './StudioPage';

export function OfferStep({ opp, session }: { opp: StudioOpp; session: SalesSession }) {
  const q = useQ('opportunites', ['studio', opp.id, 'offer', session.id], async (c) => ({
    configs: await listOfferConfigs(c.db, session.id),
    catalog: await offerCatalog(c.db),
    limit: await discountLimitBp(c.db),
    discovery: discoveryText(await getDiscovery(c.db, session.id)),
  }));
  const [sel, setSel] = useState<number | null>(null);
  return (
    <FreshView q={q}>
      {(d) => {
        if (!d.configs.length) return <NoConfig session={session} oppId={opp.id} />;
        const current = d.configs.find((c) => c.id === sel) ?? d.configs.find((c) => c.chosen) ?? d.configs[0];
        return <OfferWorkspace key={current.id} opp={opp} session={session} configs={d.configs} config={current} catalog={d.catalog} limit={d.limit} discovery={d.discovery} onSelect={setSel} />;
      }}
    </FreshView>
  );
}

function NoConfig({ session, oppId }: { session: SalesSession; oppId: number }) {
  const { ctx, run } = useApp();
  const refresh = useStudioRefresh();
  return (
    <EmptyState title="Aucune proposition pour l’instant" action={<Button variant="primary" onClick={async () => { await run(() => createOfferConfig(ctx.db, session.id), 'Proposition créée', { invalidate: ['opportunites'] }); void refresh(oppId); }}>Composer une proposition</Button>}>
      Composez l’offre à partir du catalogue (Paramètres › Catalogue) : quantités, remises, mensualités, acompte. Les totaux sont calculés par le moteur de devis.
    </EmptyState>
  );
}

function OfferWorkspace({ opp, session, configs, config, catalog, limit, discovery, onSelect }: {
  opp: StudioOpp; session: SalesSession; configs: OfferConfig[]; config: OfferConfig; catalog: CatalogItem[]; limit: number; discovery: string; onSelect: (id: number) => void;
}) {
  const { ctx, run, confirm, settings: appSettings } = useApp();
  const navigate = useNavigate();
  const refresh = useStudioRefresh();
  const { track } = useSave();
  const [params, setParams] = useSearchParams();
  const clientView = params.get('vue') === 'client';
  const [label, setLabel] = useState(config.label);
  const [lines, setLines] = useState<OfferLine[]>(config.lines);
  const [settings, setSettings] = useState<OfferSettings>(config.settings);
  const [search, setSearch] = useState('');
  const [oneScreen, setOneScreen] = useState(false);
  const franchise = appSettings.vat.regime === 'franchise';

  useAutosave({ label, lines, settings: { deposit_bp: settings.deposit_bp, payment_terms: settings.payment_terms, months: settings.months } }, async (v) => {
    await updateOfferConfig(ctx.db, config.id, v);
    void refresh(opp.id, 'progress');
    void refresh(opp.id, 'offer');
  });

  let sum: OfferSummary | null = null;
  let calcError: string | null = null;
  try { sum = computeOffer(lines, settings, limit); } catch (e: any) { calcError = e?.message ?? 'Calcul impossible'; }

  const added = new Set(lines.map((l) => (l.service_id ? `s${l.service_id}` : l.offer_key ? `o${l.offer_key}` : '')));
  const filtered = useMemo(() => {
    const t = search.trim().toLowerCase();
    return t ? catalog.filter((c) => `${c.name} ${c.description ?? ''} ${c.category ?? ''}`.toLowerCase().includes(t)) : catalog;
  }, [catalog, search]);
  const suggestions = suggestFromDiscovery(catalog, discovery).filter((s) => !added.has(s.item.key));
  const add = (item: CatalogItem) => setLines((l) => [...l, lineFromCatalog(item)]);
  const upd = (i: number, p: Partial<OfferLine>) => setLines((l) => l.map((x, j) => (j === i ? { ...x, ...p } : x)));

  const flushNow = () => track(updateOfferConfig(ctx.db, config.id, { label, lines, settings: { deposit_bp: settings.deposit_bp, payment_terms: settings.payment_terms, months: settings.months } }));

  const doConfirmDiscount = async () => {
    if (!sum) return;
    const ok = await confirm({
      title: 'Confirmer la remise ?',
      message: `Remise de ${formatRate(sum.max_discount_bp)} au-delà de votre limite de ${formatRate(limit)}. Elle sera reprise telle quelle dans le brouillon de devis.`,
      confirmLabel: 'Confirmer la remise',
    });
    if (!ok) return;
    await flushNow();
    await run(() => confirmDiscount(ctx.db, config.id), 'Remise confirmée', { invalidate: ['opportunites'] });
    setSettings((s) => ({ ...s, discount_confirmed_bp: sum!.max_discount_bp }));
  };

  const prepare = async () => {
    await flushNow();
    const r = await run(() => prepareQuoteDraft(ctx.db, session.id), undefined, { invalidate: ['opportunites', 'facturation'] });
    if (r) navigate(studioPath(opp.id, 'devis'));
  };

  const showOneScreen = async () => {
    await flushNow();
    await track(snapshotOffer(ctx.db, config.id, 'vue_client'));
    setOneScreen(true);
  };

  const ponctual = lines.map((l, i) => ({ l, i })).filter((x) => !x.l.recurring);
  const recurring = lines.map((l, i) => ({ l, i })).filter((x) => x.l.recurring);

  return (
    <>
      <div className="v-row v-wrap" style={{ marginBottom: 14 }}>
        <h2>Offre pour {opp.company_name}</h2>
        <span className="v-sp" />
        <div className="v-seg" role="group" aria-label="Affichage de l’offre">
          <button type="button" aria-pressed={!clientView} onClick={() => setParams({}, { replace: true })}>Vue interne</button>
          <button type="button" aria-pressed={clientView} onClick={() => { void flushNow(); setParams({ vue: 'client' }, { replace: true }); }}>Vue client</button>
        </div>
      </div>

      <ConfigTabs configs={configs} current={config} onSelect={(id) => { void flushNow(); onSelect(id); }} sessionId={session.id} oppId={opp.id} />

      {clientView ? (
        <>
          <div className="v-row" style={{ justifyContent: 'flex-end', marginBottom: 10 }}>
            <Button variant="primary" icon={<Monitor size={16} aria-hidden="true" />} onClick={showOneScreen} disabled={!sum || !lines.length}>Afficher en plein écran (un écran)</Button>
          </div>
          {sum ? <ClientOffer companyName={opp.company_name} label={label} lines={lines} sum={sum} franchise={franchise} /> : <p role="alert">{calcError}</p>}
          {oneScreen && sum && <OneScreenView onClose={() => setOneScreen(false)}><ClientOffer companyName={opp.company_name} label={label} lines={lines} sum={sum} franchise={franchise} /></OneScreenView>}
        </>
      ) : (
        <div className="v-cfg">
          <section className="ss-cat" aria-labelledby="ss-cat-h">
            <div className="v-sec-h"><h3 id="ss-cat-h">Catalogue</h3><span className="v-meta">Paramètres › Catalogue</span></div>
            <label className="v-sr" htmlFor="ss-cat-q">Rechercher une prestation</label>
            <input id="ss-cat-q" className="v-input ss-wide" placeholder="Rechercher une prestation" value={search} onChange={(e) => setSearch(e.target.value)} style={{ marginBottom: 8 }} />
            {suggestions.length > 0 && !search && (
              <div className="ss-sugg">
                <div className="v-cap v-faint">Suggéré d’après la découverte</div>
                {suggestions.map((s) => (
                  <button key={s.item.key} type="button" className="v-cat-i ss-cat-btn" onClick={() => add(s.item)}>
                    <span>{s.item.name}</span><span className="v-p"><Plus size={12} aria-hidden="true" /> {formatEuro(s.item.unit_price_cents)}{s.item.recurring ? '/mois' : ''}</span>
                    <span className="v-d">{s.reason}</span>
                  </button>
                ))}
              </div>
            )}
            {filtered.length === 0 && <p className="v-sm v-faint">Aucune prestation{search ? ' ne correspond' : ' dans le catalogue'}.</p>}
            {filtered.map((c) => (
              <button key={c.key} type="button" className={`v-cat-i ss-cat-btn ${added.has(c.key) ? 'added' : ''}`} onClick={() => add(c)} aria-label={`Ajouter ${c.name}, ${formatEuro(c.unit_price_cents)}${c.recurring ? ' par mois' : ''}`}>
                <span className={added.has(c.key) ? 'v-strong' : ''}>{c.name}</span>
                <span className="v-p">{added.has(c.key) && <Check size={12} aria-hidden="true" className="v-acc" />} {formatEuro(c.unit_price_cents)}{c.recurring ? '/mois' : c.unit !== 'forfait' ? `/${c.unit}` : ''}</span>
                {(c.kind === 'offre' || c.category) && <span className="v-d">{c.kind === 'offre' ? 'Offre validée' : c.category}</span>}
              </button>
            ))}
          </section>

          <section aria-labelledby="ss-lines-h">
            <div className="v-field" style={{ marginBottom: 12 }}><label htmlFor="ss-cfg-label">Nom de la proposition</label>
              <input id="ss-cfg-label" className="v-input" value={label} onChange={(e) => setLabel(e.target.value)} />
            </div>
            <div className="v-sec-h"><h3 id="ss-lines-h">Prestations ponctuelles</h3></div>
            <LinesTable rows={ponctual} upd={upd} remove={(i) => setLines((l) => l.filter((_, j) => j !== i))} limit={limit} recurring={false} empty="Ajoutez une prestation depuis le catalogue." />
            {sum?.needs_discount_confirmation && (
              <div className="v-banner warn" style={{ marginTop: 10 }} role="status">
                <AlertTriangle className="v-i" size={16} aria-hidden="true" />
                <span>Remise de {formatRate(sum.max_discount_bp)}, au-delà de votre limite de {formatRate(limit)} : confirmation exigée avant le devis.</span>
                <Button className="v-act" size="sm" onClick={doConfirmDiscount}>Confirmer la remise</Button>
              </div>
            )}
            <div className="v-sec-h" style={{ marginTop: 22 }}><h3>Mensualités</h3><span className="v-meta">abonnement, facturé chaque mois (hors lignes du devis)</span></div>
            <LinesTable rows={recurring} upd={upd} remove={(i) => setLines((l) => l.filter((_, j) => j !== i))} limit={limit} recurring empty="Aucune prestation récurrente." />
            <div className="v-row v-wrap v-gap4" style={{ marginTop: 20, alignItems: 'flex-end' }}>
              <div className="v-field"><span id="ss-dep-l" className="ss-label">Acompte à la signature</span>
                <div className="v-seg" role="group" aria-labelledby="ss-dep-l">
                  {[0, 2000, 3000, 4000, 5000].map((bp) => <button key={bp} type="button" aria-pressed={settings.deposit_bp === bp} onClick={() => setSettings((s) => ({ ...s, deposit_bp: bp }))}>{bp / 100} %</button>)}
                </div>
              </div>
              <div className="v-field" style={{ width: 120 }}><label htmlFor="ss-months">Durée initiale (mois)</label>
                <input id="ss-months" className="v-input" inputMode="numeric" value={String(settings.months)} onChange={(e) => { const n = Number(e.target.value.replace(/\D/g, '') || 0); setSettings((s) => ({ ...s, months: Math.min(120, n) })); }} />
              </div>
              <div className="v-field" style={{ flex: 1, minWidth: 220 }}><label htmlFor="ss-terms">Modalités de paiement</label>
                <input id="ss-terms" className="v-input" value={settings.payment_terms ?? ''} onChange={(e) => setSettings((s) => ({ ...s, payment_terms: e.target.value }))} />
              </div>
            </div>
            <div className="v-int-note v-cap"><Lock size={12} aria-hidden="true" /> Interne, jamais affiché en vue client : limite de remise ({formatRate(limit)}), catalogue, notes de découverte.</div>
          </section>

          <aside className="v-sum-col">
            {sum ? <InternalSummary sum={sum} franchise={franchise} onPrepare={prepare} hasQuote={!!session.quote_id} /> : <div className="v-panel"><div className="v-panel-b" role="alert">{calcError}</div></div>}
          </aside>
        </div>
      )}
    </>
  );
}

function ConfigTabs({ configs, current, onSelect, sessionId, oppId }: { configs: OfferConfig[]; current: OfferConfig; onSelect: (id: number) => void; sessionId: number; oppId: number }) {
  const { ctx, run, confirm } = useApp();
  const refresh = useStudioRefresh();
  const after = () => refresh(oppId);
  return (
    <div className="ss-configs v-row v-wrap" role="group" aria-label="Propositions de la session">
      {configs.map((c) => (
        <span key={c.id} className={`ss-config ${c.id === current.id ? 'cur' : ''}`}>
          <button type="button" className="ss-config-b" aria-pressed={c.id === current.id} onClick={() => onSelect(c.id)}>
            {c.label}<span className="v-faint v-cap"> · {formatEuro(c.total_ht_cents)} HT{c.recurring_cents ? ` + ${formatEuro(c.recurring_cents)}/mois` : ''}</span>
          </button>
          {c.chosen ? <span className="v-pill acc">Retenue</span> : (
            <Button size="sm" variant="ghost" onClick={async () => { await run(() => chooseOfferConfig(ctx.db, c.id), `« ${c.label} » retenue`, { invalidate: ['opportunites'] }); void after(); }}>Retenir</Button>
          )}
        </span>
      ))}
      <span className="v-sp" />
      <Button size="sm" icon={<Plus size={14} aria-hidden="true" />} onClick={async () => { const id = await run(() => createOfferConfig(ctx.db, sessionId), 'Proposition créée', { invalidate: ['opportunites'] }); if (id) onSelect(id); void after(); }}>Nouvelle proposition</Button>
      <Button size="sm" icon={<Copy size={14} aria-hidden="true" />} onClick={async () => { const id = await run(() => duplicateOfferConfig(ctx.db, current.id), 'Variante créée', { invalidate: ['opportunites'] }); if (id) onSelect(id); void after(); }}>Dupliquer</Button>
      {configs.length > 1 && (
        <Button size="sm" variant="ghost" icon={<Trash2 size={14} aria-hidden="true" />} onClick={async () => {
          if (await confirm({ title: `Supprimer « ${current.label} » ?`, message: 'Les instantanés déjà enregistrés de cette proposition sont conservés.', confirmLabel: 'Supprimer', danger: true })) {
            await run(() => deleteOfferConfig(ctx.db, current.id), 'Proposition supprimée', { invalidate: ['opportunites'] });
            onSelect(configs.find((c) => c.id !== current.id)!.id);
            void after();
          }
        }}>Supprimer</Button>
      )}
    </div>
  );
}

function NumInput({ id, label, value, parse, onValid, suffix, warn }: { id: string; label: string; value: string; parse: (s: string) => number | null; onValid: (n: number) => void; suffix?: string; warn?: boolean }) {
  const [text, setText] = useState(value);
  const [bad, setBad] = useState(false);
  useEffect(() => { setText(value); setBad(false); }, [value]);
  const input = (
    <input id={id} aria-label={label} className={`v-input ${warn ? 'ss-warn' : ''}`} aria-invalid={bad || undefined} inputMode="decimal" value={text}
      onChange={(e) => { setText(e.target.value); const n = parse(e.target.value); setBad(n == null); if (n != null) onValid(n); }}
      onBlur={() => { if (!bad) setText(value); }} />
  );
  return suffix ? <div className="v-input-affix">{input}<span aria-hidden="true">{suffix}</span></div> : input;
}

const safe = <T,>(f: (s: string) => T) => (s: string): T | null => { try { return f(s); } catch { return null; } };

function LinesTable({ rows, upd, remove, limit, recurring, empty }: { rows: { l: OfferLine; i: number }[]; upd: (i: number, p: Partial<OfferLine>) => void; remove: (i: number) => void; limit: number; recurring: boolean; empty: string }) {
  if (!rows.length) return <p className="v-sm v-faint">{empty}</p>;
  return (
    <div role="table" aria-label={recurring ? 'Mensualités' : 'Prestations ponctuelles'}>
      <div className="v-line h" role="row">
        <span role="columnheader">Prestation</span><span role="columnheader" className="ss-r">Qté</span><span role="columnheader" className="ss-r">Prix unit. HT</span>
        <span role="columnheader" className="ss-r">Remise</span><span role="columnheader" className="ss-r">Total HT</span><span role="columnheader"><span className="v-sr">Retirer</span></span>
      </div>
      {rows.map(({ l, i }) => {
        let total = 0;
        try { total = computeOffer([{ ...l, recurring: false }]).ht_cents; } catch { total = 0; }
        return (
          <div className="v-line" role="row" key={i}>
            <span role="cell"><b>{l.designation}</b>{l.description && <><br /><span className="v-faint v-cap">{l.description}</span></>}</span>
            <span role="cell"><NumInput id={`ss-q-${i}`} label={`Quantité, ${l.designation}`} value={milliToInput(l.quantity_milli)} parse={safe((s) => { const v = parseQuantity(s); return v >= 0 ? v : null; })} onValid={(n) => upd(i, { quantity_milli: n })} /></span>
            <span role="cell"><NumInput id={`ss-p-${i}`} label={`Prix unitaire HT, ${l.designation}`} value={centsToInput(l.unit_price_cents)} parse={parseEurosSafe} onValid={(n) => upd(i, { unit_price_cents: n })} /></span>
            <span role="cell"><NumInput id={`ss-r-${i}`} label={`Remise en pourcentage, ${l.designation}`} value={bpToInput(l.discount_bp)} parse={safe(parsePercent)} onValid={(n) => upd(i, { discount_bp: n })} suffix="%" warn={l.discount_bp > limit} /></span>
            <span role="cell" className="v-num v-strong ss-r">{formatEuro(total)}{recurring ? ' / mois' : ''}</span>
            <span role="cell"><IconButton label={`Retirer ${l.designation}`} onClick={() => remove(i)}><X size={14} aria-hidden="true" /></IconButton></span>
          </div>
        );
      })}
    </div>
  );
}

function InternalSummary({ sum, franchise, onPrepare, hasQuote }: { sum: OfferSummary; franchise: boolean; onPrepare: () => void; hasQuote: boolean }) {
  return (
    <div className="v-panel v-sum">
      <div className="v-panel-h"><b>Synthèse</b><span className="v-sp" /><span className="v-cap v-faint">mise à jour en direct</span></div>
      <div className="v-panel-b">
        <SummaryRows sum={sum} franchise={franchise} internal />
        <Button variant="primary" icon={<FilePlus size={16} aria-hidden="true" />} style={{ width: '100%', marginTop: 14 }} onClick={onPrepare}>
          {hasQuote ? 'Mettre à jour le devis (brouillon)' : 'Préparer le devis (brouillon)'}
        </Button>
        <div className="v-cap v-faint" style={{ marginTop: 8 }}>Calcul du moteur de devis existant (acompte calculé sur le total TTC ponctuel). Finalisation et envoi restent manuels, dans Facturation.</div>
      </div>
    </div>
  );
}

export function SummaryRows({ sum, franchise, internal }: { sum: OfferSummary; franchise: boolean; internal?: boolean }) {
  const e = formatEuro;
  return (
    <>
      <div className="v-sum-g">Prestations ponctuelles</div>
      <div className="v-r"><span className="v-muted">Total avant remise</span><span>{e(sum.gross_cents)}</span></div>
      <div className="v-r"><span className="v-muted">Remises{internal && sum.max_discount_bp ? ` (jusqu’à ${formatRate(sum.max_discount_bp)})` : ''}</span><span>− {e(sum.discount_cents)}</span></div>
      <div className="v-r b"><span>Total ponctuel HT</span><span>{e(sum.ht_cents)}</span></div>
      {franchise ? (
        <div className="v-r sub"><span className="v-muted">TVA non applicable</span><span>—</span></div>
      ) : (
        <>
          <div className="v-r sub"><span className="v-muted">TVA</span><span>{e(sum.vat_cents)}</span></div>
          <div className="v-r b"><span>Total ponctuel TTC</span><span>{e(sum.ttc_cents)}</span></div>
        </>
      )}
      {sum.deposit_bp > 0 && (
        <>
          <div className="v-r sub"><span className="v-muted">dont acompte à la signature, {formatRate(sum.deposit_bp)}</span><span>{e(sum.deposit_ttc_cents)}</span></div>
          <div className="v-r sub"><span className="v-muted">dont solde</span><span>{e(sum.balance_ttc_cents)}</span></div>
        </>
      )}
      {sum.recurring.lines > 0 && (
        <>
          <div className="v-sum-g">Mensualités</div>
          <div className="v-r"><span className="v-muted">Abonnement HT</span><span>{e(sum.recurring.monthly_ht_cents)} / mois</span></div>
          <div className="v-r sub"><span className="v-muted">durée initiale {sum.recurring.months} mois, soit</span><span>{e(sum.recurring.total_ht_cents)}</span></div>
        </>
      )}
      <div className="v-r t"><span>Engagement initial total HT</span><span>{e(sum.commitment_ht_cents)}</span></div>
      <div className="v-cap v-faint" style={{ marginTop: 4 }}>
        ponctuel{sum.recurring.lines > 0 ? ` + ${sum.recurring.months} mois d’abonnement` : ''}{franchise ? ' · TVA non applicable, art. 293 B du CGI' : ''}
      </div>
    </>
  );
}


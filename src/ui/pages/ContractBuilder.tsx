/**
 * Créer un contrat depuis la trame : client, offre, type (abonnement ou
 * paiement unique), prix, prestations (lignes ajoutables / supprimables),
 * aperçu PDF en direct, puis génération dans l'espace Contrats.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUp, FileCheck2, Plus, Save, Trash2 } from 'lucide-react';
import { useApp, useData } from '../core/app';
import { Alert, Button, Card, Field, PageHead, Switch } from '../components/ui';
import { CompanyPicker, MoneyInput } from '../components/inputs';
import { PdfViewer } from '../components/PdfViewer';
import { clientForContract, generateAgreement, listOffers, previewContractPdf, saveOffer, servicesFromQuote } from '@/domain/agreements';
import { DEFAULT_OFFER, validateParams, type ContractOffer, type ContractParams } from '@/domain/contractTemplate';
import { PERIODICITIES } from '@/domain/contracts';
import { listServices } from '@/domain/catalog';
import { formatEuro, today } from '@/lib/format';

const DURATIONS = [3, 6, 12, 24, 36];

function fromOffer(o: ContractOffer, base?: ContractParams): ContractParams {
  const { id: _id, ...rest } = o;
  void _id;
  return {
    ...rest,
    services: [...o.services],
    clientDuties: [...o.clientDuties],
    startDate: base?.startDate ?? today(),
    issueDate: base?.issueDate ?? today(),
    client: base?.client ?? { name: '', address: '', siret: '', representative: '', email: '' },
  };
}

function LinesEditor({ lines, onChange, placeholder }: { lines: string[]; onChange: (l: string[]) => void; placeholder: string }) {
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= lines.length) return;
    const next = [...lines];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  return (
    <div className="col" style={{ gap: 6 }}>
      {lines.map((l, i) => (
        <div key={i} className="row top" style={{ gap: 6 }}>
          <span className="muted small" style={{ paddingTop: 8, width: 14 }}>•</span>
          <textarea className="input" rows={Math.max(1, Math.ceil(l.length / 70))} value={l} placeholder={placeholder} onChange={(e) => onChange(lines.map((x, k) => (k === i ? e.target.value : x)))} style={{ flex: 1, minHeight: 34 }} aria-label={`Ligne ${i + 1}`} />
          <div className="col" style={{ gap: 2 }}>
            <Button size="sm" variant="ghost" icon={ArrowUp} aria-label="Monter" disabled={i === 0} onClick={() => move(i, -1)} />
            <Button size="sm" variant="ghost" icon={ArrowDown} aria-label="Descendre" disabled={i === lines.length - 1} onClick={() => move(i, 1)} />
          </div>
          <Button size="sm" variant="ghost" icon={Trash2} aria-label="Supprimer la ligne" onClick={() => onChange(lines.filter((_, k) => k !== i))} />
        </div>
      ))}
      <div><Button size="sm" icon={Plus} onClick={() => onChange([...lines, ''])}>Ajouter une ligne</Button></div>
    </div>
  );
}

export function ContractBuilderPage() {
  const { ctx, run, confirm, toast } = useApp();
  const nav = useNavigate();
  const { data: offers } = useData((c) => listOffers(c.db), []);
  const { data: catalog } = useData((c) => listServices(c.db), []);
  const [offerId, setOfferId] = useState<string>(DEFAULT_OFFER.id);
  const [p, setP] = useState<ContractParams>(() => fromOffer(DEFAULT_OFFER));
  const [companyId, setCompanyId] = useState<number | null>(null);
  const [quoteId, setQuoteId] = useState<number | null>(null);
  const [pdf, setPdf] = useState<Uint8Array | null>(null);
  const [info, setInfo] = useState<{ missing: string[]; notes: string[] }>({ missing: [], notes: [] });
  const timer = useRef<number>();
  const set = (patch: Partial<ContractParams>) => setP((x) => ({ ...x, ...patch }));
  const setClient = (patch: Partial<ContractParams['client']>) => setP((x) => ({ ...x, client: { ...x.client, ...patch } }));
  const { data: quotes } = useData(async (c) => (companyId ? c.db.all<any>("SELECT id, number, title, total_ht_cents, status FROM quotes WHERE company_id = ? AND status IN ('envoye','attente_signature','accepte') ORDER BY id DESC", [companyId]) : []), [companyId]);

  // Aperçu PDF en direct (léger délai pendant la saisie)
  useEffect(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      try {
        const r = await previewContractPdf(ctx, p);
        setPdf(r.pdf);
        setInfo({ missing: r.doc.missing, notes: r.doc.newTextNotes });
      } catch (e) {
        console.error(e);
      }
    }, 450);
    return () => window.clearTimeout(timer.current);
  }, [p, ctx]);

  const errors = useMemo(() => validateParams(p), [p]);
  const recurrent = p.kind === 'recurrent';
  const per = PERIODICITIES.find((x) => x.key === p.periodicity);

  const chooseClient = async (id: number | null) => {
    setCompanyId(id);
    setQuoteId(null);
    if (id) {
      const client = await run(() => clientForContract(ctx.db, id));
      if (client) set({ client });
    }
  };
  const importQuote = async (id: number | null) => {
    setQuoteId(id);
    if (!id) return;
    const r = await run(() => servicesFromQuote(ctx.db, id));
    if (!r) return;
    const ok = await confirm({ title: 'Reprendre le devis', message: `Remplacer les prestations du contrat par les ${r.services.length} ligne(s) du devis et le prix par ${formatEuro(r.priceCents)} HT ?`, confirmLabel: 'Reprendre' });
    if (ok) set({ services: r.services, priceCents: r.priceCents });
  };
  const applyOffer = (id: string) => {
    const o = offers?.find((x) => x.id === id);
    if (!o) return;
    setOfferId(id);
    setP((x) => fromOffer(o, x));
  };
  const saveAsOffer = async () => {
    const name = await confirm({ title: 'Enregistrer comme offre', message: "L'offre reprend le type, la durée, le prix, les prestations et les clauses (sans le client ni les dates). Vous la choisirez en un clic pour vos prochains contrats.", confirmLabel: 'Enregistrer', input: { label: "Nom de l'offre", initial: p.offerName, required: true } });
    if (!name) return;
    const o = await run(() => saveOffer(ctx.db, p, name), 'Offre enregistrée');
    if (o) setOfferId(o.id);
  };
  const generate = async () => {
    if (info.missing.length) {
      const ok = await confirm({ title: 'Informations manquantes', message: `Ces cases resteront « à compléter » dans le contrat : ${info.missing.join(', ')}. Générer quand même ?`, confirmLabel: 'Générer quand même' });
      if (!ok) return;
    }
    const id = await run(() => generateAgreement(ctx, { companyId: companyId!, quoteId, params: p }), 'Contrat généré');
    if (id) {
      toast('Le contrat est dans « À faire signer ». Envoyez-le à votre client, puis marquez-le « Envoyé ».', 'info');
      nav('/signatures');
    }
  };

  return (
    <>
      <PageHead
        breadcrumb={<a href="#/signatures">Contrats et signatures</a>}
        title="Nouveau contrat depuis la trame"
        subtitle="Votre contrat relu par votre avocat, complété automatiquement pour ce client"
        actions={<>
          <Button icon={Save} onClick={saveAsOffer}>Enregistrer comme offre</Button>
          <Button variant="accent" icon={FileCheck2} disabled={!companyId || errors.length > 0} onClick={generate}>Générer le contrat</Button>
        </>}
      />
      <div className="contract-builder">
        <div className="col" style={{ gap: 14 }}>
          <Card title="1. Client">
            <div className="col" style={{ gap: 10 }}>
              <Field label="Client" required><CompanyPicker value={companyId} onChange={chooseClient} /></Field>
              {companyId && (
                <>
                  <div className="grid-2">
                    <Field label="Raison sociale"><input className="input" value={p.client.name} onChange={(e) => setClient({ name: e.target.value })} /></Field>
                    <Field label="SIRET"><input className="input" value={p.client.siret} onChange={(e) => setClient({ siret: e.target.value })} /></Field>
                  </div>
                  <Field label="Adresse"><input className="input" value={p.client.address} onChange={(e) => setClient({ address: e.target.value })} /></Field>
                  <div className="grid-2">
                    <Field label="Représenté par" help="Nom et qualité, ex. « Paul Martin, gérant »"><input className="input" value={p.client.representative} onChange={(e) => setClient({ representative: e.target.value })} /></Field>
                    <Field label="E-mail"><input className="input" value={p.client.email} onChange={(e) => setClient({ email: e.target.value })} /></Field>
                  </div>
                  <Field label="Devis lié (facultatif)" help="Reprend ses prestations et son prix ; le devis passera à « Accepté » à la signature si vous le souhaitez.">
                    <select className="input" value={quoteId ?? ''} onChange={(e) => importQuote(e.target.value ? Number(e.target.value) : null)}>
                      <option value="">Aucun</option>
                      {quotes?.map((q) => <option key={q.id} value={q.id}>{q.number}{q.title ? ` — ${q.title}` : ''} ({formatEuro(q.total_ht_cents)} HT)</option>)}
                    </select>
                  </Field>
                </>
              )}
            </div>
          </Card>

          <Card title="2. Offre et conditions">
            <div className="col" style={{ gap: 10 }}>
              <div className="grid-2">
                <Field label="Partir d'une offre enregistrée">
                  <select className="input" value={offerId} onChange={(e) => applyOffer(e.target.value)}>
                    {offers?.map((o) => <option key={o.id} value={o.id}>{o.offerName}</option>)}
                  </select>
                </Field>
                <Field label="Nom de l'offre" required><input className="input" value={p.offerName} onChange={(e) => set({ offerName: e.target.value })} /></Field>
              </div>
              <Field label="Objet : le Prestataire accompagne le Client pour…"><input className="input" value={p.purpose} onChange={(e) => set({ purpose: e.target.value })} placeholder="améliorer sa visibilité en ligne" /></Field>
              <div className="seg" role="radiogroup" aria-label="Type de contrat">
                <button className={recurrent ? 'on' : ''} onClick={() => set({ kind: 'recurrent' })} role="radio" aria-checked={recurrent}>Abonnement récurrent</button>
                <button className={!recurrent ? 'on' : ''} onClick={() => set({ kind: 'unique' })} role="radio" aria-checked={!recurrent}>Paiement unique</button>
              </div>
              {recurrent ? (
                <div className="grid-2">
                  <Field label="Facturation">
                    <select className="input" value={p.periodicity} onChange={(e) => set({ periodicity: e.target.value as ContractParams['periodicity'] })}>
                      {PERIODICITIES.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
                    </select>
                  </Field>
                  <Field label="Durée d'engagement">
                    <div className="row" style={{ gap: 6 }}>
                      <select className="input" value={DURATIONS.includes(p.engagementMonths) ? p.engagementMonths : 'autre'} onChange={(e) => e.target.value !== 'autre' && set({ engagementMonths: Number(e.target.value) })}>
                        {DURATIONS.map((d) => <option key={d} value={d}>{d} mois</option>)}
                        <option value="autre">Autre…</option>
                      </select>
                      <input className="input" type="number" min={1} max={120} style={{ width: 80 }} value={p.engagementMonths} onChange={(e) => set({ engagementMonths: Math.round(Number(e.target.value) || 0) })} aria-label="Durée en mois" />
                    </div>
                  </Field>
                  <div><Switch checked={p.tacitRenewal} onChange={(v) => set({ tacitRenewal: v })} label="Reconduction tacite" /></div>
                  {p.tacitRenewal && <Field label="Préavis de résiliation (mois)"><input className="input" type="number" min={0} max={12} value={p.noticeMonths} onChange={(e) => set({ noticeMonths: Math.round(Number(e.target.value) || 0) })} /></Field>}
                </div>
              ) : (
                <div className="grid-2">
                  <Field label="Acompte à la signature (%)"><input className="input" type="number" min={0} max={100} value={p.depositPercent} onChange={(e) => set({ depositPercent: Math.round(Number(e.target.value) || 0) })} /></Field>
                  <Field label="Délai de réalisation" help="Ex. « 4 semaines après réception des contenus »"><input className="input" value={p.deliveryText} onChange={(e) => set({ deliveryText: e.target.value })} /></Field>
                </div>
              )}
              <div className="grid-3">
                <Field label={recurrent ? `Prix par ${per?.key === 'annuel' ? 'an' : per?.label.toLowerCase().replace('mensuel', 'mois').replace('trimestriel', 'trimestre').replace('semestriel', 'semestre')}` : 'Prix total'} required>
                  <MoneyInput value={p.priceCents} onChange={(v) => set({ priceCents: Math.max(0, v) })} />
                </Field>
                <Field label="Paiement sous (jours)"><input className="input" type="number" min={0} max={60} value={p.paymentDays} onChange={(e) => set({ paymentDays: Math.round(Number(e.target.value) || 0) })} /></Field>
                <Field label="Prise d'effet"><input className="input" type="date" value={p.startDate} onChange={(e) => set({ startDate: e.target.value })} /></Field>
              </div>
            </div>
          </Card>

          <Card title="3. Prestations incluses (article 2)">
            <div className="col" style={{ gap: 10 }}>
              <div className="small muted">Modifiez, ajoutez ou supprimez des lignes. Le texte entre crochets, ex. [nombre], est surligné dans le contrat tant qu'il n'est pas remplacé.</div>
              <LinesEditor lines={p.services} onChange={(services) => set({ services })} placeholder="Prestation incluse" />
              {catalog && catalog.length > 0 && (
                <Field label="Ajouter une prestation du catalogue">
                  <select className="input" value="" onChange={(e) => { const s = catalog.find((x) => x.id === Number(e.target.value)); if (s) set({ services: [...p.services, s.description ? `${s.name} : ${s.description}` : s.name] }); }}>
                    <option value="">Choisir…</option>
                    {catalog.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </Field>
              )}
              <Switch checked={p.adsBudgetClause} onChange={(v) => set({ adsBudgetClause: v })} label="Mention « budget publicitaire non inclus, comptes au nom du Client »" />
              {recurrent && <Switch checked={p.monthlyReportClause} onChange={(v) => set({ monthlyReportClause: v })} label="Mention « détail présenté lors du point mensuel »" />}
            </div>
          </Card>

          <Card title="4. Prestations non incluses et engagements du Client">
            <div className="col" style={{ gap: 10 }}>
              <Field label="Ne sont pas inclus (article 3)"><textarea className="input" rows={3} value={p.excluded} onChange={(e) => set({ excluded: e.target.value })} /></Field>
              <div className="strong small">Engagements du Client (article 4)</div>
              <LinesEditor lines={p.clientDuties} onChange={(clientDuties) => set({ clientDuties })} placeholder="Engagement du Client" />
              <Field label="Délai de validation des contenus (jours)" help="Remplace {validation} dans les engagements."><input className="input" type="number" min={1} max={60} value={p.validationDays} onChange={(e) => set({ validationDays: Math.round(Number(e.target.value) || 0) })} style={{ width: 120 }} /></Field>
            </div>
          </Card>

          <Card title="5. Conditions particulières (facultatif)">
            <Field label="Ajoutées dans un article dédié, avant « Droit applicable »" help="Ex. remise, calendrier particulier. Séparez les paragraphes par une ligne vide.">
              <textarea className="input" rows={3} value={p.particular} onChange={(e) => set({ particular: e.target.value })} />
            </Field>
          </Card>
        </div>

        <div className="contract-preview">
          {errors.length > 0 && <Alert tone="danger">{errors.join(' ')}</Alert>}
          {info.missing.length > 0 && <Alert tone="warning" title="Cases à compléter">{info.missing.join(', ')}. Elles apparaissent surlignées dans le contrat.</Alert>}
          {info.notes.length > 0 && (
            <Alert tone="info" title="Passages à faire relire par votre avocat">
              Ces passages n'existent pas dans le contrat qu'il a relu :
              <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{info.notes.map((n) => <li key={n}>{n}</li>)}</ul>
            </Alert>
          )}
          <div className="card" style={{ padding: 8 }}><PdfViewer bytes={pdf} initialScale={0.9} /></div>
        </div>
      </div>
    </>
  );
}

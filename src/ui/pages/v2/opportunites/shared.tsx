/**
 * Opportunités (V2) : éléments partagés entre le pipeline, la liste, les
 * prévisions et la fiche (montants honnêtes, formulaires, gain et perte).
 */
import { useState } from 'react';
import { useApp, useQ } from '../../../core/app';
import type { Domain } from '../../../core/query';
import { Button, Dialog } from '../../../ds/components';
import { formatEuro, today } from '@/lib/format';
import { LOST_REASONS } from '@/domain/prospectStatus';
import { listStages } from '@/domain/pipeline';
import {
  STAGE_GROUPS, groupTarget, createDeal, markLost, markWon, updateDeal, weightedOf, wonPrefill, type Deal, type Totals,
} from '@/domain/v2/opportunities';
import './opportunites.css';

/** Domaines rafraîchis après une écriture sur une opportunité. */
export const OPP_DOMAINS: Domain[] = ['opportunites', 'clients', 'accueil', 'objectifs', 'projets'];

export function Unknown({ children = 'inconnu', title = 'Donnée non disponible : elle n’est pas comptée comme zéro' }: { children?: string; title?: string }) {
  return <span className="v-unknown" title={title}>{children}</span>;
}

/** Montant d'une affaire : connu, « 0 € saisi », ou « Montant inconnu ». */
export function DealAmount({ d, long }: { d: Pick<Deal, 'known' | 'amount_cents'>; long?: boolean }) {
  if (!d.known) return <Unknown title="Montant non renseigné : exclu des totaux et du pondéré">{long ? 'Montant inconnu' : 'inconnu'}</Unknown>;
  if (d.amount_cents === 0) return <span><span className="v-strong v-num">0 €</span> <span className="v-faint" title="Montant saisi à zéro : compté pour 0 €">saisi</span></span>;
  return <span className="v-strong v-num">{formatEuro(d.amount_cents)}</span>;
}

export function WeightedAmount({ d }: { d: Pick<Deal, 'known' | 'amount_cents' | 'stage_probability'> }) {
  const w = weightedOf(d);
  return w == null ? <span className="v-faint">—</span> : <span className="v-num">{formatEuro(w)}</span>;
}

/** Résumé honnête d'un ensemble : connus, pondéré, sans montant. */
export function totalsText(t: Totals): string {
  const parts = [`${t.count} affaire${t.count > 1 ? 's' : ''}`];
  if (t.knownCount) parts.push(`${formatEuro(t.knownCents)} HT connus sur ${t.knownCount}`, `pondéré ${formatEuro(t.weightedCents)}`);
  return parts.join(' · ');
}

export function UnknownCount({ n, suffix = 'sans montant' }: { n: number; suffix?: string }) {
  if (!n) return null;
  return <Unknown title="Montants non renseignés : exclus des totaux et du pondéré">{`${n} ${suffix}`}</Unknown>;
}

export function monthLabel(m: string): string {
  const [y, mo] = m.split('-').map(Number);
  const s = new Date(y, mo - 1, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** « 1 490,50 » → 149050 centimes ; vide → null ; invalide → NaN. */
export function parseEuros(s: string): number | null {
  const t = s.replace(/[\s\u00a0\u202f€]/g, '').replace(',', '.');
  if (!t) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return NaN;
  return Math.round(Number(t) * 100);
}

export function centsToInput(c: number | null): string {
  return c == null ? '' : (c / 100).toFixed(2).replace('.', ',').replace(/,00$/, '');
}

/** Étapes d'affaire proposées : les 5 étapes ouvertes validées, chacune portée par une étape existante (rien n'est renommé). */
export function useBusinessStages() {
  return useQ('opportunites', ['etapes'], async (c) => {
    const all = await listStages(c.db);
    return STAGE_GROUPS.filter((g) => !['a_qualifier', 'gagnee', 'perdue'].includes(g.key))
      .map((g) => { const t = groupTarget(all, g.key); return t ? { ...t, name: g.label } : null; })
      .filter((x): x is NonNullable<typeof x> => !!x);
  });
}

// ---------------------------------------------------------------- Création et modification

export function DealFormDialog({ deal, companyId, onClose, onCreated }: { deal?: Deal; companyId?: number; onClose: () => void; onCreated?: (id: number) => void }) {
  const { ctx, run } = useApp();
  const stages = useBusinessStages();
  const companies = useQ('opportunites', ['entreprises'], (c) => c.db.all<{ id: number; name: string }>('SELECT id, name FROM companies WHERE archived_at IS NULL AND merged_into_id IS NULL ORDER BY name COLLATE NOCASE'), { enabled: !deal && !companyId });
  const [title, setTitle] = useState(deal?.title ?? '');
  const [company, setCompany] = useState<number | ''>(deal?.company_id ?? companyId ?? '');
  const [stage, setStage] = useState<number | ''>('');
  const [amount, setAmount] = useState(deal && deal.known ? centsToInput(deal.amount_cents) : '');
  const [date, setDate] = useState(deal?.expected_close_date ?? '');
  const [need, setNeed] = useState(deal?.need ?? '');
  const contacts = useQ('opportunites', ['contacts-entreprise', company], (c) => c.db.all<{ id: number; name: string; job_title: string | null; is_primary: number }>(
    "SELECT id, TRIM(COALESCE(first_name, '') || ' ' || last_name) AS name, job_title, is_primary FROM contacts WHERE company_id = ? AND archived_at IS NULL ORDER BY is_primary DESC, last_name COLLATE NOCASE", [company]), { enabled: company !== '' });
  const [contact, setContact] = useState<number | '' | null>(deal ? deal.contact_id ?? '' : null);
  // Un seul interlocuteur : proposé d'office ; plusieurs : à choisir (aucune sélection arbitraire).
  const contactValue: number | '' = contact ?? (contacts.data?.length === 1 ? contacts.data[0].id : '');
  const cents = parseEuros(amount);
  const amountOk = cents === null || Number.isFinite(cents);
  const valid = title.trim() !== '' && company !== '' && amountOk;
  const save = async () => {
    if (deal) {
      const ok = await run(async () => { await updateDeal(ctx.db, deal.id, { title, amount_cents: cents, contact_id: contactValue === '' ? null : contactValue, expected_close_date: date || null, need: need.trim() || null }); return true; }, 'Opportunité enregistrée', { invalidate: OPP_DOMAINS });
      if (ok) onClose();
      return;
    }
    const id = await run(() => createDeal(ctx.db, { company_id: Number(company), contact_id: contactValue === '' ? null : contactValue, title, amount_cents: cents, stage_id: stage === '' ? null : stage, expected_close_date: date || null, need: need.trim() || null }), 'Opportunité créée', { invalidate: OPP_DOMAINS });
    if (id) { onClose(); onCreated?.(id); }
  };
  return (
    <Dialog title={deal ? 'Modifier l’opportunité' : 'Nouvelle opportunité'} onClose={onClose}
      footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={!valid} onClick={save}>{deal ? 'Enregistrer' : 'Créer'}</Button></>}>
      <div className="v-stack">
        <div className="v-field"><label htmlFor="opp-title">Intitulé</label>
          <input id="opp-title" className="v-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="ex. Refonte du site et SEO local" data-autofocus />
        </div>
        {!deal && !companyId && (
          <div className="v-field"><label htmlFor="opp-company">Entreprise</label>
            <select id="opp-company" className="v-select" value={company} onChange={(e) => setCompany(e.target.value ? Number(e.target.value) : '')}>
              <option value="">Choisir…</option>
              {companies.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
        )}
        {!deal && (
          <div className="v-field"><label htmlFor="opp-stage">Étape</label>
            <select id="opp-stage" className="v-select" value={stage} onChange={(e) => setStage(e.target.value ? Number(e.target.value) : '')}>
              <option value="">Première étape (contact établi)</option>
              {stages.data?.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.default_probability} %</option>)}
            </select>
          </div>
        )}
        <div className="v-row v-gap3 opp-form-row">
          <div className="v-field"><label htmlFor="opp-amount">Montant estimé (€ HT)</label>
            <input id="opp-amount" className="v-input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="inconnu" aria-invalid={!amountOk} aria-describedby="opp-amount-help" />
            <span id="opp-amount-help" className="v-help">{amountOk ? 'Laissez vide si le montant est inconnu : il ne sera pas compté comme zéro.' : 'Montant invalide (ex. 1 490,00).'}</span>
          </div>
          <div className="v-field"><label htmlFor="opp-date">Signature prévue</label>
            <input id="opp-date" type="date" className="v-input" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>
        {company !== '' && (
          <div className="v-field"><label htmlFor="opp-contact">Contact</label>
            <select id="opp-contact" className="v-select" value={contactValue} onChange={(e) => setContact(e.target.value ? Number(e.target.value) : '')}>
              <option value="">{contacts.data?.length ? 'Aucun contact rattaché' : 'Aucun contact dans la fiche entreprise'}</option>
              {contacts.data?.map((k) => <option key={k.id} value={k.id}>{k.name}{k.job_title ? ` — ${k.job_title}` : ''}{k.is_primary ? ' (principal)' : ''}</option>)}
            </select>
          </div>
        )}
        <div className="v-field"><label htmlFor="opp-need">Besoin</label>
          <textarea id="opp-need" className="v-textarea" rows={3} value={need} onChange={(e) => setNeed(e.target.value)} placeholder="Ce que le client cherche à obtenir (déclaratif)" />
        </div>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Perte

export function LostDialog({ deal, onClose, onDone }: { deal: Pick<Deal, 'id' | 'title'>; onClose: () => void; onDone?: () => void }) {
  const { ctx, run } = useApp();
  const [reason, setReason] = useState('');
  const [detail, setDetail] = useState('');
  const full = reason === 'Autre' ? detail.trim() : [reason, detail.trim()].filter(Boolean).join(' — ');
  const valid = reason !== '' && full !== '';
  const save = async () => {
    const ok = await run(async () => { await markLost(ctx.db, deal.id, full); return true; }, 'Opportunité marquée perdue', { invalidate: OPP_DOMAINS });
    if (ok) { onClose(); onDone?.(); }
  };
  return (
    <Dialog title="Marquer perdue" onClose={onClose}
      footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={!valid} onClick={save}>Marquer perdue</Button></>}>
      <div className="v-stack">
        <p className="v-muted opp-m0">« {deal.title} » passe en « Perdue ». Le motif est obligatoire ; l’historique est conservé.</p>
        <fieldset className="opp-reasons">
          <legend>Motif de la perte</legend>
          {LOST_REASONS.map((r) => (
            <label key={r} className="opp-radio">
              <input type="radio" name="opp-lost" value={r} checked={reason === r} onChange={() => setReason(r)} />{r}
            </label>
          ))}
        </fieldset>
        <div className="v-field"><label htmlFor="opp-lost-detail">Précision{reason === 'Autre' ? ' (obligatoire)' : ' (facultatif)'}</label>
          <input id="opp-lost-detail" className="v-input" value={detail} onChange={(e) => setDetail(e.target.value)} />
        </div>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Gain → projet

export function WonDialog({ deal, onClose, onDone }: { deal: Deal; onClose: () => void; onDone?: (projectId: number | null) => void }) {
  const { ctx, run } = useApp();
  const pre = useQ('opportunites', ['gain', deal.id], (c) => wonPrefill(c.db, deal.id));
  const [createProject, setCreateProject] = useState(true);
  const [name, setName] = useState<string | null>(null);
  const [tpl, setTpl] = useState<number | '' | null>(null);
  const [quote, setQuote] = useState<number | '' | null>(null);
  const [amount, setAmount] = useState('');
  const [start, setStart] = useState(today());
  const p = pre.data;
  const projectName = name ?? p?.projectName ?? deal.title;
  const templateId = tpl ?? p?.templateId ?? '';
  const quoteId = quote ?? p?.quoteId ?? '';
  const finalCents = parseEuros(amount);
  const amountOk = finalCents === null || Number.isFinite(finalCents);
  const services = p?.services.filter((s) => s.quote_id === quoteId) ?? [];
  const chosenQuote = p?.quotes.find((q) => q.id === quoteId);
  const projectAmount = chosenQuote ? chosenQuote.total_ht_cents : finalCents ?? (deal.known ? deal.amount_cents : null);
  const save = async () => {
    const r = await run(
      () => markWon(ctx.db, deal.id, {
        createProject: createProject && !p?.existingProjectId, projectName, templateId: templateId === '' ? null : templateId,
        quoteId: quoteId === '' ? null : quoteId, finalAmountCents: deal.known ? null : finalCents, startDate: start || null,
      }),
      createProject && !p?.existingProjectId ? `Opportunité gagnée · projet « ${projectName} » créé` : 'Opportunité gagnée',
      { invalidate: OPP_DOMAINS },
    );
    if (r) { onClose(); onDone?.(r.projectId); }
  };
  return (
    <Dialog title="Marquer gagnée" size="lg" onClose={onClose}
      footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={!p || !amountOk || (createProject && !projectName.trim())} onClick={save}>Confirmer le gain</Button></>}>
      <div className="v-stack">
        <p className="v-muted opp-m0">« {deal.title} » passe en « Gagnée » et {deal.company_name} devient client (statut de relation « Client »). Rien n’est émis ni envoyé.</p>
        {!deal.known && (
          <div className="v-field"><label htmlFor="won-amount">Montant final (€ HT)</label>
            <input id="won-amount" className="v-input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="inconnu" aria-invalid={!amountOk} aria-describedby="won-amount-help" />
            <span id="won-amount-help" className="v-help">{amountOk ? 'Facultatif : sans saisie, le montant reste « inconnu ».' : 'Montant invalide.'}</span>
          </div>
        )}
        {p?.existingProjectId ? (
          <p className="v-sm">Un projet existe déjà pour cette opportunité : aucun second projet ne sera créé.</p>
        ) : (
          <>
            <label className="opp-check"><input type="checkbox" checked={createProject} onChange={(e) => setCreateProject(e.target.checked)} />Créer le projet</label>
            {createProject && (
              <div className="v-stack opp-won-project">
                <div className="v-field"><label htmlFor="won-name">Nom du projet</label>
                  <input id="won-name" className="v-input" value={projectName} onChange={(e) => setName(e.target.value)} />
                </div>
                <div className="v-row v-gap3 opp-form-row">
                  <div className="v-field"><label htmlFor="won-tpl">Modèle</label>
                    <select id="won-tpl" className="v-select" value={templateId} onChange={(e) => setTpl(e.target.value ? Number(e.target.value) : '')}>
                      <option value="">Aucun modèle</option>
                      {p?.templates.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.tasks} tâches)</option>)}
                    </select>
                  </div>
                  <div className="v-field"><label htmlFor="won-start">Début</label>
                    <input id="won-start" type="date" className="v-input" value={start} onChange={(e) => setStart(e.target.value)} />
                  </div>
                </div>
                <div className="v-field"><label htmlFor="won-quote">Devis repris</label>
                  <select id="won-quote" className="v-select" value={quoteId} onChange={(e) => setQuote(e.target.value ? Number(e.target.value) : '')} disabled={!p?.quotes.length}>
                    <option value="">{p?.quotes.length ? 'Aucun devis' : 'Aucun devis lié à cette opportunité'}</option>
                    {p?.quotes.map((q) => <option key={q.id} value={q.id}>{q.number ?? 'Brouillon'} · {q.title || 'sans objet'} · {formatEuro(q.total_ht_cents)} HT</option>)}
                  </select>
                </div>
                <dl className="v-kv">
                  <dt>Client</dt><dd>{deal.company_name}</dd>
                  <dt>Montant du projet</dt><dd>{projectAmount == null ? <Unknown /> : `${formatEuro(projectAmount)} HT`}</dd>
                  <dt>Prestations</dt><dd>{services.length ? services.map((s) => s.designation).join(' ; ') : <span className="v-faint">aucune (pas de devis repris)</span>}</dd>
                </dl>
              </div>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}

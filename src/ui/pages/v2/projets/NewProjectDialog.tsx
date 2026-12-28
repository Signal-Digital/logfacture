/** Création d'un projet, depuis un modèle (« Site vitrine » par défaut) et éventuellement un devis accepté. */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp, useQ } from '../../../core/app';
import { Button, Dialog } from '../../../ds/components';
import { acceptedQuotesWithoutProject, createProjectFromTemplate, listCompanyChoices, listTemplates, templateEstimate } from '@/domain/v2/projects';
import { formatMinutes } from '@/domain/v2/time';
import { formatEuro, today } from '@/lib/format';

function parseEuro(s: string): number | null {
  const v = s.replace(/\s/g, '').replace('€', '').replace(',', '.');
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
}

export function NewProjectDialog({ onClose, presetCompany, presetQuote, presetTemplate }: { onClose: () => void; presetCompany?: number | null; presetQuote?: number | null; presetTemplate?: string | null }) {
  const { ctx, run } = useApp();
  const nav = useNavigate();
  const companies = useQ('projets', ['clients-choix'], (c) => listCompanyChoices(c.db));
  const templates = useQ('projets', ['modeles'], (c) => listTemplates(c.db));
  const [companyId, setCompanyId] = useState<number | ''>(presetCompany ?? '');
  const quotes = useQ('projets', ['devis-libres', companyId], (c) => (companyId ? acceptedQuotesWithoutProject(c.db, companyId) : Promise.resolve([])));
  const [name, setName] = useState('');
  const [tpl, setTpl] = useState<string>(presetTemplate ?? 'site-vitrine');
  const [quoteId, setQuoteId] = useState<number | ''>(presetQuote ?? '');
  const [start, setStart] = useState(today());
  const [amount, setAmount] = useState('');
  useEffect(() => {
    const q = quotes.data?.find((x) => x.id === quoteId);
    if (q) {
      setAmount((q.total_ht_cents / 100).toFixed(2).replace('.', ','));
      setName((n) => n || q.title);
    }
  }, [quoteId, quotes.data]);
  const amountCents = parseEuro(amount);
  const valid = !!companyId && name.trim() !== '' && !Number.isNaN(amountCents);
  const chosen = templates.data?.find((t) => t.key === tpl);
  const save = async () => {
    const id = await run(
      () => createProjectFromTemplate(ctx.db, { company_id: Number(companyId), name, template_key: tpl || null, start_date: start, quote_id: quoteId || null, contract_amount_cents: amountCents ?? null }),
      'Projet créé',
      { invalidate: ['projets', 'clients'] },
    );
    if (id) { onClose(); nav(`/projets/${id}`); }
  };
  const est = chosen ? templateEstimate(chosen) : null;
  return (
    <Dialog title="Nouveau projet" onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={!valid} onClick={save}>Créer le projet</Button></>}>
      <div className="v-stack">
        <div className="v-field"><label htmlFor="np-client">Client</label>
          <select id="np-client" className="v-select" value={companyId} data-autofocus onChange={(e) => { setCompanyId(e.target.value ? Number(e.target.value) : ''); setQuoteId(''); }}>
            <option value="">Choisir une entreprise…</option>
            <optgroup label="Clients">{companies.data?.filter((c) => c.kind === 'client').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
            <optgroup label="Autres entreprises">{companies.data?.filter((c) => c.kind !== 'client').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
          </select>
        </div>
        {!!companyId && !!quotes.data?.length && (
          <div className="v-field"><label htmlFor="np-quote">Devis accepté (facultatif)</label>
            <select id="np-quote" className="v-select" value={quoteId} onChange={(e) => setQuoteId(e.target.value ? Number(e.target.value) : '')}>
              <option value="">Sans devis</option>
              {quotes.data.map((q) => <option key={q.id} value={q.id}>{q.number ?? 'Devis'} · {q.title} · {formatEuro(q.total_ht_cents)} HT</option>)}
            </select>
            <span className="v-help">Le montant HT et l’intitulé sont repris du devis ; rien n’est facturé ni envoyé.</span>
          </div>
        )}
        <div className="v-field"><label htmlFor="np-name">Nom du projet</label>
          <input id="np-name" className="v-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="ex. Site vitrine — 5 pages" />
        </div>
        <div className="v-field"><label htmlFor="np-tpl">Modèle</label>
          <select id="np-tpl" className="v-select" value={tpl} onChange={(e) => setTpl(e.target.value)}>
            <option value="">Sans modèle (projet vide)</option>
            {templates.data?.map((t) => <option key={t.key} value={t.key}>{t.name}{t.builtin ? ' (intégré)' : ''}</option>)}
          </select>
          {chosen && (
            <span className="v-help">
              {chosen.milestones.length} jalons · {chosen.tasks.length} tâches · {chosen.deliverables.length} livrables · temps estimé {est == null ? 'non renseigné' : formatMinutes(est)} (à valider)
            </span>
          )}
        </div>
        <div className="v-row v-gap3">
          <div className="v-field" style={{ flex: 1 }}><label htmlFor="np-start">Date de début</label>
            <input id="np-start" type="date" className="v-input" value={start} onChange={(e) => setStart(e.target.value)} />
          </div>
          <div className="v-field" style={{ flex: 1 }}><label htmlFor="np-amount">Montant HT (€)</label>
            <input id="np-amount" className="v-input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="inconnu si vide" aria-invalid={Number.isNaN(amountCents)} />
          </div>
        </div>
      </div>
    </Dialog>
  );
}

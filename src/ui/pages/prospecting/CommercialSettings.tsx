/**
 * Réglages commerciaux (phase 2) : offres validées, références réelles,
 * expérience citée, seuils du score V2 et score utilisé par la tournée.
 * Rien n'est cité dans un message tant qu'une entrée n'est pas « validée ».
 */
import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useApp } from '../../core/app';
import { useLeaveGuard } from '../../core/guard';
import { Alert, Button, Card, Checkbox, Field } from '../../components/ui';
import { setSetting, type CommercialOffer, type CommercialReference, type CommercialSettings } from '@/domain/settings';
import { logEvent } from '@/domain/audit';

const slug = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || `x${Date.now()}`;

export function CommercialSettingsCard() {
  const { settings, ctx, run, reloadSettings } = useApp();
  const [v, setV] = useState<CommercialSettings>(settings.commercial);
  const [dirty, setDirty] = useState(false);
  useLeaveGuard(dirty);
  const set = (p: Partial<CommercialSettings>) => { setV((x) => ({ ...x, ...p })); setDirty(true); };
  const setOffer = (i: number, p: Partial<CommercialOffer>) => set({ offers: v.offers.map((o, n) => (n === i ? { ...o, ...p } : o)) });
  const setRef = (i: number, p: Partial<CommercialReference>) => set({ references: v.references.map((o, n) => (n === i ? { ...o, ...p } : o)) });
  const bad = v.score_eligible_min < 0 || v.score_priority_min > 100 || v.score_eligible_min >= v.score_priority_min
    || v.offers.some((o) => o.validated && (!o.label.trim() || !o.summary.trim()))
    || v.references.some((r) => r.validated && (!r.label.trim() || !r.summary.trim()));
  const save = async () => {
    const next: CommercialSettings = {
      ...v,
      offers: v.offers.map((o) => ({ ...o, key: o.key || slug(o.label), price_from_eur: o.price_from_eur && o.price_from_eur > 0 ? Math.round(o.price_from_eur) : null })),
      references: v.references.map((r) => ({ ...r, key: r.key || slug(r.label) })),
    };
    await run(async () => {
      await setSetting(ctx.db, 'commercial', next);
      await logEvent(ctx.db, { entity: 'prospection', id: 0, action: 'modification', summary: `Offres et références : ${next.offers.filter((o) => o.validated).length} offre(s) et ${next.references.filter((r) => r.validated).length} référence(s) validée(s), seuils ${next.score_priority_min}/${next.score_eligible_min}, ${next.technologies.filter((t) => t.validated).length} technologie(s) validée(s), tournée en score ${next.round_scoring.toUpperCase()}` });
      await reloadSettings();
      setDirty(false);
    }, 'Réglages commerciaux enregistrés');
  };
  return (
    <Card title="Offres, références et score V2" foot={<div className="row" style={{ justifyContent: 'space-between' }}><span className="small muted">{dirty ? 'Modifications non enregistrées' : 'Réglages à jour'}</span><Button variant="primary" disabled={!dirty || bad} onClick={save}>Enregistrer</Button></div>}>
      <div className="col" style={{ gap: 14 }}>
        <Alert tone="info">Les messages ne citent que les offres et références marquées <b>validée</b>. Aucune référence, aucun résultat ni chiffre n'est inventé : le validateur refuse tout message qui en cite sans validation.</Alert>
        <div>
          <div className="row" style={{ justifyContent: 'space-between' }}><b>Offres commerciales</b><Button size="sm" icon={Plus} onClick={() => set({ offers: [...v.offers, { key: '', label: '', family: 'direct', summary: '', price_from_eur: null, validated: false }] })}>Ajouter</Button></div>
          {v.offers.map((o, i) => (
            <div key={i} className="col" style={{ gap: 6, padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
              <div className="row wrap">
                <input className="input" style={{ maxWidth: 240 }} aria-label="Nom de l'offre" value={o.label} placeholder="Nom de l'offre" onChange={(e) => setOffer(i, { label: e.target.value })} />
                <select className="input" style={{ maxWidth: 200 }} aria-label="Type de clientèle de l'offre" value={o.family} onChange={(e) => setOffer(i, { family: e.target.value as CommercialOffer['family'] })}>
                  <option value="direct">Clients directs</option>
                  <option value="partenaire">Partenaires</option>
                </select>
                <input className="input" style={{ maxWidth: 150 }} type="number" min={0} aria-label="Prix à partir de (€)" value={o.price_from_eur ?? ''} placeholder="À partir de (€)" onChange={(e) => setOffer(i, { price_from_eur: e.target.value ? Number(e.target.value) : null })} />
                <Checkbox checked={o.validated} onChange={(b) => setOffer(i, { validated: b })} label="Validée (citable)" />
                <Button size="sm" variant="ghost" icon={Trash2} aria-label="Retirer" onClick={() => set({ offers: v.offers.filter((_, n) => n !== i) })} />
              </div>
              <input className="input" aria-label="Phrase reprise dans les messages" value={o.summary} placeholder="Phrase reprise dans les messages : « Je propose … »" onChange={(e) => setOffer(i, { summary: e.target.value })} />
            </div>
          ))}
        </div>
        <div>
          <div className="row" style={{ justifyContent: 'space-between' }}><b>Références réelles</b><Button size="sm" icon={Plus} onClick={() => set({ references: [...v.references, { key: '', label: '', summary: '', url: '', family: 'tous', validated: false }] })}>Ajouter</Button></div>
          {!v.references.length && <div className="small muted">Aucune référence : les messages n'en citent aucune. Ajoutez uniquement des réalisations réelles, avec l'accord du client.</div>}
          {v.references.map((r, i) => (
            <div key={i} className="col" style={{ gap: 6, padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
              <div className="row wrap">
                <input className="input" style={{ maxWidth: 260 }} aria-label="Projet ou client de référence" value={r.label} placeholder="Projet ou client (ex. le site de la boulangerie Dupont)" onChange={(e) => setRef(i, { label: e.target.value })} />
                <select className="input" style={{ maxWidth: 200 }} aria-label="Type de clientèle de la référence" value={r.family} onChange={(e) => setRef(i, { family: e.target.value as CommercialReference['family'] })}>
                  <option value="tous">Toutes les campagnes</option>
                  <option value="direct">Clients directs</option>
                  <option value="partenaire">Partenaires</option>
                </select>
                <Checkbox checked={r.validated} onChange={(b) => setRef(i, { validated: b })} label="Validée (citable)" />
                <Button size="sm" variant="ghost" icon={Trash2} aria-label="Retirer" onClick={() => set({ references: v.references.filter((_, n) => n !== i) })} />
              </div>
              <input className="input" value={r.summary} placeholder="Ce qui a été réalisé, en une phrase" onChange={(e) => setRef(i, { summary: e.target.value })} />
              <input className="input" value={r.url} placeholder="Adresse (facultative, jamais dans un premier email)" onChange={(e) => setRef(i, { url: e.target.value })} />
            </div>
          ))}
        </div>
        <Field label="Votre expérience (citée aux entreprises du bâtiment)" help="Laissez vide pour ne pas la citer.">
          <input className="input" value={v.sender_background} onChange={(e) => set({ sender_background: e.target.value })} />
        </Field>
        <div className="row wrap" style={{ gap: 16 }}>
          <Field label="Seuil « prioritaire »" help="70 à 100 par défaut."><input className="input" type="number" min={1} max={100} value={v.score_priority_min} onChange={(e) => set({ score_priority_min: Number(e.target.value) })} style={{ width: 100 }} /></Field>
          <Field label="Seuil « éligible après validation »" help="50 par défaut. En dessous : non retenu ou à approfondir."><input className="input" type="number" min={0} max={99} value={v.score_eligible_min} onChange={(e) => set({ score_eligible_min: Number(e.target.value) })} style={{ width: 100 }} /></Field>
          <Field label="Score utilisé par la tournée générale" help="Les campagnes utilisent toujours le score commercial (barèmes directs / partenaires).">
            <select className="input" value={v.round_scoring} onChange={(e) => set({ round_scoring: e.target.value as CommercialSettings['round_scoring'] })}>
              <option value="v1">Score actuel (V1)</option>
              <option value="v2">Score commercial</option>
            </select>
          </Field>
        </div>
        {v.score_eligible_min >= v.score_priority_min && <Alert tone="danger">Le seuil « éligible » doit être inférieur au seuil « prioritaire ».</Alert>}
        <Field label="Technologies que vous maîtrisez et acceptez de citer" help="Une technologie non cochée est refusée par le validateur dans tous les messages.">
          <div className="row wrap" style={{ gap: 12 }}>
            {v.technologies.map((t, i) => (
              <Checkbox key={t.name} checked={t.validated} label={t.name} onChange={(b) => set({ technologies: v.technologies.map((x, n) => (n === i ? { ...x, validated: b } : x)) })} />
            ))}
          </div>
        </Field>
      </div>
    </Card>
  );
}

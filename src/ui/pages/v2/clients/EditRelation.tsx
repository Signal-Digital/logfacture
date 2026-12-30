/**
 * Modification d'une fiche depuis la nouvelle interface (sans passer par
 * l'ancienne) : coordonnées de l'entreprise et contacts. Même moteur que
 * l'ancienne fiche (`updateCompany`, `createContact`, `updateContact`,
 * `archiveContact`) : contrôles, journal et doublons identiques.
 */
import { useEffect, useState } from 'react';
import { useApp } from '../../../core/app';
import type { Domain } from '../../../core/query';
import { Button, Dialog } from '../../../ds/components';
import { archiveContact, createContact, getCompany, listContacts, updateCompany, updateContact, validateCompany, validateContact, type Contact } from '@/domain/companies';
import { useQ } from '../../../core/app';
import { Pencil, Plus } from 'lucide-react';

const INVALIDATE: Domain[] = ['clients', 'opportunites', 'accueil', 'prospection', 'messagerie'];

type Fields = Record<string, string>;
const COMPANY_KEYS = ['name', 'legal_form', 'siret', 'vat_number', 'sector', 'address_line1', 'address_line2', 'postal_code', 'city', 'phone', 'email', 'website', 'gbp_url', 'source', 'next_action', 'next_action_date', 'notes'] as const;

function Input({ id, label, value, onChange, type = 'text', help, wide, placeholder, autoFocus }: {
  id: string; label: string; value: string; onChange: (v: string) => void; type?: string; help?: string; wide?: boolean; placeholder?: string; autoFocus?: boolean;
}) {
  return (
    <div className="v-field" style={wide ? { gridColumn: '1 / -1' } : undefined}>
      <label htmlFor={id}>{label}</label>
      <input id={id} className="v-input" type={type} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} {...(autoFocus ? { 'data-autofocus': true } : {})} />
      {help && <span className="v-help">{help}</span>}
    </div>
  );
}

export function EditCompanyDialog({ companyId, onClose }: { companyId: number; onClose: () => void }) {
  const { ctx, run } = useApp();
  const [f, setF] = useState<Fields | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void getCompany(ctx.db, companyId).then((c) => {
      if (!c) return;
      setF(Object.fromEntries(COMPANY_KEYS.map((k) => [k, (c as any)[k] == null ? '' : String((c as any)[k])])));
    });
  }, [ctx.db, companyId]);
  const set = (k: string) => (v: string) => { setF((x) => ({ ...x!, [k]: v })); setError(null); };
  const save = async () => {
    if (!f) return;
    const input: Record<string, string | null> = Object.fromEntries(COMPANY_KEYS.map((k) => [k, f[k].trim() || null]));
    input.name = f.name.trim();
    const errs = validateCompany(input as any);
    if (errs.length) { setError(errs[0]); return; }
    const ok = await run(async () => { await updateCompany(ctx.db, companyId, input as any); return true; }, 'Fiche enregistrée', { invalidate: INVALIDATE });
    if (ok) onClose();
  };
  return (
    <Dialog title="Modifier la fiche" size="lg" onClose={onClose}
      footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={!f} onClick={save}>Enregistrer</Button></>}>
      {!f ? <p className="v-sm v-muted">Chargement…</p> : (
        <div className="v-stack">
          {error && <p className="v-sm" role="alert" style={{ color: 'var(--err)' }}>{error}</p>}
          <div className="cli-form">
            <Input id="ed-name" label="Nom de l’entreprise" value={f.name} onChange={set('name')} wide autoFocus />
            <Input id="ed-sector" label="Activité" value={f.sector} onChange={set('sector')} placeholder="Ex. Agence web" />
            <Input id="ed-legal" label="Forme juridique" value={f.legal_form} onChange={set('legal_form')} placeholder="Ex. SARL" />
            <Input id="ed-web" label="Site Internet" value={f.website} onChange={set('website')} placeholder="www.exemple.fr" />
            <Input id="ed-gbp" label="Fiche Google (URL)" value={f.gbp_url} onChange={set('gbp_url')} />
            <Input id="ed-email" label="Email" type="email" value={f.email} onChange={set('email')} />
            <Input id="ed-phone" label="Téléphone" type="tel" value={f.phone} onChange={set('phone')} />
            <Input id="ed-addr" label="Adresse" value={f.address_line1} onChange={set('address_line1')} wide />
            <Input id="ed-addr2" label="Complément d’adresse" value={f.address_line2} onChange={set('address_line2')} wide />
            <Input id="ed-cp" label="Code postal" value={f.postal_code} onChange={set('postal_code')} />
            <Input id="ed-city" label="Ville" value={f.city} onChange={set('city')} />
            <Input id="ed-siret" label="SIRET" value={f.siret} onChange={set('siret')} help="14 chiffres ; le SIREN est déduit." />
            <Input id="ed-vat" label="N° TVA intracommunautaire" value={f.vat_number} onChange={set('vat_number')} />
            <Input id="ed-source" label="Source" value={f.source} onChange={set('source')} placeholder="Ex. LinkedIn, recommandation" />
            <Input id="ed-next" label="Prochaine action" value={f.next_action} onChange={set('next_action')} placeholder="Ex. Envoyer la présentation" />
            <Input id="ed-next-date" label="Date de la prochaine action" type="date" value={f.next_action_date.slice(0, 10)} onChange={set('next_action_date')} />
            <div className="v-field" style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="ed-notes">Notes internes</label>
              <textarea id="ed-notes" className="v-input" rows={4} value={f.notes} onChange={(e) => set('notes')(e.target.value)} />
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}

export function ContactDialog({ companyId, contact, onClose }: { companyId: number; contact: Contact | null; onClose: () => void }) {
  const { ctx, run } = useApp();
  const [f, setF] = useState<Fields>({
    first_name: contact?.first_name ?? '', last_name: contact?.last_name ?? '', job_title: contact?.job_title ?? '',
    email: contact?.email ?? '', phone: contact?.phone ?? '', mobile: contact?.mobile ?? '', notes: contact?.notes ?? '',
  });
  const [primary, setPrimary] = useState(!!contact?.is_primary);
  const [error, setError] = useState<string | null>(null);
  const set = (k: string) => (v: string) => { setF((x) => ({ ...x, [k]: v })); setError(null); };
  const save = async () => {
    const input: Record<string, any> = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim() || null]));
    input.is_primary = primary ? 1 : 0;
    const errs = validateContact(input);
    if (errs.length) { setError(errs[0]); return; }
    const ok = await run(async () => {
      if (contact) await updateContact(ctx.db, contact.id, input);
      else await createContact(ctx.db, { ...input, company_id: companyId });
      return true;
    }, contact ? 'Contact modifié' : 'Contact ajouté', { invalidate: INVALIDATE });
    if (ok) onClose();
  };
  const remove = async () => {
    if (!contact) return;
    const ok = await run(async () => { await archiveContact(ctx.db, contact.id); return true; }, 'Contact retiré de la fiche (conservé dans l’historique)', { invalidate: INVALIDATE });
    if (ok) onClose();
  };
  return (
    <Dialog title={contact ? 'Modifier le contact' : 'Ajouter un contact'} onClose={onClose}
      footer={<>
        {contact && <Button onClick={remove}>Retirer ce contact</Button>}
        <span style={{ flex: 1 }} />
        <Button onClick={onClose}>Annuler</Button><Button variant="primary" onClick={save}>Enregistrer</Button>
      </>}>
      <div className="v-stack">
        {error && <p className="v-sm" role="alert" style={{ color: 'var(--err)' }}>{error}</p>}
        <div className="cli-form">
          <Input id="ct-first" label="Prénom" value={f.first_name} onChange={set('first_name')} autoFocus />
          <Input id="ct-last" label="Nom" value={f.last_name} onChange={set('last_name')} />
          <Input id="ct-job" label="Fonction" value={f.job_title} onChange={set('job_title')} placeholder="Ex. Gérant" wide />
          <Input id="ct-email" label="Email" type="email" value={f.email} onChange={set('email')} wide />
          <Input id="ct-phone" label="Téléphone" type="tel" value={f.phone} onChange={set('phone')} />
          <Input id="ct-mobile" label="Mobile" type="tel" value={f.mobile} onChange={set('mobile')} />
          <div className="v-field" style={{ gridColumn: '1 / -1' }}>
            <label htmlFor="ct-notes">Notes</label>
            <textarea id="ct-notes" className="v-input" rows={3} value={f.notes} onChange={(e) => set('notes')(e.target.value)} />
          </div>
          <label className="v-sm" style={{ gridColumn: '1 / -1', display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={primary} onChange={(e) => setPrimary(e.target.checked)} /> Contact principal
          </label>
        </div>
      </div>
    </Dialog>
  );
}

/** Bloc « Contacts » de la fiche : liste, ajout et modification. */
export function ContactsSection({ companyId }: { companyId: number }) {
  const q = useQ('clients', ['fiche', companyId, 'contacts'], (c) => listContacts(c.db, { companyId }));
  const [editing, setEditing] = useState<Contact | 'new' | null>(null);
  const rows = q.data ?? [];
  return (
    <section>
      <div className="v-sec-h"><h2>Contacts</h2><span className="v-meta">{rows.length}</span><span style={{ flex: 1 }} />
        <Button size="sm" icon={<Plus size={14} aria-hidden="true" />} onClick={() => setEditing('new')}>Ajouter</Button></div>
      {rows.length ? rows.map((k) => (
        <div key={k.id} className="cli-contact cli-contact-row">
          <div><span className="v-strong">{[k.first_name, k.last_name].filter(Boolean).join(' ')}</span>{k.job_title && <span className="v-faint"> · {k.job_title}</span>}{k.is_primary ? <span className="v-faint"> · principal</span> : null}
            <div className="v-sm v-muted">{[k.email, k.phone, k.mobile].filter(Boolean).join(' · ') || '—'}</div></div>
          <Button size="sm" variant="ghost" icon={<Pencil size={14} aria-hidden="true" />} aria-label={`Modifier ${[k.first_name, k.last_name].filter(Boolean).join(' ')}`} onClick={() => setEditing(k)} />
        </div>
      )) : <p className="v-muted v-sm">Aucun contact.</p>}
      {editing && <ContactDialog companyId={companyId} contact={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

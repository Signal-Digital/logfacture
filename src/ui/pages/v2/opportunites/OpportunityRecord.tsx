/**
 * Fiche opportunité (S-43), adresse stable `/opportunites/:id` : barre
 * d'étapes, faits (montant ou « inconnu », probabilité de l'étape et pondéré,
 * signature prévue, prochaine action), historique issu de `v_interactions`,
 * devis liés ; « Marquer gagnée » → projet, « Marquer perdue » → motif.
 */
import { StudioEntryButton } from '../studio/StudioEntryButton';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CalendarPlus, CircleX, FileSignature, FolderKanban, MoreHorizontal, Trophy } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, Dialog, EmptyState, IconButton, Menu, MenuItem, PageHeader, Pill, QueryView, Tabs } from '../../../ds/components';
import { formatDate, formatDateTime, formatEuro } from '@/lib/format';
import { listStages } from '@/domain/pipeline';
import { createActivity, ACTIVITY_TYPES, type ActivityType } from '@/domain/activities';
import { RELATIONSHIP_LABELS, relationshipOf } from '@/domain/v2/model';
import { STAGE_GROUPS, groupLabel, groupTarget, stageGroup, dealQuotes, dealTimeline, getDeal, idleDays, isStale, moveDeal, restoreDeal, weightedOf, type Deal, type DealEvent } from '@/domain/v2/opportunities';
import { DealAmount, DealFormDialog, LostDialog, OPP_DOMAINS, Unknown, WonDialog } from './shared';
import { nextActionLabel } from './Pipeline';

const QUOTE_STATUS: Record<string, [string, 'ok' | 'warn' | 'err' | 'info' | undefined]> = {
  brouillon: ['Brouillon', undefined], envoye: ['Envoyé', 'info'], attente_signature: ['En attente de signature', 'info'],
  accepte: ['Accepté', 'ok'], refuse: ['Refusé', 'err'], expire: ['Expiré', 'warn'], annule: ['Annulé', undefined],
};

const SOURCE_LABEL: Record<string, string> = {
  activite: 'Activité', email_envoye: 'Email envoyé', email_recu: 'Email reçu', journal: 'Journal', signature: 'Signature', document: 'Document',
};

/**
 * Emplacement réservé à l'entrée Sales Studio (lot 4) : il recevra
 * `<StudioEntryButton opportunityId={id} />` (src/ui/pages/v2/studio/StudioEntryButton.tsx),
 * « Préparer le rendez-vous ». Tant que ce composant n'existe pas, rien n'est affiché.
 */
function SalesStudioSlot({ opportunityId }: { opportunityId: number }) {
  return <StudioEntryButton opportunityId={opportunityId} variant="secondary" />;
}

export function Timeline({ items, label }: { items: DealEvent[]; label: string }) {
  if (!items.length) return <p className="v-muted v-sm">Aucun élément pour l’instant.</p>;
  return (
    <ol className="v-tl opp-tl" aria-label={label}>
      {items.map((e) => (
        <li key={`${e.source}-${e.source_id}`} className="v-t">
          <span className="v-faint v-cap">{SOURCE_LABEL[e.source] ?? e.source}</span>
          <span>{e.title || e.kind}{e.detail && e.source !== 'email_envoye' ? <span className="v-faint"> · {e.detail.slice(0, 140)}</span> : null}</span>
          <span className="v-cap v-faint">{formatDateTime(e.at)}</span>
        </li>
      ))}
    </ol>
  );
}

export function OpportunityRecord() {
  const id = Number(useParams().id);
  const { ctx, run, confirm } = useApp();
  const [tab, setTab] = useState<'vue' | 'devis' | 'historique'>('vue');
  const [dialog, setDialog] = useState<null | 'edit' | 'won' | 'lost' | 'action'>(null);
  const q = useQ('opportunites', ['fiche', id], async (c) => {
    const deal = await getDeal(c.db, id);
    if (!deal) return null;
    const company = await c.db.get<any>('SELECT kind, relationship_status, email, phone FROM companies WHERE id = ?', [deal.company_id]);
    const contact = deal.contact_id ? await c.db.get<any>("SELECT TRIM(COALESCE(first_name,'') || ' ' || last_name) AS name, job_title, email, phone FROM contacts WHERE id = ?", [deal.contact_id]) : null;
    const project = deal.project_id ? await c.db.get<{ id: number; name: string }>('SELECT id, name FROM projects WHERE id = ?', [deal.project_id]) : null;
    return {
      deal, company, contact, project,
      stages: await listStages(c.db),
      quotes: await dealQuotes(c.db, id),
      timeline: await dealTimeline(c.db, id),
    };
  });

  return (
    <QueryView q={q} empty={(d) => (d ? null : <EmptyState title="Opportunité introuvable" action={<Link className="v-btn v-btn-secondary" to="/opportunites">Retour au pipeline</Link>}>Elle a peut-être été archivée.</EmptyState>)}>
      {(data) => {
        const { deal: d, stages, quotes, timeline, contact, company, project } = data!;
        const open = d.status === 'open';
        // Les 5 étapes ouvertes validées (« À qualifier » seulement si l'affaire y est encore) ; l'étape enregistrée reste inchangée.
        const curGroup = stageGroup({ name: d.stage_name, kind: d.stage_kind, status_key: d.stage_status_key });
        const shown = STAGE_GROUPS.filter((g) => g.key !== 'gagnee' && g.key !== 'perdue' && (g.key !== 'a_qualifier' || curGroup === 'a_qualifier'))
          .map((g) => ({ key: g.key, name: g.label, target: groupTarget(stages, g.key) }))
          .filter((g) => g.target || g.key === curGroup);
        const curIdx = shown.findIndex((g) => g.key === curGroup);
        const w = weightedOf(d);
        const nx = nextActionLabel(d);
        const move = async (stageId: number, name: string) => {
          if (await confirm({ title: 'Changer d’étape ?', message: `Déplacer « ${d.title} » de « ${groupLabel(curGroup)} » vers « ${name} » ?`, confirmLabel: 'Déplacer' }))
            await run(() => moveDeal(ctx.db, d.id, stageId), `Étape : ${name}`, { invalidate: OPP_DOMAINS });
        };
        return (
          <>
            <PageHeader
              title={d.title}
              sub={<span className="v-row v-wrap">
                <Link className="v-acc" to={`/clients/${d.company_id}`}>{d.company_name}</Link>
                <span className="v-faint">·</span><span>{RELATIONSHIP_LABELS[relationshipOf(company ?? { kind: d.company_kind })]}</span>
                {d.contact_name && <><span className="v-faint">·</span><span>{d.contact_name}</span></>}
                {d.source_campaign_name && <><span className="v-faint">·</span><span>source : {d.source_campaign_name}</span></>}
                {d.is_auto === 1 && <><span className="v-faint">·</span><span title="Créée automatiquement par la version 0.13">créée automatiquement (0.13)</span></>}
                {d.status === 'won' && <Pill tone="ok">Gagnée</Pill>}
                {d.status === 'lost' && <Pill tone="err">Perdue{d.lost_reason ? ` · ${d.lost_reason}` : ''}</Pill>}
                {d.hidden && <Pill>Masquée du pipeline</Pill>}
              </span>}
              actions={<>
                {/* Emplacement Sales Studio (lot 4) : « Préparer le rendez-vous ». */}
                <SalesStudioSlot opportunityId={d.id} />
                <Menu label="Plus d’actions" width={260} trigger={(p) => <IconButton label="Plus d’actions" {...p}><MoreHorizontal size={16} aria-hidden="true" /></IconButton>}>
                  {(close) => (<>
                    <MenuItem onSelect={() => { close(); setDialog('edit'); }}>Modifier l’opportunité</MenuItem>
                    <MenuItem onSelect={() => { close(); setDialog('action'); }}>Planifier une action</MenuItem>
                    {d.hidden && <MenuItem onSelect={() => { close(); void run(() => restoreDeal(ctx.db, d.id), 'Opportunité rétablie', { invalidate: OPP_DOMAINS }); }}>Rétablir dans le pipeline</MenuItem>}
                  </>)}
                </Menu>
                {open && <Button icon={<CircleX size={16} aria-hidden="true" />} onClick={() => setDialog('lost')}>Marquer perdue</Button>}
                {open && <Button variant="primary" icon={<Trophy size={16} aria-hidden="true" />} onClick={() => setDialog('won')}>Marquer gagnée</Button>}
                {!open && project && <Link className="v-btn v-btn-primary" to={`/projets/${project.id}`}><FolderKanban size={16} aria-hidden="true" />Ouvrir le projet</Link>}
              </>}
            />
            <ol className="v-stages opp-stages" aria-label="Étapes de l’affaire">
              {shown.map((s, i) => {
                const cls = d.status === 'won' || (curIdx >= 0 && i < curIdx) ? 'done' : open && i === curIdx ? 'cur' : '';
                return (
                  <li key={s.key} className={`v-stg ${cls}`} aria-current={open && i === curIdx ? 'step' : undefined}>
                    {open && i !== curIdx && s.target ? <button type="button" onClick={() => move(s.target!.id, s.name)} aria-label={`Déplacer vers « ${s.name} »`}>{s.name}</button> : s.name}
                  </li>
                );
              })}
              <li className={`v-stg ${d.status === 'won' ? 'cur' : ''}`} aria-current={d.status === 'won' ? 'step' : undefined}>{d.status === 'lost' ? 'Perdue' : 'Gagnée'}</li>
            </ol>
            <div className="v-facts opp-facts">
              <div className="v-fact"><div className="v-l">Montant estimé</div><div className="v-v"><DealAmount d={d} long /></div><div className="v-h">{d.known ? 'HT' : 'exclu des totaux et du pondéré'}</div></div>
              <div className="v-fact"><div className="v-l">Probabilité (étape)</div><div className="v-v v-num">{d.stage_probability} %</div><div className="v-h">{w == null ? <Unknown>pondéré inconnu</Unknown> : `pondéré ${formatEuro(w)}`}</div></div>
              <div className="v-fact"><div className="v-l">Signature prévue</div><div className="v-v">{d.expected_close_date ? formatDate(d.expected_close_date) : <span className="v-faint">non définie</span>}</div><div className="v-h">modifiable</div></div>
              <div className="v-fact"><div className="v-l">Prochaine action</div><div className="v-v">{nx ? nx.text : <span className="v-faint">aucune</span>}</div>
                <div className="v-h">{nx ? `${nx.late ? 'en retard · ' : ''}${nx.when}` : open ? <button type="button" className="v-btn v-btn-ghost v-btn-sm" onClick={() => setDialog('action')}><CalendarPlus size={14} aria-hidden="true" />Planifier</button> : null}</div></div>
            </div>
            {isStale(d) && <div className="v-banner warn" role="status"><span>Sans activité depuis {idleDays(d)} jours.</span></div>}
            <Tabs label="Sections de l’opportunité" value={tab} onChange={setTab}
              tabs={[{ key: 'vue', label: 'Vue d’ensemble' }, { key: 'devis', label: 'Devis et documents', count: quotes.length }, { key: 'historique', label: 'Historique', count: timeline.length }]} />
            <div role="tabpanel" className="opp-tabpanel" aria-label={tab === 'vue' ? 'Vue d’ensemble' : tab === 'devis' ? 'Devis et documents' : 'Historique'}>
              {tab === 'vue' && (
                <div className="v-grid-2b">
                  <section>
                    <div className="v-sec-h"><h2>Besoin</h2><Button size="sm" variant="ghost" className="v-act" onClick={() => setDialog('edit')}>Modifier</Button></div>
                    <p className="v-muted opp-need">{d.need || 'Non renseigné.'}</p>
                    <div className="v-sec-h"><h2>Activité récente</h2><Button size="sm" variant="ghost" className="v-act" onClick={() => setTab('historique')}>Tout l’historique</Button></div>
                    <Timeline items={timeline.slice(0, 6)} label="Activité récente" />
                  </section>
                  <aside>
                    <div className="v-panel opp-panel"><div className="v-panel-h"><h2 className="v-strong v-sm opp-m0">Contact</h2></div>
                      <div className="v-panel-b v-sm">{contact ? (<><div className="v-strong">{contact.name}</div>{contact.job_title && <div className="v-muted">{contact.job_title}</div>}<div className="v-muted">{[contact.email, contact.phone].filter(Boolean).join(' · ')}</div></>)
                        : <div className="v-muted">Aucun contact rattaché.{company?.email || company?.phone ? ` Entreprise : ${[company.email, company.phone].filter(Boolean).join(' · ')}` : ''}{' '}<button type="button" className="v-btn v-btn-ghost v-btn-sm" onClick={() => setDialog('edit')}>Rattacher un contact</button></div>}</div>
                    </div>
                    {project && (
                      <div className="v-panel opp-panel"><div className="v-panel-h"><h2 className="v-strong v-sm opp-m0">Projet</h2></div>
                        <div className="v-panel-b v-sm"><Link to={`/projets/${project.id}`}>{project.name}</Link></div></div>
                    )}
                  </aside>
                </div>
              )}
              {tab === 'devis' && (
                <>
                  <div className="v-sec-h"><h2>Devis liés</h2><Link className="v-btn v-btn-secondary v-btn-sm v-act" to={`/facturation/devis/nouveau?entreprise=${d.company_id}&opportunite=${d.id}`}><FileSignature size={14} aria-hidden="true" />Créer un devis</Link></div>
                  {quotes.length ? (
                    <table className="v-tbl" aria-label="Devis liés à l’opportunité">
                      <thead><tr><th scope="col">Numéro</th><th scope="col">Objet</th><th scope="col">Statut</th><th scope="col" className="num">Total HT</th><th scope="col">Date</th></tr></thead>
                      <tbody>{quotes.map((x) => (
                        <tr key={x.id}>
                          <td className="main-c"><Link to={`/facturation/devis/${x.id}`}>{x.number ?? 'Brouillon'}</Link></td>
                          <td>{x.title || '—'}</td>
                          <td><Pill tone={QUOTE_STATUS[x.status]?.[1]}>{QUOTE_STATUS[x.status]?.[0] ?? x.status}</Pill></td>
                          <td className="v-num">{formatEuro(x.total_ht_cents)}</td>
                          <td>{formatDate(x.accepted_at ?? x.issue_date)}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  ) : <p className="v-muted v-sm">Aucun devis lié à cette opportunité.</p>}
                </>
              )}
              {tab === 'historique' && <Timeline items={timeline} label="Historique de l’opportunité" />}
            </div>
            {dialog === 'edit' && <DealFormDialog deal={d} onClose={() => setDialog(null)} />}
            {dialog === 'won' && <WonDialog deal={d} onClose={() => setDialog(null)} />}
            {dialog === 'lost' && <LostDialog deal={d} onClose={() => setDialog(null)} />}
            {dialog === 'action' && <ActionDialog deal={d} onClose={() => setDialog(null)} />}
          </>
        );
      }}
    </QueryView>
  );
}

function ActionDialog({ deal, onClose }: { deal: Deal; onClose: () => void }) {
  const { ctx, run } = useApp();
  const [type, setType] = useState<ActivityType>('relance');
  const [title, setTitle] = useState(`Relancer — ${deal.title}`);
  const [due, setDue] = useState('');
  const [time, setTime] = useState('09:00');
  const [duration, setDuration] = useState('60');
  const [mode, setMode] = useState('');
  const [location, setLocation] = useState('');
  const isMeeting = type === 'rdv' || type === 'reunion';
  const valid = title.trim() !== '' && (!isMeeting || (due !== '' && /^\d{2}:\d{2}$/.test(time)));
  const changeType = (t: ActivityType) => {
    setType(t);
    if (title.startsWith('Relancer — ') || title.startsWith('Rendez-vous — ')) setTitle(t === 'rdv' ? `Rendez-vous — ${deal.title}` : `Relancer — ${deal.title}`);
  };
  const save = async () => {
    const ok = await run(async () => {
      await createActivity(ctx.db, {
        type, title, company_id: deal.company_id, opportunity_id: deal.id, contact_id: deal.contact_id,
        due_at: due ? `${due}T${/^\d{2}:\d{2}$/.test(time) ? time : '09:00'}:00` : null,
        ...(isMeeting ? { duration_min: Number(duration) || null, meeting_mode: (mode || null) as any, location: location.trim() || null } : {}),
      });
      return true;
    }, isMeeting ? 'Rendez-vous planifié' : 'Action planifiée', { invalidate: [...OPP_DOMAINS, 'messagerie'] });
    if (ok) onClose();
  };
  return (
    <Dialog title="Planifier une action" onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={!valid} onClick={save}>Planifier</Button></>}>
      <div className="v-stack">
        <div className="v-field"><label htmlFor="act-type">Type</label>
          <select id="act-type" className="v-select" value={type} onChange={(e) => changeType(e.target.value as ActivityType)}>
            {ACTIVITY_TYPES.filter((t) => t.key !== 'note').map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
        </div>
        <div className="v-field"><label htmlFor="act-title">Intitulé</label><input id="act-title" className="v-input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div className="v-grid-2b">
          <div className="v-field"><label htmlFor="act-due">{isMeeting ? 'Date' : 'Échéance'}</label><input id="act-due" type="date" className="v-input" value={due} onChange={(e) => setDue(e.target.value)} /></div>
          <div className="v-field"><label htmlFor="act-time">Heure</label><input id="act-time" type="time" step={300} className="v-input" value={time} onChange={(e) => setTime(e.target.value)} /></div>
        </div>
        {isMeeting && (
          <>
            <div className="v-grid-2b">
              <div className="v-field"><label htmlFor="act-mode">Mode</label>
                <select id="act-mode" className="v-select" value={mode} onChange={(e) => setMode(e.target.value)}>
                  <option value="">Non précisé</option><option value="visio">Visio</option><option value="physique">En présentiel</option><option value="telephone">Téléphone</option>
                </select>
              </div>
              <div className="v-field"><label htmlFor="act-dur">Durée</label>
                <select id="act-dur" className="v-select" value={duration} onChange={(e) => setDuration(e.target.value)}>
                  {[15, 30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} h${m % 60 ? ' 30' : ''}`}</option>)}
                </select>
              </div>
            </div>
            <div className="v-field"><label htmlFor="act-loc">{mode === 'visio' ? 'Lien de visio' : mode === 'telephone' ? 'Numéro' : 'Adresse ou informations pratiques'}</label>
              <input id="act-loc" className="v-input" value={location} onChange={(e) => setLocation(e.target.value)} /></div>
            {!due && <span className="v-help">La date est obligatoire pour un rendez-vous.</span>}
          </>
        )}
      </div>
    </Dialog>
  );
}

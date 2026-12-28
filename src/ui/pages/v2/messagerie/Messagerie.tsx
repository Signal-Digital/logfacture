/**
 * Messagerie (V2, maquette validée « messagerie ») : files de travail,
 * conversations et compositeur, en 3 colonnes.
 *
 * Aucun envoi autonome : chaque envoi suit votre clic et passe par le moteur
 * existant et ses garde-fous (opposition, validateur, plafonds, suspension).
 * Sans envoi direct configuré, le message s'ouvre dans votre messagerie, puis
 * vous confirmez l'envoi ici.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Ban, CalendarClock, CalendarPlus, Check, ChevronDown, CircleCheck, CircleStop, Ellipsis, ExternalLink, History, Inbox, Info, ListChecks, MessageSquareReply,
  Phone, PhoneCall, Repeat, RotateCcw, Search, Send, Sparkles, StickyNote, Video, WandSparkles, X, type LucideIcon,
} from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, EmptyState, IconButton, Menu, MenuItem, Pill, QueryView, Dialog } from '../../../ds/components';
import {
  QUEUES, categoryTone, createRdvFromThread, isQueue, markOpposition, markThreadDone, messagerieOverview, planFollowUp, prepareReply, queueFor, queueThreads,
  sendPrepared, snoozePresets, snoozeThread, threadDetail, undoThreadDone, unsnoozeThread, type OpportunityChoice, type Overview, type QueueId, type ThreadDetail,
  type ThreadRow, type TimelineItem,
} from '@/domain/v2/messagerie';
import { CALLS_PER_DAY_DEFAULT, MODE_LABELS, setCallsPerDay } from '@/domain/v2/priorities';
import { REPLY_CATEGORIES, setReplyCategory, type ReplyCategory } from '@/domain/prospecting/replies';
import { discardDraft, markDraftSent, promoteCandidate, updateDraft, type Draft } from '@/domain/prospecting/candidates';
import { assertCanSend } from '@/domain/prospecting/sendGuard';
import { smtpStatus } from '@/domain/prospecting/smtp';
import { approveFirstEmail, manualReviewCampaign } from '@/domain/prospecting/conversion';
import { CALL_OUTCOMES, logCall, type CallOutcome } from '@/domain/prospecting/calls';
import { setActivityStatus } from '@/domain/activities';
import { mailtoLink } from '@/domain/emails';
import { formatEuro } from '@/lib/format';
import { TEMPLATE_VARS, emailSignature, fillTemplate, listMessageTemplates, removeMessageTemplate, restoreDefaultTemplates, saveMessageTemplate, type MessageTemplate } from '@/domain/v2/messageTemplates';
import { MOD_LABEL } from '../../../shell/modules';
import './messagerie.css';

const QUEUE_ICONS: Record<QueueId, LucideIcon> = {
  prioritaires: Sparkles, reponses: MessageSquareReply, a_approuver: ListChecks, relances: Repeat, appels: Phone, reportees: CalendarClock, traitees: CircleCheck, historique: History,
};
const INV = { invalidate: ['messagerie', 'accueil', 'prospection'] as ('messagerie' | 'accueil' | 'prospection')[] };
const GENERATOR: Record<string, string> = { ia: 'Proposée par l’IA · à relire', modele: 'Modèle · sans IA', modele_secours: 'Modèle de secours · réponse de l’IA refusée par le validateur' };

const pad = (n: number) => String(n).padStart(2, '0');
function localDay(d: Date) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
/** « 10:12 » aujourd'hui, « hier », sinon « 26/12 ». */
function when(at: string | null): string {
  if (!at) return '—';
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at.slice(0, 10);
  const now = new Date();
  if (localDay(d) === localDay(now)) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const y = new Date(now); y.setDate(y.getDate() - 1);
  if (localDay(d) === localDay(y)) return 'hier';
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}${d.getFullYear() !== now.getFullYear() ? `/${d.getFullYear()}` : ''}`;
}
function whenLong(at: string | null): string {
  if (!at) return 'date inconnue';
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at;
  return d.toLocaleString('fr-FR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}
const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

export function MessageriePage({ defaultQueue = 'prioritaires' }: { defaultQueue?: QueueId }) {
  const [params, setParams] = useSearchParams();
  const legacyVue = params.get('vue') === 'reponses' ? 'reponses' : null;
  const queueParam = params.get('file');
  const fil = params.get('fil');
  const [search, setSearch] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const q = useQ('messagerie', ['apercu'], (ctx) => messagerieOverview(ctx.db));
  const queue: QueueId = isQueue(queueParam) ? queueParam : legacyVue ?? (fil && q.data ? queueFor(q.data, fil) : defaultQueue);

  const go = (next: { file?: QueueId; fil?: string | null }) => {
    const p = new URLSearchParams(params);
    p.delete('vue');
    if (next.file) p.set('file', next.file);
    if (next.fil === null) p.delete('fil'); else if (next.fil) p.set('fil', next.fil);
    setParams(p, { replace: true });
  };

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !isTyping(e.target) && !document.querySelector('[role="dialog"]')) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  return (
    <div className="msg-page">
      <h1 className="v-sr">Messagerie</h1>
      <QueryView q={q}>
        {(o) => {
          const rows = queueThreads(o, queue, search);
          const meta = QUEUES.find((x) => x.id === queue)!;
          return (
            <div className="v-mail msg-mail">
              <nav className="v-mail-q" aria-label="Files de travail">
                <div className="v-nav-g msg-nav-g">Messagerie</div>
                {QUEUES.map((x) => {
                  const Icon = QUEUE_ICONS[x.id];
                  const n = o.counts[x.id];
                  const showCount = x.id !== 'historique' && x.id !== 'traitees' && n > 0;
                  return (
                    <Link key={x.id} className="v-nav-i" to={`?file=${x.id}`} replace aria-current={queue === x.id ? 'page' : undefined}
                      title={`${x.label} : ${x.help}`} data-queue={x.id}>
                      <Icon size={16} aria-hidden="true" /><span>{x.label}</span>
                      {showCount && <span className={`v-cnt ${x.id === 'prioritaires' ? 'hot' : ''}`}><span className="v-sr"> : </span>{n}</span>}
                    </Link>
                  );
                })}
                <div className="v-nav-g msg-nav-g msg-nav-tools">Outils</div>
                <TemplatesNavItem />
                <Link className="v-nav-i" to="/messagerie/ancienne" title="Interface précédente de la messagerie (ancienne interface)"><History size={16} aria-hidden="true" /><span>Interface précédente</span></Link>
              </nav>

              <section className="v-mail-l" aria-label="Conversations">
                <div className="v-mail-lh">
                  <div className="v-msearch">
                    <Search size={14} aria-hidden="true" />
                    <input ref={searchRef} type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher dans les conversations" aria-label="Rechercher dans les conversations" aria-keyshortcuts="/" />
                    <kbd aria-hidden="true">/</kbd>
                  </div>
                </div>
                <div className="v-mail-sub"><b>{meta.label}</b><span className="v-faint">{rows.length}{queue === 'prioritaires' ? ' · urgence puis valeur' : ''}</span></div>
                <p className="msg-help v-cap v-faint">{meta.help}</p>
                {queue === 'appels' && <CallsCapForm cap={o.callsCap} />}
                {queue === 'relances' && <p className="msg-help v-cap"><Link to="/messagerie/ancienne/activites">Toutes les tâches et activités (interface précédente)</Link></p>}
                {rows.length === 0 ? (
                  <div className="msg-empty">
                    <EmptyState title={search ? 'Aucune conversation ne correspond' : 'Rien dans cette file'}>
                      {search ? 'Modifiez la recherche ou changez de file.' : emptyText(queue)}
                    </EmptyState>
                  </div>
                ) : (
                  <ul className="msg-threads" aria-label={`Conversations : ${meta.label}`}>
                    {rows.map((t) => <li key={t.key}><ThreadButton t={t} selected={t.key === fil} queue={queue} onOpen={() => go({ fil: t.key })} /></li>)}
                  </ul>
                )}
              </section>

              <section className="v-mail-c" aria-label="Conversation">
                {fil ? <Conversation key={fil} threadKey={fil} overview={o} onClose={() => go({ fil: null })} />
                  : (
                    <div className="msg-empty">
                      <EmptyState title="Aucune conversation ouverte" icon={<Inbox className="v-i" aria-hidden="true" />}>
                        Choisissez une conversation dans la liste. Raccourcis : « / » pour rechercher, « E » pour marquer traitée.
                      </EmptyState>
                    </div>
                  )}
              </section>
            </div>
          );
        }}
      </QueryView>
    </div>
  );
}

function emptyText(q: QueueId): string {
  switch (q) {
    case 'prioritaires': return 'Aucune réponse, rendez-vous ni relance à traiter selon la règle de priorité.';
    case 'reponses': return 'Aucune réponse de prospect pour l’instant. Les réponses lues dans votre boîte mail apparaissent ici.';
    case 'a_approuver': return 'Aucun premier message ni message de rendez-vous en attente de votre validation.';
    case 'relances': return 'Aucune relance due aujourd’hui.';
    case 'appels': return 'Aucun appel à passer aujourd’hui.';
    case 'reportees': return 'Aucune conversation reportée.';
    case 'traitees': return 'Aucune conversation marquée traitée.';
    default: return 'Aucun message envoyé ou reçu pour l’instant.';
  }
}

function ThreadButton({ t, selected, queue, onOpen }: { t: ThreadRow; selected: boolean; queue: QueueId; onOpen: () => void }) {
  const done = queue === 'traitees';
  return (
    <button type="button" className={`v-th ${selected ? 'sel' : ''} ${done ? 'done read' : ''}`} aria-current={selected ? 'true' : undefined} onClick={onOpen} data-thread={t.key}>
      <span className="v-th-top">
        {done && <CircleCheck size={14} className="msg-pos" aria-hidden="true" />}
        <span className="v-th-n">{t.name}</span>
        <span className="v-th-time">{queue === 'reportees' && t.snoozedUntil ? `jusqu’au ${when(t.snoozedUntil)}` : when(t.lastAt)}</span>
      </span>
      <span className="v-th-s">{t.preview || 'Aucun message'}</span>
      <span className="v-row msg-th-meta">
        {t.tag && <Pill tone={t.tag.tone || undefined}>{t.tag.label}</Pill>}
        {t.context && <span className="v-cap v-faint v-ell">{t.context}</span>}
      </span>
    </button>
  );
}

function CallsCapForm({ cap }: { cap: number }) {
  const { ctx, run } = useApp();
  const [v, setV] = useState(String(cap));
  useEffect(() => setV(String(cap)), [cap]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    await run(() => setCallsPerDay(ctx.db, Number(v)), 'Nombre d’appels proposés enregistré', INV);
  };
  return (
    <form className="msg-cap v-row" onSubmit={submit}>
      <label className="v-cap" htmlFor="msg-cap">Appels proposés par jour</label>
      <input id="msg-cap" className="v-input" type="number" min={1} max={80} value={v} onChange={(e) => setV(e.target.value)} />
      <Button size="sm" type="submit" disabled={Number(v) === cap}>Enregistrer</Button>
      {cap !== CALLS_PER_DAY_DEFAULT && <span className="v-cap v-faint">par défaut {CALLS_PER_DAY_DEFAULT}</span>}
    </form>
  );
}

// ---------------------------------------------------------------- Conversation

function Conversation({ threadKey, overview, onClose }: { threadKey: string; overview: Overview; onClose: () => void }) {
  const q = useQ('messagerie', ['fil', threadKey], (ctx) => threadDetail(ctx.db, threadKey));
  const row = overview.threads.find((t) => t.key === threadKey);
  return (
    <QueryView q={q}>
      {(d) => (d ? <ConversationView d={d} row={row} onClose={onClose} /> : (
        <div className="msg-empty"><EmptyState title="Conversation introuvable" action={<Button onClick={onClose}>Fermer</Button>}>Elle a peut-être été supprimée.</EmptyState></div>
      ))}
    </QueryView>
  );
}

function ConversationView({ d, row, onClose }: { d: ThreadDetail; row?: ThreadRow; onClose: () => void }) {
  const { ctx, run, toast, confirm } = useApp();
  const nav = useNavigate();
  const [followUp, setFollowUp] = useState(false);
  const done = !!d.doneAt;
  const snoozed = !!d.snoozedUntil && new Date(d.snoozedUntil) > new Date();

  const markDone = async () => {
    if (done) return;
    const ok = await run(() => markThreadDone(ctx.db, d.key), undefined, INV);
    if (ok !== undefined) toast('Conversation marquée traitée. Elle reste dans « Traitées » : « Rouvrir » annule.', 'success');
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.key === 'e' || e.key === 'E') && !e.metaKey && !e.ctrlKey && !e.altKey && !isTyping(e.target) && !document.querySelector('[role="dialog"], [role="menu"]')) {
        e.preventDefault();
        void markDone();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  const opposition = async () => {
    const ok = await confirm({
      title: 'Signaler une opposition ?',
      message: `${d.name} ne sera plus contacté : relances, appels et messages prévus annulés, inscription au registre d’opposition. Cette action ne peut pas être annulée ici.`,
      confirmLabel: 'Enregistrer l’opposition', danger: true,
    });
    if (!ok) return;
    const r = await run(() => markOpposition(ctx, d.key), undefined, INV);
    if (r) toast(`Opposition enregistrée · ${r.cancelled} élément${r.cancelled > 1 ? 's' : ''} prévu${r.cancelled > 1 ? 's' : ''} annulé${r.cancelled > 1 ? 's' : ''}`, 'success');
  };

  const lastIn = [...d.timeline].reverse().find((t) => t.dir === 'in');
  return (
    <>
      <header className="v-conv-h">
        <div className="v-row">
          <div className="msg-conv-t">
            <h2>{d.name}</h2>
            <div className="v-sm v-muted v-ell">{[d.contact, d.email, d.phone].filter(Boolean).join(' · ') || 'Coordonnées inconnues'}</div>
          </div>
          <span className="v-sp" />
          {snoozed
            ? <Button size="sm" icon={<RotateCcw size={14} aria-hidden="true" />} onClick={() => run(() => unsnoozeThread(ctx.db, d.key), 'Report annulé', INV)}>Annuler le report</Button>
            : !done && <SnoozeMenu threadKey={d.key} />}
          {done
            ? <Button size="sm" icon={<RotateCcw size={14} aria-hidden="true" />} onClick={() => run(() => undoThreadDone(ctx.db, d.key), 'Conversation rouverte', INV)}>Rouvrir</Button>
            : <Button size="sm" icon={<CircleCheck size={14} aria-hidden="true" />} onClick={markDone} aria-keyshortcuts="E" title="Marquer traitée (E)">Marquer traitée<kbd className="msg-kbd" aria-hidden="true">E</kbd></Button>}
          <Menu label="Plus d’actions" width={260} trigger={(p) => <IconButton label="Plus d’actions" {...p}><Ellipsis size={16} aria-hidden="true" /></IconButton>}>
            {(close) => (
              <>
                {d.candidateId && <MenuItem onSelect={() => { close(); nav(`/prospection/pistes/${d.candidateId}`); }}><ExternalLink size={14} aria-hidden="true" />Voir la piste</MenuItem>}
                {d.companyId && <MenuItem onSelect={() => { close(); nav(`/clients/${d.companyId}`); }}><ExternalLink size={14} aria-hidden="true" />Voir la fiche entreprise</MenuItem>}
                {d.companyId && !d.optedOut && <MenuItem onSelect={() => { close(); setFollowUp(true); }}><CalendarPlus size={14} aria-hidden="true" />Planifier une relance</MenuItem>}
                {!d.optedOut && <MenuItem onSelect={() => { close(); void opposition(); }}><Ban size={14} aria-hidden="true" />Signaler une opposition</MenuItem>}
                <MenuItem onSelect={() => { close(); onClose(); }}><X size={14} aria-hidden="true" />Fermer la conversation</MenuItem>
              </>
            )}
          </Menu>
        </div>
        <div className="v-ctx-chips">
          {d.score != null && <span className="v-pill">Piste · score {d.score}</span>}
          {d.campaign && <span className="v-pill">{d.campaign}</span>}
          {d.opportunities.length === 0
            ? <span className="v-pill">Opportunité : aucune</span>
            : d.opportunities.map((o) => <Link key={o.id} className="v-pill link" to="/opportunites">{o.title} · {o.stage}{o.amount != null ? ` · ${formatEuro(o.amount)}` : ''}</Link>)}
          {d.optedOut && <Pill tone="err">Opposition : ne plus contacter</Pill>}
          {snoozed && <Pill tone="info">Reportée jusqu’au {whenLong(d.snoozedUntil)}</Pill>}
          {done && <Pill tone="ok">Traitée</Pill>}
          {!d.inCrm && d.candidateId && <span className="v-pill">Pas encore dans le CRM</span>}
          {row?.tag && !d.reply && <Pill tone={row.tag.tone || undefined}>{row.tag.label}</Pill>}
        </div>
      </header>

      <div className="v-conv-b" aria-label="Historique de la conversation" role="region" tabIndex={0}>
        {d.timeline.length === 0 && <p className="v-muted v-sm">Aucun échange pour l’instant.</p>}
        {d.timeline.map((t) => <TimelineEntry key={t.id} t={t} highlight={t === lastIn} inbox={d.reply} />)}
        {d.stopped && <div className="v-sys"><CircleStop size={14} aria-hidden="true" />Relances arrêtées pour ce contact : réponse reçue</div>}
      </div>

      <Composer d={d} />
      {followUp && d.companyId && <FollowUpDialog companyId={d.companyId} name={d.name} onClose={() => setFollowUp(false)} />}
    </>
  );
}

function TimelineEntry({ t, highlight, inbox }: { t: TimelineItem; highlight: boolean; inbox: ThreadDetail['reply'] }) {
  if (t.dir === 'sys') return <div className="v-sys"><Info size={14} aria-hidden="true" />{t.title}<span className="v-faint"> · {when(t.at)}</span></div>;
  if (t.dir === 'in') {
    const cat = t.category ? REPLY_CATEGORIES[t.category] : null;
    const isCurrent = inbox?.id === t.inboxId;
    return (
      <article className={`v-msg ${highlight ? 'in' : 'collapsed'}`} aria-label={`Message reçu de ${t.title}`}>
        <div className="v-msg-h">
          <b>{t.title}</b><span className="v-faint">{whenLong(t.at)}</span><span className="v-sp" />
          {isCurrent && t.inboxId ? <CategoryFix inboxId={t.inboxId} value={t.category ?? null} /> : cat && <Pill tone={categoryTone(t.category) || undefined}>{cat.label}</Pill>}
        </div>
        {t.reason && highlight && <div className="v-cap v-faint msg-reason">Classement : {t.reason}</div>}
        <div className="v-msg-b">{t.body ?? '(message vide)'}</div>
      </article>
    );
  }
  const Icon = t.dir === 'out' ? Send : t.dir === 'call' ? PhoneCall : t.dir === 'rdv' ? Video : StickyNote;
  return (
    <article className="v-msg collapsed" aria-label={t.title}>
      <div className="v-row"><Icon size={14} aria-hidden="true" /><b>{t.title}</b><span className="v-faint">· {whenLong(t.at)}</span><span className="v-sp" />{t.status && <span className="v-cap v-faint">{t.status}</span>}</div>
      {t.body && <div className="msg-excerpt">« {t.body.length > 280 ? `${t.body.slice(0, 280)}…` : t.body} »</div>}
    </article>
  );
}

function CategoryFix({ inboxId, value }: { inboxId: number; value: ReplyCategory | null }) {
  const { ctx, run } = useApp();
  return (
    <label className="msg-cat v-cap">
      <span className="v-faint">Catégorie</span>
      <select className="v-select" value={value ?? ''} onChange={(e) => run(() => setReplyCategory(ctx, inboxId, e.target.value as ReplyCategory), 'Catégorie corrigée', INV)} title="Corriger la catégorie">
        {!value && <option value="">Non classé</option>}
        {(Object.keys(REPLY_CATEGORIES) as ReplyCategory[]).map((k) => <option key={k} value={k}>{REPLY_CATEGORIES[k].label}</option>)}
      </select>
    </label>
  );
}

function SnoozeMenu({ threadKey }: { threadKey: string }) {
  const { ctx, run } = useApp();
  const now = new Date();
  const presets = snoozePresets(now);
  const [custom, setCustom] = useState(false);
  const [date, setDate] = useState(presets[0].at.slice(0, 10));
  const [time, setTime] = useState('09:00');
  const snooze = async (at: string) => {
    const r = await run(async () => { await snoozeThread(ctx.db, threadKey, at); return true; }, `Conversation reportée au ${whenLong(at)}`, INV);
    if (r) setCustom(false);
  };
  return (
    <>
      <Menu label="Reporter la conversation" width={280} trigger={(p) => (
        <Button size="sm" icon={<CalendarClock size={14} aria-hidden="true" />} {...p}>Reporter<ChevronDown size={14} aria-hidden="true" /></Button>
      )}>
        {(close) => (
          <>
            {presets.map((x) => <MenuItem key={x.label} onSelect={() => { close(); void snooze(x.at); }}>{x.label}<span className="v-faint">{whenLong(x.at)}</span></MenuItem>)}
            <MenuItem onSelect={() => { close(); setCustom(true); }}><CalendarClock size={14} aria-hidden="true" />Choisir une date…</MenuItem>
          </>
        )}
      </Menu>
      {custom && (
        <Dialog title="Reporter la conversation" onClose={() => setCustom(false)}
          footer={<><Button onClick={() => setCustom(false)}>Annuler</Button><Button variant="primary" onClick={() => snooze(`${date}T${time}`)} disabled={!date || !time}>Reporter</Button></>}>
          <div className="v-row msg-snooze">
            <div className="v-field"><label htmlFor={`sn-d-${threadKey}`}>Date</label><input id={`sn-d-${threadKey}`} className="v-input" type="date" min={localDay(now)} value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <div className="v-field"><label htmlFor={`sn-t-${threadKey}`}>Heure</label><input id={`sn-t-${threadKey}`} className="v-input msg-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></div>
          </div>
          <p className="v-cap v-faint">La conversation quitte les files de travail et revient en « Prioritaires » à cette date.</p>
        </Dialog>
      )}
    </>
  );
}

function FollowUpDialog({ companyId, name, onClose }: { companyId: number; name: string; onClose: () => void }) {
  const { ctx, run } = useApp();
  const [date, setDate] = useState(snoozePresets(new Date())[0].at.slice(0, 10));
  const [title, setTitle] = useState(`Relancer ${name}`);
  const [note, setNote] = useState('');
  const save = async () => {
    const r = await run(() => planFollowUp(ctx.db, { companyId, at: date, title, note: note || null }), 'Relance planifiée', INV);
    if (r) onClose();
  };
  return (
    <Dialog title="Planifier une relance" onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" onClick={save} disabled={!date}>Planifier</Button></>}>
      <div className="v-stack-l">
        <div className="v-field"><label htmlFor="fu-d">Date</label><input id="fu-d" className="v-input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="v-field"><label htmlFor="fu-t">Intitulé</label><input id="fu-t" className="v-input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div className="v-field"><label htmlFor="fu-n">Note (facultatif)</label><textarea id="fu-n" className="v-textarea" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <p className="v-cap v-faint">La relance apparaît dans « Relances » et sur l’Accueil le jour venu. Rien n’est envoyé automatiquement.</p>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Compositeur

function Composer({ d }: { d: ThreadDetail }) {
  const [params] = useSearchParams();
  const [alt, setAlt] = useState(false);
  if (d.optedOut) {
    return <div className="v-composer"><div className="v-sys msg-sys-block"><Ban size={14} aria-hidden="true" />Opposition enregistrée : aucune réponse commerciale, relance ni appel possible.</div></div>;
  }
  const replyOpen = d.reply && d.reply.status === 'a_traiter';
  if (replyOpen || (d.reply && d.replyDraft && d.replyDraft.status !== 'envoye')) return <ReplyComposer d={d} />;
  if (d.call && d.pending.length) {
    // Appel et message préparé : la file ouverte décide de ce qui est montré d'abord.
    const callFirst = params.get('file') === 'appels' || params.get('file') === 'relances';
    const showCall = callFirst !== alt;
    const toggle = (
      <div className="v-row msg-switch">
        <span className="v-cap v-faint">{showCall ? 'Un message préparé attend aussi votre validation.' : 'Un appel est aussi prévu.'}</span>
        <Button size="sm" variant="ghost" onClick={() => setAlt((x) => !x)}>{showCall ? 'Voir le message préparé' : 'Voir l’appel'}</Button>
      </div>
    );
    return showCall ? <CallPanel d={d} call={d.call} top={toggle} /> : <DraftComposer d={d} draft={d.pending[0]} top={toggle} />;
  }
  if (d.call) return <CallPanel d={d} call={d.call} />;
  if (d.pending.length) return <DraftComposer d={d} draft={d.pending[0]} />;
  if (d.tasks.length) return <TaskPanel d={d} />;
  return (
    <div className="v-composer">
      <div className="v-row msg-idle">
        <span className="v-sm v-muted">Rien à envoyer pour cette conversation.</span>
        <span className="v-sp" />
        {d.candidateId && d.inCrm && <RdvToggle d={d} />}
      </div>
    </div>
  );
}

function RdvToggle({ d }: { d: ThreadDetail }) {
  const [open, setOpen] = useState(false);
  if (open) return <div className="msg-rdv-wrap"><RdvForm d={d} onDone={() => setOpen(false)} /></div>;
  return <Button size="sm" variant="ghost" icon={<CalendarPlus size={14} aria-hidden="true" />} onClick={() => setOpen(true)}>Créer un rendez-vous</Button>;
}

/** Validation humaine : la piste entre dans le CRM avant tout envoi. */
function useEnsureCrm(d: ThreadDetail) {
  const { ctx, run, confirm } = useApp();
  return async () => {
    if (d.inCrm || !d.candidateId) return true;
    const ok = await confirm({ title: 'Ajouter au CRM', message: `${d.name} sera ajouté à votre CRM (fiche prospect, contact, carte dans les opportunités) avant l’envoi. Confirmez-vous ?`, confirmLabel: 'Ajouter au CRM' });
    if (!ok) return false;
    return !!(await run(() => promoteCandidate(ctx, d.candidateId!), 'Ajouté au CRM', INV));
  };
}

/**
 * Envoi d'un message préparé : direct (SMTP configuré) ou via votre
 * messagerie puis confirmation. Une seule action principale.
 */
function SendBar({ d, draft, subject, body, recipient, dirty, save, extra, primaryOverride }: {
  d: ThreadDetail; draft: Draft; subject: string; body: string; recipient: string; dirty: boolean; save: () => Promise<boolean>; extra?: ReactNode; primaryOverride?: ReactNode;
}) {
  const { ctx, run, confirm, toast, platform } = useApp();
  const smtp = useQ('messagerie', ['smtp'], (c) => smtpStatus(c));
  const ensureCrm = useEnsureCrm(d);
  const [opened, setOpened] = useState(draft.status === 'approuve');
  const ready = !!smtp.data?.ready;
  const sendNow = async () => {
    if (!recipient.trim()) return toast('Indiquez l’adresse du destinataire.', 'error');
    const ok = await confirm({ title: 'Envoyer cet email ?', message: `À : ${recipient.trim()}\nObjet : ${subject}\n\nL’email part immédiatement depuis votre adresse.`, confirmLabel: 'Envoyer' });
    if (!ok || !(await save()) || !(await ensureCrm())) return;
    const res = await run(() => sendPrepared(ctx, draft.id), undefined, INV);
    if (!res) return;
    toast(`Email envoyé${res.sentCopy ? ` (copie dans « ${res.sentCopy} »)` : ''}`, 'success');
    if (res.warning) toast(res.warning, 'error');
  };
  const openInMail = async () => {
    if (!recipient.trim()) return toast('Indiquez l’adresse du destinataire.', 'error');
    if (!(await save()) || !(await ensureCrm())) return;
    // Mêmes garde-fous que l'envoi direct (opposition, validateur, suspension, plafonds).
    if (!(await run(async () => { await assertCanSend(ctx, draft.id); return true; }, undefined, INV))) return;
    await platform.copyText(body).catch(() => undefined);
    await ctx.db.run("UPDATE outreach_drafts SET status = 'approuve', approved_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status = 'brouillon'", [draft.id]);
    await platform.openUrl(mailtoLink(recipient.trim(), subject, body));
    setOpened(true);
    toast('Message ouvert dans votre messagerie (texte aussi copié). Envoyez-le, puis confirmez ici.', 'info');
  };
  const confirmSent = () => run(() => markDraftSent(ctx, draft.id), 'Envoi enregistré', INV);
  return (
    <div className="v-row msg-send">
      {extra}
      <span className="v-sp" />
      {primaryOverride ?? (ready ? (
        <Button variant="primary" icon={<Send size={16} aria-hidden="true" />} onClick={sendNow} aria-keyshortcuts="Control+Enter Meta+Enter" title={`Envoyer (${MOD_LABEL}↵)`} data-send="">Envoyer</Button>
      ) : opened ? (
        <>
          <Button icon={<ExternalLink size={14} aria-hidden="true" />} onClick={openInMail}>Rouvrir dans ma messagerie</Button>
          <Button variant="primary" icon={<Check size={16} aria-hidden="true" />} onClick={confirmSent} disabled={dirty}>J’ai envoyé l’email</Button>
        </>
      ) : (
        <Button variant="primary" icon={<ExternalLink size={16} aria-hidden="true" />} onClick={openInMail} title={smtp.data && !smtp.data.ready ? `Envoi direct indisponible : ${smtp.data.reason ?? ''}` : undefined}>Ouvrir dans ma messagerie</Button>
      ))}
    </div>
  );
}

function useDraftEditor(draft: Draft | null) {
  const { ctx, run } = useApp();
  const [subject, setSubject] = useState(draft?.subject ?? '');
  const [body, setBody] = useState(draft?.body ?? '');
  const [recipient, setRecipient] = useState(draft?.recipient ?? '');
  useEffect(() => { setSubject(draft?.subject ?? ''); setBody(draft?.body ?? ''); setRecipient(draft?.recipient ?? ''); }, [draft?.id, draft?.updated_at]);
  const dirty = !!draft && (subject !== (draft.subject ?? '') || body !== draft.body || recipient !== (draft.recipient ?? ''));
  const save = async () => {
    if (!draft || !dirty) return true;
    return !!(await run(async () => { await updateDraft(ctx.db, draft.id, { subject: draft.channel === 'email' ? subject : undefined, body, recipient: draft.channel === 'email' ? recipient : undefined }); return true; }, undefined, INV));
  };
  return { subject, setSubject, body, setBody, recipient, setRecipient, dirty, save };
}

function ReplyComposer({ d }: { d: ThreadDetail }) {
  const { ctx, run, toast, settings } = useApp();
  const draft = d.replyDraft && d.replyDraft.status !== 'envoye' ? d.replyDraft : null;
  const ed = useDraftEditor(draft);
  const [rdvOpen, setRdvOpen] = useState(false);
  const [rdvHidden, setRdvHidden] = useState(false);
  const [tplName, setTplName] = useState<string | null>(null);
  useEffect(() => setTplName(null), [draft?.id, draft?.updated_at]);
  const aiOn = !!settings.ai?.enabled && !!ctx.services;
  const prepare = async (fresh: boolean) => {
    const skips: string[] = [];
    const r = await run(() => prepareReply(ctx, d.reply!.id, { fresh, onAiSkip: (w) => skips.push(w) }), undefined, INV);
    if (r && !r.draftId) toast('Aucune réponse préparée pour cette catégorie : écrivez-la depuis votre messagerie ou corrigez la catégorie.', 'info');
    else if (r) toast(r.generator === 'ia' ? 'Réponse proposée par l’IA : relisez-la avant l’envoi.' : 'Réponse préparée à partir du modèle : relisez-la avant l’envoi.', 'success');
    for (const s of skips) toast(`IA non utilisée : ${s}`, 'info');
  };
  const cat = d.reply?.category ? REPLY_CATEGORIES[d.reply.category] : null;
  return (
    <div className="v-composer" aria-label="Réponse" role="region">
      {d.rdvProposal && !rdvHidden && !rdvOpen && d.candidateId && (
        <div className="v-rdv-prop v-row msg-rdv-prop">
          <CalendarPlus size={16} className="msg-acc" aria-hidden="true" />
          <span className="v-sm"><b>RDV demandé</b> · {d.rdvProposal.label} · 30 min <span className="v-faint">(détecté, à confirmer)</span></span>
          <span className="v-sp" />
          <Button size="sm" variant="ghost" onClick={() => setRdvHidden(true)}>Ignorer</Button>
          <Button size="sm" onClick={() => setRdvOpen(true)} icon={<CalendarPlus size={14} aria-hidden="true" />}>Créer le rendez-vous</Button>
        </div>
      )}
      {rdvOpen && d.candidateId && <div className="msg-rdv-wrap"><RdvForm d={d} onDone={() => setRdvOpen(false)} /></div>}
      <div className="v-row v-comp-tools">
        <b className="v-sm v-nw">Votre réponse</b>
        {draft && <Pill tone={draft.generator === 'ia' ? 'acc' : undefined}>{GENERATOR[draft.generator ?? 'modele'] ?? 'Modèle'}</Pill>}
        {cat && <span className="v-cap v-faint v-ell">· {cat.label}</span>}
        {tplName && <Pill>Modèle : {tplName} · sans IA</Pill>}
        <span className="v-sp" />
        {draft && <TemplateMenus d={d} ed={ed} onApplied={setTplName} />}
        {!rdvOpen && d.candidateId && !(d.rdvProposal && !rdvHidden) && <Button size="sm" variant="ghost" icon={<CalendarPlus size={14} aria-hidden="true" />} onClick={() => setRdvOpen(true)}>Créer un rendez-vous</Button>}
      </div>
      {!draft ? (
        <div className="v-row msg-send">
          <span className="v-sm v-muted">{cat && !cat.draft ? 'Pas de réponse commerciale prévue pour cette catégorie.' : 'Aucune réponse préparée pour l’instant.'}</span>
          <span className="v-sp" />
          {d.reply?.status === 'a_traiter' && (!cat || cat.draft) && (
            <Button variant="primary" icon={<MessageSquareReply size={16} aria-hidden="true" />} onClick={() => prepare(false)}>Préparer la réponse</Button>
          )}
        </div>
      ) : (
        <>
          <div className="v-field msg-subject">
            <input id={`rp-s-${draft.id}`} className="v-input" value={ed.subject} onChange={(e) => ed.setSubject(e.target.value)} aria-label="Objet de la réponse" />
          </div>
          <textarea className="v-textarea" aria-label="Texte de la réponse" value={ed.body} onChange={(e) => ed.setBody(e.target.value)} rows={6}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); (document.querySelector('[data-send]') as HTMLButtonElement | null)?.click(); } }} />
          <div className="v-sig v-cap v-faint">
            <span className="v-send-rule"><Info size={14} aria-hidden="true" />Réponse à un message reçu : envoi possible pendant la suspension de la prospection · validateur et liste d’opposition toujours vérifiés</span>
          </div>
          <SendBar d={d} draft={draft} subject={ed.subject} body={ed.body} recipient={ed.recipient} dirty={ed.dirty} save={ed.save}
            extra={(
              <>
                {ed.dirty && <Button size="sm" onClick={() => ed.save()}>Enregistrer</Button>}
                <Button size="sm" variant="ghost" icon={aiOn ? <WandSparkles size={14} aria-hidden="true" /> : <RotateCcw size={14} aria-hidden="true" />} onClick={() => prepare(true)}>
                  {aiOn ? 'Proposer avec l’IA' : 'Repartir du modèle'}
                </Button>
              </>
            )} />
        </>
      )}
    </div>
  );
}

function defaultRdvAt(d: ThreadDetail): { date: string; time: string } {
  if (d.rdvProposal) return { date: d.rdvProposal.at.slice(0, 10), time: d.rdvProposal.at.slice(11, 16) };
  const t = new Date(); t.setDate(t.getDate() + 1);
  return { date: localDay(t), time: '10:00' };
}

function RdvForm({ d, onDone }: { d: ThreadDetail; onDone: () => void }) {
  const { ctx, run, toast } = useApp();
  const init = defaultRdvAt(d);
  const [date, setDate] = useState(init.date);
  const [time, setTime] = useState(init.time);
  const [duration, setDuration] = useState('30');
  const [mode, setMode] = useState<'visio' | 'physique' | 'telephone'>(d.rdvProposal && /appel|téléphon|m.appeler|rappeler/i.test(d.rdvProposal.evidence) ? 'telephone' : 'visio');
  const [location, setLocation] = useState('');
  const [opp, setOpp] = useState<string>('');
  const id = `rdv-${d.key}`;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!opp) return toast('Choisissez l’opportunité : nouvelle, existante ou aucune.', 'error');
    const choice: OpportunityChoice = opp === 'nouvelle' || opp === 'aucune' ? opp : Number(opp);
    const r = await run(() => createRdvFromThread(ctx, {
      candidateId: d.candidateId!, at: `${date}T${time}`, durationMin: Number(duration), mode, location: location || null, opportunity: choice, inboxId: d.reply?.status === 'a_traiter' ? d.reply.id : null,
    }), undefined, { invalidate: ['messagerie', 'accueil', 'prospection', 'opportunites', 'clients'] });
    if (r) {
      toast(`Rendez-vous créé : ${whenLong(`${date}T${time}`)} · ${MODE_LABELS[mode]}${r.opportunityId ? ' · opportunité rattachée' : ' · aucune opportunité rattachée'}. Confirmation préparée, rien n’est envoyé.`, 'success');
      onDone();
    }
  };
  return (
    <form className="v-rdv-prop msg-rdv-form" onSubmit={submit} aria-label="Créer le rendez-vous">
      <div className="v-row msg-rdv-head"><CalendarPlus size={16} className="msg-acc" aria-hidden="true" /><b className="v-sm">Créer le rendez-vous</b>
        {d.rdvProposal && <span className="v-cap v-faint v-ell">· détecté : « {d.rdvProposal.evidence} »</span>}<span className="v-sp" />
        <IconButton label="Fermer le formulaire de rendez-vous" onClick={onDone}><X size={14} aria-hidden="true" /></IconButton></div>
      <div className="msg-rdv-grid">
        <div className="v-field"><label htmlFor={`${id}-d`}>Date</label><input id={`${id}-d`} className="v-input" type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></div>
        <div className="v-field"><label htmlFor={`${id}-h`}>Heure</label><input id={`${id}-h`} className="v-input" type="time" value={time} onChange={(e) => setTime(e.target.value)} required /></div>
        <div className="v-field"><label htmlFor={`${id}-du`}>Durée</label>
          <select id={`${id}-du`} className="v-select" value={duration} onChange={(e) => setDuration(e.target.value)}>
            {['15', '30', '45', '60', '90'].map((x) => <option key={x} value={x}>{x} min</option>)}
          </select></div>
        <div className="v-field"><label htmlFor={`${id}-m`}>Mode</label>
          <select id={`${id}-m`} className="v-select" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
            <option value="visio">Visio</option><option value="telephone">Téléphone</option><option value="physique">Sur place</option>
          </select></div>
        <div className="v-field msg-rdv-wide"><label htmlFor={`${id}-l`}>{mode === 'visio' ? 'Lien de visio (facultatif)' : mode === 'physique' ? 'Adresse (facultatif)' : 'Numéro (facultatif)'}</label>
          <input id={`${id}-l`} className="v-input" value={location} onChange={(e) => setLocation(e.target.value)} placeholder={mode === 'telephone' ? d.phone ?? '' : ''} /></div>
        <div className="v-field msg-rdv-wide"><label htmlFor={`${id}-o`}>Opportunité</label>
          <select id={`${id}-o`} className="v-select" value={opp} onChange={(e) => setOpp(e.target.value)} required>
            <option value="">Choisir…</option>
            <option value="nouvelle">Créer une opportunité</option>
            {d.opportunities.map((o) => <option key={o.id} value={String(o.id)}>Rattacher à « {o.title} » ({o.stage})</option>)}
            <option value="aucune">Aucune opportunité</option>
          </select></div>
      </div>
      <div className="v-row msg-rdv-f">
        <span className="v-cap v-faint">La piste entre dans le CRM, les relances s’arrêtent ; confirmation et rappel sont préparés sans envoi.</span>
        <span className="v-sp" />
        <Button size="sm" onClick={onDone}>Annuler</Button>
        <Button size="sm" type="submit" icon={<Check size={14} aria-hidden="true" />}>Créer le rendez-vous</Button>
      </div>
    </form>
  );
}

function DraftComposer({ d, draft, top }: { d: ThreadDetail; draft: Draft; top?: ReactNode }) {
  const { ctx, run, confirm } = useApp();
  const ed = useDraftEditor(draft);
  const pilot = useQ('messagerie', ['pilote', draft.id, draft.campaign_id, draft.step], (c) => manualReviewCampaign(c.db, draft));
  const pilotPending = !!pilot.data && draft.status === 'brouillon' && draft.step === 0;
  const kind = draft.channel === 'linkedin' ? 'Message LinkedIn' : draft.step === 0 ? 'Premier email' : draft.step === 20 ? 'Confirmation de rendez-vous' : draft.step === 21 ? 'Rappel de rendez-vous' : `Relance ${draft.step}`;
  const discard = async () => {
    const ok = await confirm({ title: 'Écarter ce message ?', message: 'Ce message ne sera pas envoyé.', confirmLabel: 'Écarter' });
    if (ok) await run(() => discardDraft(ctx.db, draft.id), 'Message écarté', INV);
  };
  if (draft.channel !== 'email') {
    return (
      <div className="v-composer" role="region" aria-label="Message préparé">
        {top}
        <div className="v-row v-comp-tools"><b className="v-sm">{kind}</b><span className="v-sp" /></div>
        <p className="v-sm v-muted">Ce message se traite depuis la fiche de la piste (copie de la note, ouverture de LinkedIn).</p>
        <div className="v-row msg-send"><span className="v-sp" /><Link className="v-btn v-btn-secondary" to={`/prospection/pistes/${d.candidateId}`}>Ouvrir la fiche de la piste</Link></div>
      </div>
    );
  }
  return (
    <div className="v-composer" role="region" aria-label="Message préparé">
      {top}
      <div className="v-row v-comp-tools">
        <b className="v-sm v-nw">{kind}</b>
        <Pill tone={draft.status === 'approuve' ? 'ok' : 'warn'}>{draft.status === 'approuve' ? 'Approuvé' : 'À approuver'}</Pill>
        {pilot.data && <span className="v-cap v-faint v-ell">· campagne pilote « {pilot.data.name} »</span>}
        <span className="v-sp" />
      </div>
      <div className="msg-to v-row">
        <label className="v-cap v-faint" htmlFor={`dr-r-${draft.id}`}>À</label>
        <input id={`dr-r-${draft.id}`} className="v-input" value={ed.recipient} onChange={(e) => ed.setRecipient(e.target.value)} />
      </div>
      <div className="v-field msg-subject"><input className="v-input" value={ed.subject} onChange={(e) => ed.setSubject(e.target.value)} aria-label="Objet" /></div>
      <textarea className="v-textarea" aria-label="Message" value={ed.body} onChange={(e) => ed.setBody(e.target.value)} rows={7} />
      <div className="v-sig v-cap v-faint"><span className="v-send-rule"><Info size={14} aria-hidden="true" />Envoi soumis aux garde-fous : suspension de la prospection, plafonds du jour, validateur et liste d’opposition</span></div>
      <SendBar d={d} draft={draft} subject={ed.subject} body={ed.body} recipient={ed.recipient} dirty={ed.dirty} save={ed.save}
        extra={(
          <>
            {ed.dirty && <Button size="sm" onClick={() => ed.save()}>Enregistrer</Button>}
            <Button size="sm" variant="ghost" icon={<X size={14} aria-hidden="true" />} onClick={discard}>Écarter</Button>
          </>
        )}
        primaryOverride={pilotPending ? (
          <Button variant="primary" icon={<Check size={16} aria-hidden="true" />} disabled={ed.dirty} title={ed.dirty ? 'Enregistrez d’abord vos modifications' : undefined}
            onClick={() => run(() => approveFirstEmail(ctx.db, draft.id), 'Premier email approuvé', INV)}>Approuver ce premier email</Button>
        ) : undefined} />
    </div>
  );
}

function CallPanel({ d, call, top }: { d: ThreadDetail; call: Draft; top?: ReactNode }) {
  const { ctx, run, confirm, toast } = useApp();
  const [note, setNote] = useState('');
  const [when_, setWhen] = useState<null | 'rdv' | 'rappeler'>(null);
  const [at, setAt] = useState(defaultRdvAt(d).date + 'T10:00');
  const phone = call.recipient ?? d.phone;
  const done = async (outcome: CallOutcome, a?: string) => {
    if (outcome === 'stop') {
      const ok = await confirm({ title: 'Ne plus contacter ?', message: `${d.name} sera ajouté à la liste d’opposition : plus aucun message ni appel.`, confirmLabel: 'Confirmer', danger: true });
      if (!ok) return;
    }
    const r = await run(() => logCall(ctx, call.id, outcome, { at: a, note: note || undefined }), undefined, { invalidate: ['messagerie', 'accueil', 'prospection', 'opportunites'] });
    if (r) { toast(r.message, 'success'); setNote(''); setWhen(null); }
  };
  return (
    <div className="v-composer" role="region" aria-label="Appel à passer">
      {top}
      <div className="v-row v-comp-tools">
        <b className="v-sm">Appel à passer</b>{call.step > 10 && <Pill tone="info">Relance après email</Pill>}
        <span className="v-sp" />
        {phone ? <a className="v-btn v-btn-secondary v-btn-sm" href={`tel:${phone.replace(/[^\d+]/g, '')}`}><Phone size={14} aria-hidden="true" />{phone}</a> : <span className="v-cap v-faint">Numéro inconnu</span>}
      </div>
      <details className="msg-script" open>
        <summary className="v-sm">Script d’appel</summary>
        <div className="v-msg-b v-sm" role="region" aria-label="Script d’appel" tabIndex={0}>{call.body}</div>
      </details>
      <div className="v-field"><label htmlFor={`call-n-${call.id}`} className="v-cap">Résumé de l’appel (facultatif)</label>
        <textarea id={`call-n-${call.id}`} className="v-textarea" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></div>
      {when_ && (
        <form className="v-row msg-when" onSubmit={(e) => { e.preventDefault(); void done(when_, when_ === 'rappeler' ? at.slice(0, 10) : at); }}>
          <label className="v-cap" htmlFor={`call-at-${call.id}`}>{when_ === 'rdv' ? 'Date et heure du rendez-vous' : 'Date du rappel'}</label>
          {when_ === 'rdv'
            ? <input id={`call-at-${call.id}`} className="v-input" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} required />
            : <input id={`call-at-${call.id}`} className="v-input" type="date" value={at.slice(0, 10)} onChange={(e) => setAt(`${e.target.value}T10:00`)} required />}
          <Button size="sm" type="submit">Enregistrer</Button>
          <Button size="sm" variant="ghost" onClick={() => setWhen(null)}>Annuler</Button>
        </form>
      )}
      <div className="v-row msg-send msg-outcomes">
        <span className="v-cap v-faint">Issue :</span>
        <Button size="sm" onClick={() => setWhen('rdv')}>{CALL_OUTCOMES.rdv}</Button>
        <Button size="sm" onClick={() => setWhen('rappeler')}>{CALL_OUTCOMES.rappeler}</Button>
        <Button size="sm" onClick={() => done('injoignable')}>{CALL_OUTCOMES.injoignable}</Button>
        <Button size="sm" onClick={() => done('pas_interesse')}>{CALL_OUTCOMES.pas_interesse}</Button>
        <Button size="sm" variant="ghost" onClick={() => done('stop')}>{CALL_OUTCOMES.stop}</Button>
      </div>
    </div>
  );
}

function TaskPanel({ d }: { d: ThreadDetail }) {
  const { ctx, run } = useApp();
  return (
    <div className="v-composer" role="region" aria-label="Relances à faire">
      <div className="v-row v-comp-tools"><b className="v-sm">À faire</b><span className="v-sp" /></div>
      <ul className="msg-tasks">
        {d.tasks.map((t) => (
          <li key={t.id} className="v-row">
            {t.type === 'appel' ? <Phone size={14} aria-hidden="true" /> : <Repeat size={14} aria-hidden="true" />}
            <span className="v-sm"><b>{t.title}</b>{t.notes ? <span className="v-muted"> · {t.notes}</span> : null}</span>
            <span className="v-cap v-faint">prévue {when(t.dueAt)}</span>
            <span className="v-sp" />
            <Button size="sm" icon={<Check size={14} aria-hidden="true" />} onClick={() => run(() => setActivityStatus(ctx.db, t.id, 'fait'), 'Relance marquée faite', INV)}>Marquer faite</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Ancienne interface : écrans 0.13 de la messagerie, accessibles pendant la transition. */
export function LegacyMessagerieHub({ children, current }: { children: ReactNode; current: string }) {
  const tabs = useMemo(() => [
    { to: '/messagerie/ancienne', label: 'Messages' },
    { to: '/messagerie/ancienne/appels', label: 'Appels' },
    { to: '/messagerie/ancienne/activites', label: 'Activités et relances' },
  ], []);
  return (
    <>
      <nav className="v-tabs msg-legacy-tabs" aria-label="Interface précédente de la messagerie">
        {tabs.map((t) => <Link key={t.to} to={t.to} aria-current={current === t.to ? 'page' : undefined}>{t.label}</Link>)}
      </nav>
      {children}
    </>
  );
}

// ---------------------------------------------------------------- Modèles et signature (S-30)

type Editor = ReturnType<typeof useDraftEditor>;

/** Menus « Modèles » et « Signature » du compositeur : ne font que pré-remplir l'éditeur, rien n'est envoyé. */
function TemplateMenus({ d, ed, onApplied }: { d: ThreadDetail; ed: Editor; onApplied: (name: string) => void }) {
  const { confirm, toast } = useApp();
  const nav = useNavigate();
  const tpls = useQ('messagerie', ['modeles'], (c) => listMessageTemplates(c.db));
  const sig = useQ('messagerie', ['signature'], (c) => emailSignature(c.db));
  const subjectIn = d.reply?.subject ?? [...d.timeline].reverse().find((t) => t.dir === 'in')?.title ?? '';
  const apply = async (t: MessageTemplate) => {
    if (ed.body.trim() && !(await confirm({ title: 'Remplacer le texte ?', message: `Le texte actuel de la réponse sera remplacé par le modèle « ${t.name} ». Il n’est pas encore enregistré.`, confirmLabel: 'Remplacer' }))) return;
    const ctx = { contact: d.contact, entreprise: d.name, sujet: subjectIn, signature: sig.data ?? '' };
    const subj = fillTemplate(t.subject, ctx);
    ed.setSubject(subj || ed.subject);
    ed.setBody(fillTemplate(t.body, ctx));
    onApplied(t.name);
  };
  const insertSig = () => {
    const s = (sig.data ?? '').trim();
    if (!s) { toast('Aucune signature : renseignez-la dans Paramètres › Email.', 'info'); return; }
    if (ed.body.includes(s)) { toast('La signature est déjà dans le texte.', 'info'); return; }
    ed.setBody(`${ed.body.trimEnd()}\n\n${s}`);
  };
  return (
    <>
      <Menu label="Modèles de réponse" width={280} trigger={(p) => <Button size="sm" variant="ghost" icon={<StickyNote size={14} aria-hidden="true" />} {...p}>Modèles</Button>}>
        {(close) => (<>
          <div className="v-pop-h">Pré-remplir avec un modèle (sans IA)</div>
          {(tpls.data ?? []).map((t) => <MenuItem key={t.id} onSelect={() => { close(); void apply(t); }}>{t.name}</MenuItem>)}
          {tpls.data && !tpls.data.length && <div className="v-pop-h v-faint">Aucun modèle : ajoutez-en dans « Modèles et signature ».</div>}
        </>)}
      </Menu>
      <Menu label="Signature" width={240} trigger={(p) => <Button size="sm" variant="ghost" {...p}>Signature</Button>}>
        {(close) => (<>
          <MenuItem onSelect={() => { close(); insertSig(); }}>Insérer la signature</MenuItem>
          <MenuItem onSelect={() => { close(); nav('/parametres/email'); }}>Modifier la signature…</MenuItem>
        </>)}
      </Menu>
    </>
  );
}

function TemplatesNavItem() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="v-nav-i" title="Modèles de réponse et signature des emails" onClick={() => setOpen(true)}><StickyNote size={16} aria-hidden="true" /><span>Modèles et signature</span></button>
      {open && <TemplatesDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function TemplatesDialog({ onClose }: { onClose: () => void }) {
  const { ctx, run, confirm } = useApp();
  const tpls = useQ('messagerie', ['modeles'], (c) => listMessageTemplates(c.db));
  const sig = useQ('messagerie', ['signature'], (c) => emailSignature(c.db));
  const [edit, setEdit] = useState<{ id?: string; name: string; subject: string; body: string } | null>(null);
  const INVT = { invalidate: ['messagerie'] as 'messagerie'[] };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!edit) return;
    const ok = await run(() => saveMessageTemplate(ctx.db, edit), 'Modèle enregistré', INVT);
    if (ok) setEdit(null);
  };
  return (
    <Dialog title="Modèles et signature" onClose={onClose} size="lg" footer={<Button onClick={onClose}>Fermer</Button>}>
      {edit ? (
        <form onSubmit={save} aria-label={edit.id ? 'Modifier le modèle' : 'Nouveau modèle'}>
          <div className="v-field"><label htmlFor="tpl-n">Nom du modèle</label><input id="tpl-n" className="v-input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required maxLength={80} /></div>
          <div className="v-field"><label htmlFor="tpl-s">Objet</label><input id="tpl-s" className="v-input" value={edit.subject} onChange={(e) => setEdit({ ...edit, subject: e.target.value })} maxLength={200} /></div>
          <div className="v-field"><label htmlFor="tpl-b">Texte</label><textarea id="tpl-b" className="v-textarea" rows={8} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} required maxLength={5000} /></div>
          <p className="v-sm v-faint">Variables : {TEMPLATE_VARS.map((v) => `{${v}}`).join(', ')}. Une variable sans valeur est retirée du texte.</p>
          <div className="v-row" style={{ gap: 8, justifyContent: 'flex-end' }}>
            <Button onClick={() => setEdit(null)}>Annuler</Button>
            <Button type="submit" variant="primary">Enregistrer le modèle</Button>
          </div>
        </form>
      ) : (
        <>
          <ul className="msg-tpl-list" aria-label="Modèles de réponse">
            {(tpls.data ?? []).map((t) => (
              <li key={t.id} className="v-row" style={{ gap: 8 }}>
                <span className="v-sp" style={{ flex: 1 }}><b>{t.name}</b>{t.builtin && <span className="v-faint v-sm"> · fourni</span>}<br /><span className="v-faint v-sm">{t.body.slice(0, 90)}{t.body.length > 90 ? '…' : ''}</span></span>
                <Button size="sm" onClick={() => setEdit({ id: t.id, name: t.name, subject: t.subject, body: t.body })} aria-label={`Modifier le modèle « ${t.name} »`}>Modifier</Button>
                <Button size="sm" variant="ghost" aria-label={`Retirer le modèle « ${t.name} »`} onClick={async () => {
                  if (await confirm({ title: 'Retirer ce modèle ?', message: `« ${t.name} » ne sera plus proposé. Les réponses déjà rédigées ou envoyées ne changent pas.${t.builtin ? ' Un modèle fourni peut être rétabli.' : ''}`, confirmLabel: 'Retirer', danger: true }))
                    await run(() => removeMessageTemplate(ctx.db, t.id), 'Modèle retiré', INVT);
                }}>Retirer</Button>
              </li>
            ))}
          </ul>
          <div className="v-row" style={{ gap: 8, marginTop: 12 }}>
            <Button variant="primary" onClick={() => setEdit({ name: '', subject: 'Re : {sujet}', body: 'Bonjour {prenom},\n\n\n\n{signature}' })}>Nouveau modèle</Button>
            <Button variant="ghost" onClick={() => void run(() => restoreDefaultTemplates(ctx.db), 'Modèles fournis rétablis', INVT)}>Rétablir les modèles fournis</Button>
          </div>
          <h3 className="v-sm" style={{ marginTop: 16 }}>Signature</h3>
          <pre className="v-sm msg-sig-prev">{sig.data?.trim() || 'Aucune signature.'}</pre>
          <Link to="/parametres/email" onClick={onClose}>Modifier la signature dans Paramètres › Email</Link>
        </>
      )}
    </Dialog>
  );
}

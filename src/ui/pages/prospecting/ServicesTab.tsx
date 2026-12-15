/**
 * Services connectés de l'agent : envoi direct des emails (SMTP), Google
 * Places et IA Claude. Les clés et le mot de passe sont rangés dans le
 * trousseau du système ; ils ne sont jamais réaffichés.
 */
import { useState } from 'react';
import { CheckCircle2, KeyRound, Mail, MapPin, Send, Sparkles, Trash2 } from 'lucide-react';
import { useApp, useData } from '../../core/app';
import { Alert, Badge, Button, Card, Field, Progress, Switch } from '../../components/ui';
import { patchSetting } from '@/domain/settings';
import { CLAUDE_PRICES, monthUsage } from '@/domain/prospecting/usage';
import { sendTestEmail, sendingStats } from '@/domain/prospecting/smtp';
import { diagnoseDomain, type DiagItem } from '@/domain/prospecting/deliverability';
import { inboxStatus, syncInbox } from '@/domain/prospecting/inbox';
import { formatDateTime } from '@/lib/format';
import type { SecretName } from '@/lib/services';

/** Email d'essai vers l'adresse de son choix (adresse perso…), éventuellement sous forme d'exemple de prospection. */
function TestEmail({ enabled, own }: { enabled: boolean; own: string }) {
  const { ctx, run, toast } = useApp();
  const [to, setTo] = useState('');
  const [sample, setSample] = useState(true);
  const { data: stats } = useData((c) => sendingStats(c), []);
  const send = async () => {
    const r = await run(() => sendTestEmail(ctx, { to, sample }));
    if (r) {
      toast(`Email d'essai envoyé à ${r.to} : vérifiez la boîte de réception, et les indésirables (spam) s'il n'y est pas d'ici quelques minutes${r.sentCopy ? ` ; copie rangée dans « ${r.sentCopy} »` : ''}.`, 'success');
      if (r.warning) toast(r.warning, 'error');
    }
  };
  return (
    <div className="col" style={{ gap: 8, padding: 12, border: '1px solid var(--border, #e5e7eb)', borderRadius: 8 }}>
      <b>Tester l'envoi</b>
      <div className="row wrap" style={{ gap: 8, alignItems: 'center' }}>
        <input className="input" type="email" value={to} onChange={(x) => setTo(x.target.value)} placeholder={own ? `Votre adresse perso (sinon : ${own})` : 'Votre adresse perso'} style={{ flex: 1, minWidth: 240 }} />
        <Button icon={Send} disabled={!enabled} onClick={send}>Envoyer un email d'essai</Button>
      </div>
      <label className="check small"><input type="checkbox" checked={sample} onChange={(x) => setSample(x.target.checked)} /> Envoyer un exemple d'email de prospection (entreprise fictive), pour voir exactement ce que reçoivent vos prospects</label>
      {!enabled && <span className="small muted">Activez d'abord l'envoi direct ci-dessus.</span>}
      {stats && stats.smtp + stats.manual > 0 && (
        <Alert tone={stats.manual > 0 ? 'warning' : 'info'}>
          30 derniers jours : <b>{stats.smtp}</b> email(s) de prospection envoyé(s) directement par Signal Desk, <b>{stats.manual}</b> marqué(s) « envoyé » après « Ouvrir dans ma messagerie ».
          {stats.manual > 0 && <> Ces derniers ne sont partis que si vous avez cliqué sur « Envoyer » dans votre logiciel de messagerie : vérifiez-les dans son dossier « Envoyés ».</>}
        </Alert>
      )}
    </div>
  );
}

function SecretField({ name, label, placeholder, help }: { name: SecretName; label: string; placeholder: string; help?: React.ReactNode }) {
  const { ctx, run, confirm } = useApp();
  const [value, setValue] = useState('');
  const { data: present, reload } = useData(async (c) => (c.services ? c.services.secretHas(name) : false), [name]);
  const save = async () => {
    const ok = await run(async () => { await ctx.services!.secretSet(name, value); return true; }, 'Enregistré dans le trousseau du système');
    if (ok) { setValue(''); reload(); }
  };
  return (
    <Field label={label} help={help}>
      <div className="row" style={{ gap: 8 }}>
        {present ? <Badge tone="success" plain><CheckCircle2 size={12} /> Enregistrée</Badge> : <Badge tone="neutral" plain>Non renseignée</Badge>}
        <input className="input" type="password" autoComplete="off" value={value} placeholder={present ? 'Remplacer…' : placeholder} onChange={(e) => setValue(e.target.value)} style={{ flex: 1 }} />
        <Button icon={KeyRound} disabled={!value.trim() || !ctx.services} onClick={save}>Enregistrer</Button>
        {present && <Button variant="ghost" icon={Trash2} aria-label="Supprimer" onClick={async () => { const ok = await confirm({ title: 'Supprimer', message: `Supprimer « ${label} » du trousseau ?`, confirmLabel: 'Supprimer', danger: true }); if (ok) { await run(() => ctx.services!.secretDelete(name)); reload(); } }} />}
      </div>
    </Field>
  );
}

export function ServicesTab() {
  const { settings, ctx, run, reloadSettings, platform } = useApp();
  const { data: usage } = useData((c) => monthUsage(c.db), []);
  const { data: lastPlaces } = useData((c) => c.db.get<{ at: string; ok: number; error: string | null }>("SELECT at, ok, error FROM api_usage WHERE service = 'places' ORDER BY id DESC LIMIT 1"), []);
  const e = settings.email;
  const [smtp, setSmtp] = useState({ host: e.smtp_host, port: e.smtp_port, security: e.smtp_security, user: e.smtp_user, from: e.smtp_from, bcc: e.smtp_bcc_self });
  const saveEmail = (patch: Partial<typeof settings.email>) => run(async () => { await patchSetting(ctx.db, 'email', patch); await reloadSettings(); }, 'Enregistré');
  const ai = settings.ai;
  const places = settings.places;
  return (
    <div className="col" style={{ gap: 16 }}>
      {platform.kind !== 'tauri' && <Alert tone="warning">Les services connectés fonctionnent uniquement dans l'application de bureau (Mac ou Windows).</Alert>}
      <Alert tone="info">
        Clés et mot de passe sont rangés dans le <b>trousseau du système</b> (Trousseau d'accès sur Mac, Gestionnaire d'identification sur Windows), jamais en clair dans Signal Desk, et ne sont envoyés qu'au service concerné. Chaque appel payant est compté ; un <b>plafond mensuel</b> l'arrête net.
      </Alert>

      <Card title={<span className="row"><Mail size={17} /> Envoi direct des emails (votre adresse IONOS)</span>}>
        <div className="col" style={{ gap: 12 }}>
          <Switch checked={e.smtp_enabled} onChange={(v) => saveEmail({ smtp_enabled: v })} label={<b>Envoyer les emails de prospection directement depuis Signal Desk</b>} />
          <p className="small muted" style={{ margin: 0 }}>Chaque email reste relu et envoyé par vous (bouton « Envoyer » sur le message). Sans cette option, Signal Desk ouvre votre messagerie habituelle.</p>
          <div className="grid-3">
            <Field label="Serveur SMTP"><input className="input" value={smtp.host} onChange={(x) => setSmtp({ ...smtp, host: x.target.value.trim() })} placeholder="smtp.ionos.fr" /></Field>
            <Field label="Sécurité">
              <select className="input" value={smtp.security} onChange={(x) => setSmtp({ ...smtp, security: x.target.value as 'tls' | 'starttls', port: x.target.value === 'tls' ? 465 : 587 })}>
                <option value="tls">SSL/TLS (port 465)</option>
                <option value="starttls">STARTTLS (port 587)</option>
              </select>
            </Field>
            <Field label="Port"><input className="input" type="number" value={smtp.port} onChange={(x) => setSmtp({ ...smtp, port: Number(x.target.value) || 465 })} /></Field>
          </div>
          <div className="grid-2">
            <Field label="Identifiant (votre adresse email complète)"><input className="input" value={smtp.user} onChange={(x) => setSmtp({ ...smtp, user: x.target.value.trim(), from: smtp.from || x.target.value.trim() })} placeholder="votre.adresse@domaine.fr" /></Field>
            <Field label="Adresse d'expédition"><input className="input" value={smtp.from} onChange={(x) => setSmtp({ ...smtp, from: x.target.value.trim() })} placeholder="votre.adresse@domaine.fr" /></Field>
          </div>
          <label className="check"><input type="checkbox" checked={smtp.bcc} onChange={(x) => setSmtp({ ...smtp, bcc: x.target.checked })} /> Recevoir une copie cachée de chaque email envoyé (attention si votre boîte a une redirection automatique)</label>
          <Switch checked={e.save_sent_copy !== false} onChange={(v) => saveEmail({ save_sent_copy: v })} label={<span>Ranger une copie de chaque email envoyé dans le dossier <b>« Envoyés »</b> de ma boîte (via le serveur de réception <b>{e.imap_host || 'non renseigné'}</b>, carte « Lecture des réponses »)</span>} />
          <div><Button onClick={() => saveEmail({ smtp_host: smtp.host, smtp_port: smtp.port, smtp_security: smtp.security, smtp_user: smtp.user, smtp_from: smtp.from, smtp_bcc_self: smtp.bcc })}>Enregistrer le serveur</Button></div>
          <SecretField name="smtp_password" label="Mot de passe de la boîte mail" placeholder="Mot de passe de votre adresse IONOS" help="Le même que pour votre webmail IONOS." />
          <TestEmail enabled={e.smtp_enabled} own={(e.smtp_from || e.smtp_user).trim()} />
          <div className="small muted">Chaque email envoyé est enregistré dans la fiche du prospect (chronologie) et, si l'option ci-dessus est active, rangé dans le dossier « Envoyés » de votre boîte. Envoyez au plus 20 à 30 emails par jour pour préserver la réputation de votre adresse.</div>
        </div>
      </Card>

      <InboxCard />

      <DomainDiagCard defaultDomain={(e.smtp_from || e.smtp_user).split('@')[1] ?? ''} ionos={/ionos/i.test(e.smtp_host)} />

      <Card title={<span className="row"><MapPin size={17} /> Google Places : téléphones, sites et avis Google</span>}>
        <div className="col" style={{ gap: 12 }}>
          <Switch checked={places.enabled} onChange={(v) => run(async () => { await patchSetting(ctx.db, 'places', { enabled: v }); await reloadSettings(); })} label={<b>Rechercher la fiche Google de chaque entreprise analysée</b>} />
          <SecretField name="google_places_api_key" label="Clé API Google (Places API)" placeholder="AIza…" help={<>console.cloud.google.com → créez un projet → activez <b>Places API (New)</b> → Identifiants → Créer une clé API. Google demande un moyen de paiement ; un quota mensuel gratuit s'applique, puis facturation à l'usage (tarifs sur la page Google Maps Platform, à vérifier).</>} />
          <Field label="Plafond : recherches par mois" help="Une recherche par entreprise analysée. L'agent s'arrête d'interroger Google une fois le plafond atteint.">
            <input className="input" type="number" min={0} max={20000} style={{ width: 140 }} defaultValue={places.monthly_requests} onBlur={(x) => run(async () => { await patchSetting(ctx.db, 'places', { monthly_requests: Math.max(0, Math.round(Number(x.target.value) || 0)) }); await reloadSettings(); })} />
          </Field>
          {lastPlaces && !lastPlaces.ok && <Alert tone="danger">Dernier appel à Google en échec ({formatDateTime(lastPlaces.at)}) : {lastPlaces.error ?? 'erreur inconnue'}</Alert>}
          {lastPlaces?.ok === 1 && <div className="small muted">Dernier appel à Google réussi ({formatDateTime(lastPlaces.at)}).</div>}
          {usage && <div><div className="small">Ce mois-ci : <b>{usage.placesRequests}</b> recherche(s) sur {places.monthly_requests}</div><Progress value={places.monthly_requests ? (usage.placesRequests / places.monthly_requests) * 100 : 0} /></div>}
          <div className="small muted">Conformément aux conditions de Google, les données Google des prospects non retenus sont effacées après 30 jours.</div>
        </div>
      </Card>

      <Card title={<span className="row"><Sparkles size={17} /> IA : messages rédigés par Claude</span>}>
        <div className="col" style={{ gap: 12 }}>
          <Switch checked={ai.enabled} onChange={(v) => run(async () => { await patchSetting(ctx.db, 'ai', { enabled: v }); await reloadSettings(); })} label={<b>Faire rédiger les emails, messages LinkedIn et accroches d'appel par l'IA</b>} />
          <p className="small muted" style={{ margin: 0 }}>L'IA reçoit uniquement les faits vérifiés (entreprise, constats de l'audit, note Google) ; votre signature et la mention RGPD sont ajoutées par Signal Desk. Vous relisez toujours avant l'envoi. En cas d'échec ou de plafond atteint, les modèles intégrés prennent le relais.</p>
          <SecretField name="anthropic_api_key" label="Clé API Claude (Anthropic)" placeholder="sk-ant-…" help={<>platform.claude.com → créez un compte → Billing : ajoutez des crédits (paiement à l'usage, distinct d'un abonnement Claude.ai) → API Keys → Create Key.</>} />
          <div className="grid-2">
            <Field label="Modèle">
              <select className="input" value={ai.model} onChange={(x) => run(async () => { await patchSetting(ctx.db, 'ai', { model: x.target.value as typeof ai.model }); await reloadSettings(); })}>
                {Object.entries(CLAUDE_PRICES).map(([k, p]) => <option key={k} value={k}>{p.label} — {p.input} $ / {p.output} $ par million de jetons</option>)}
              </select>
            </Field>
            <Field label="Plafond mensuel (dollars)" help="Estimation d'après les prix publics ; l'IA s'arrête au plafond.">
              <input className="input" type="number" min={0} max={500} style={{ width: 140 }} defaultValue={ai.monthly_budget_usd} onBlur={(x) => run(async () => { await patchSetting(ctx.db, 'ai', { monthly_budget_usd: Math.max(0, Number(x.target.value) || 0) }); await reloadSettings(); })} />
            </Field>
          </div>
          {usage && <div><div className="small">Ce mois-ci : <b>{usage.claudeUsd.toFixed(2)} $</b> sur {ai.monthly_budget_usd} $ ({usage.claudeCalls} rédaction(s))</div><Progress value={ai.monthly_budget_usd ? (usage.claudeUsd / ai.monthly_budget_usd) * 100 : 0} /></div>}
          <div className="small muted">Ordre de grandeur : quelques centimes de dollar par prospect avec Claude Opus 5.5 ; nettement moins avec Sonnet ou Haiku.</div>
        </div>
      </Card>
    </div>
  );
}

/** Diagnostic SPF / DKIM / DMARC du domaine d'envoi (requêtes DNS locales). */
function DomainDiagCard({ defaultDomain, ionos }: { defaultDomain: string; ionos: boolean }) {
  const { ctx, run } = useApp();
  const [domain, setDomain] = useState(defaultDomain);
  const [items, setItems] = useState<DiagItem[] | null>(null);
  const tone = (l: DiagItem['level']) => (l === 'ok' ? 'success' : l === 'warn' ? 'warning' : 'danger');
  const score = items ? items.filter((i) => i.level === 'ok').length : 0;
  return (
    <Card title={<span className="row"><CheckCircle2 size={17} /> Diagnostic d'envoi : éviter les spams</span>}>
      <div className="col" style={{ gap: 10 }}>
        <p className="small muted" style={{ margin: 0 }}>Vérifie que votre domaine est correctement déclaré (SPF, DKIM, DMARC) : sans ces réglages, vos emails arrivent souvent en spam. Lecture des enregistrements DNS publics, rien n'est modifié.</p>
        <div className="row" style={{ gap: 8 }}>
          <input className="input" value={domain} onChange={(x) => setDomain(x.target.value)} placeholder="signal-digital.fr" style={{ maxWidth: 280 }} />
          <Button onClick={() => run(async () => { setItems(await diagnoseDomain(ctx, domain, { provider: ionos ? 'ionos' : 'autre' })); return true; })}>Lancer le diagnostic</Button>
        </div>
        {items && (
          <div className="col" style={{ gap: 8 }}>
            <div><b>{score}/{items.length}</b> points corrects</div>
            {items.map((i) => (
              <div key={i.key} className="col" style={{ gap: 2 }}>
                <div className="row" style={{ gap: 8, alignItems: 'center' }}><Badge tone={tone(i.level)}>{i.level === 'ok' ? 'OK' : i.level === 'warn' ? 'À améliorer' : 'À corriger'}</Badge><b>{i.label}</b></div>
                <div className="small">{i.advice}</div>
                {i.found && <div className="small muted" style={{ wordBreak: 'break-all' }}>Trouvé : {i.found}</div>}
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}

/** Lecture des réponses (IMAP, lecture seule). */
function InboxCard() {
  const { settings, ctx, run, reloadSettings, toast } = useApp();
  const e = settings.email;
  const [host, setHost] = useState(e.imap_host);
  const [port, setPort] = useState(e.imap_port);
  const { data: st } = useData((c) => inboxStatus(c), [e.imap_enabled]);
  const save = (patch: Partial<typeof e>) => run(async () => { await patchSetting(ctx.db, 'email', patch); await reloadSettings(); return true; }, 'Enregistré');
  return (
    <Card title={<span className="row"><Mail size={17} /> Lecture des réponses des prospects</span>}>
      <div className="col" style={{ gap: 10 }}>
        <Switch checked={e.imap_enabled} onChange={(v) => save({ imap_enabled: v })} label={<b>Lire ma boîte de réception pour repérer les réponses des prospects</b>} />
        <p className="small muted" style={{ margin: 0 }}>
          Lecture seule (rien n'est supprimé ni marqué comme lu), toutes les 15 minutes, avec le même identifiant et mot de passe que l'envoi.
          Seuls les messages venant d'un prospect que vous avez contacté sont retenus (extrait court) : STOP appliqués aussitôt, relances suspendues dès qu'un prospect répond, adresses invalides signalées.
        </p>
        <div className="grid-3">
          <Field label="Serveur de réception (IMAP)"><input className="input" value={host} onChange={(x) => setHost(x.target.value.trim())} placeholder="imap.ionos.fr" /></Field>
          <Field label="Port"><input className="input" type="number" value={port} onChange={(x) => setPort(Number(x.target.value) || 993)} /></Field>
          <Field label=" "><Button onClick={() => save({ imap_host: host, imap_port: port })}>Enregistrer</Button></Field>
        </div>
        <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <Button icon={Mail} disabled={!st?.ready} onClick={() => run(async () => { const r = await syncInbox(ctx); toast(`Connexion réussie : ${r.checked} email(s) lus, ${r.matched} de prospects.`, 'success'); return true; })}>Vérifier maintenant</Button>
          <span className="small muted">{st?.ready ? (st.last ? `Dernière vérification : ${formatDateTime(st.last)}` : 'Jamais vérifiée') : st?.reason}</span>
        </div>
      </div>
    </Card>
  );
}

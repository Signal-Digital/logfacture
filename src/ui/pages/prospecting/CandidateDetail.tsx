/** Fiche d'un prospect détecté : identité, site, audit, score, messages et décision. */
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Ban, FileDown, Building2, CalendarCheck, ExternalLink, RefreshCw, Search, ThumbsDown, ThumbsUp, Undo2, UserPlus, X } from 'lucide-react';
import { useApp, useData } from '../../core/app';
import { Alert, Badge, Button, Card, Empty, Field, Loading, Modal, PageHead, Progress } from '../../components/ui';
import { DateTimeInput } from '../../components/inputs';
import {
  CANDIDATE_STATUS, REPLY_LABELS, analyseCandidate, candidateDetail, confirmCandidateEmail, confirmCandidateSite, confirmNoSite, generateDrafts, promoteCandidate, recordReply, rejectCandidate,
  missingContacts, restoreCandidate, setCandidateWebsite, updateCandidateContact, type ReplyKind,
} from '@/domain/prospecting/candidates';
import { CONFIDENCE_LABELS, FINDINGS, type FindingConfidence } from '@/domain/prospecting/audit';
import { renderAuditPdf } from '@/domain/prospecting/auditReport';
import { addOptout } from '@/domain/prospecting/compliance';
import { displayName } from '@/domain/prospecting/sirene';
import { HEADCOUNT_RANGES } from '@/domain/settings';
import { formatDate } from '@/lib/format';
import { scoreV2Of } from '@/domain/prospecting/scoringV2';
import { segmentLabel } from '@/domain/prospecting/segments';
import { ScoreV2Detail } from './CampaignsTab';
import { MeetingCard } from './ConversionUi';
import { DraftCard, EmailStatusBadge, ScoreBadge, SiteBadge, linkedinSearchUrl, useRunner } from './agentUi';

const CONF_TONE: Record<FindingConfidence, string> = { confirme: 'success', probable: 'info', non_confirme: 'neutral' };

const SEV_TONE: Record<string, string> = { critique: 'danger', important: 'warning', mineur: 'info', info: 'neutral' };
const SEV_LABEL: Record<string, string> = { critique: 'Critique', important: 'Important', mineur: 'Mineur', info: 'Info' };

export function CandidateDetailPage() {
  const id = Number(useParams().id);
  const nav = useNavigate();
  const { ctx, run, confirm, platform, toast } = useApp();
  const runner = useRunner();
  const { data, loading } = useData((c) => candidateDetail(c.db, id), [id]);
  const [contactEdit, setContactEdit] = useState(false);
  const [rdvOpen, setRdvOpen] = useState(false);
  if (loading && !data) return <Loading />;
  if (!data) return <Empty icon={Building2} title="Prospect introuvable" action={<Button onClick={() => nav('/agent?onglet=prospects')}>Retour</Button>} />;
  const c = data.candidate;
  const extraObj = (() => { try { return JSON.parse(c.extra ?? '{}') ?? {}; } catch { return {}; } })();
  const siteHow: string = typeof extraObj.website_how === 'string' ? extraObj.website_how : '';
  const rejectedEmails: string[] = Array.isArray(extraObj.rejected_emails) ? extraObj.rejected_emails : [];
  const googleCheck = (() => { try { return (JSON.parse(c.extra ?? '{}')?.google_check ?? null) as { at: string; ok: boolean; note: string } | null; } catch { return null; } })();
  const name = displayName(c);
  const inCrm = !!c.company_id;
  const exec = data.executives[0];
  const canNet = platform.kind === 'tauri' && data.settings.enabled;
  const missing = c.status === 'analyse' && (c.score ?? 0) >= data.settings.min_score ? missingContacts(data.settings, c) : [];

  const promote = async (attachTo?: number) => {
    const companyId = await run(() => promoteCandidate(ctx, id, { attachTo }), attachTo ? 'Analyse rattachée à la fiche existante' : 'Prospect ajouté au CRM');
    if (companyId && !attachTo && !data.drafts.some((d) => d.status !== 'annule')) await run(() => generateDrafts(ctx.db, id, { ctx }));
  };
  const reply = async (kind: ReplyKind) => {
    if (kind === 'rdv') return setRdvOpen(true);
    const ok = await confirm({
      title: REPLY_LABELS[kind],
      message: kind === 'stop' ? "L'entreprise est ajoutée à la liste d'opposition : elle ne sera plus jamais sollicitée. Les relances prévues sont annulées et la fiche passe à « Perdu »." : kind === 'pas_interesse' ? 'Les relances prévues sont annulées et la fiche du CRM passe à « Perdu » (pas de besoin actuellement).' : 'Les relances prévues sont annulées. Proposez maintenant un rendez-vous ; enregistrez-le avec « Rendez-vous pris ».',
      confirmLabel: 'Confirmer',
      danger: kind === 'stop',
      input: { label: 'Note (facultatif)', multiline: true },
    });
    if (ok === false) return;
    await run(() => recordReply(ctx, id, kind, { note: ok || undefined }), 'Réponse enregistrée');
  };

  return (
    <>
      <PageHead
        breadcrumb={<><Link to="/agent">Agent de prospection</Link> › <Link to="/agent?onglet=prospects">Prospects détectés</Link></>}
        title={<span className="row" style={{ gap: 12 }}>{name} <ScoreBadge score={c.score} large /></span>}
        subtitle={<>{[c.naf_label, c.city, c.legal_form].filter(Boolean).join(' · ')} — <Badge tone={CANDIDATE_STATUS[c.status].tone} plain>{CANDIDATE_STATUS[c.status].label}</Badge>{c.outcome ? <> · <b>{REPLY_LABELS[c.outcome as ReplyKind]}</b></> : null}</>}
        actions={
          <>
            {canNet && !inCrm && c.status !== 'oppose' && <Button icon={RefreshCw} disabled={runner.running} onClick={async () => { const r = await run(() => analyseCandidate(ctx, id, { pagespeed: true })); if (r) toast(r.google ? `Analyse mise à jour — ${r.google}` : 'Analyse mise à jour', r.google && /erreur|refus|invalide|activée|restreinte|facturation|quota/i.test(r.google) ? 'error' : 'success'); }}>Relancer l'analyse</Button>}
            {c.status === 'ecarte' && <Button icon={Undo2} onClick={() => run(() => restoreCandidate(ctx.db, id))}>Remettre dans la liste</Button>}
            {!inCrm && c.status !== 'ecarte' && c.status !== 'oppose' && <Button icon={X} onClick={async () => { const r = await confirm({ title: 'Écarter ce prospect', message: 'Il ne sera plus proposé (vous pourrez le remettre dans la liste).', confirmLabel: 'Écarter', input: { label: 'Motif (facultatif)' } }); if (r !== false) await run(() => rejectCandidate(ctx.db, id, r), 'Prospect écarté'); }}>Écarter</Button>}
            {!inCrm && c.status !== 'oppose' && <Button variant="primary" icon={UserPlus} onClick={() => promote()}>Valider et ajouter au CRM</Button>}
            {inCrm && <Button variant="primary" icon={Building2} onClick={() => nav(`/entreprises/${c.company_id}`)}>Ouvrir la fiche CRM</Button>}
          </>
        }
      />
      {missing.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <Alert tone="info" title="Fiche incomplète : pas encore proposée">
            Score suffisant, mais {missing.join(' et ')} manquant. Complétez la fiche avec « Modifier » (par exemple depuis Google Maps) : elle passera alors dans « À valider ».
          </Alert>
        </div>
      )}
      {!inCrm && data.duplicates.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <Alert tone="warning" title="Fiche(s) similaire(s) dans votre CRM">
            Pour éviter un doublon, vous pouvez rattacher l'analyse à la fiche existante (elle n'est pas modifiée : une note est ajoutée).
            <div className="col" style={{ gap: 6, marginTop: 8 }}>
              {data.duplicates.map((d) => (
                <div key={d.company.id} className="row">
                  <Link to={`/entreprises/${d.company.id}`} className="strong">{d.company.name}</Link>
                  <span className="small muted grow">{d.reasons.join(', ')}</span>
                  <Button size="sm" onClick={() => promote(d.company.id)}>Rattacher à cette fiche</Button>
                </div>
              ))}
            </div>
          </Alert>
        </div>
      )}
      <div className="grid-3" style={{ alignItems: 'start' }}>
        <div className="col" style={{ gap: 16 }}>
          <Card title="Entreprise">
            <div className="col small" style={{ gap: 6, margin: 0 }}>
              <div><span className="muted">Raison sociale : </span>{c.name}</div>
              {c.enseigne && <div><span className="muted">Enseigne : </span>{c.enseigne}</div>}
              <div><span className="muted">SIREN : </span>{c.siren} {c.source_ref && <a href="#" onClick={(e) => { e.preventDefault(); platform.openUrl(c.source_ref!); }}>annuaire <ExternalLink size={11} /></a>}</div>
              <div><span className="muted">Activité : </span>{c.naf_label} ({c.naf_code})</div>
              <div><span className="muted">Effectif : </span>{HEADCOUNT_RANGES.find((h) => h.code === c.headcount_range)?.label ?? 'non renseigné'}</div>
              <div><span className="muted">Création : </span>{formatDate(c.created_on)}</div>
              <div><span className="muted">Adresse : </span>{c.address}</div>
              {data.executives.length > 0 && <div><span className="muted">Dirigeant(s) : </span>{data.executives.map((e) => `${e.first_name} ${e.last_name}${e.role ? ` (${e.role})` : ''}`).join(', ')}</div>}
              <div className="tiny muted">Source : {c.source}, détectée le {formatDate(c.found_at)}{c.purge_after ? ` — conservée jusqu'au ${formatDate(c.purge_after)} si non convertie` : ''}</div>
            </div>
          </Card>
          <Card title="Site et coordonnées" actions={<Button size="sm" variant="ghost" onClick={() => setContactEdit(true)}>Modifier</Button>}>
            <div className="col small" style={{ gap: 6 }}>
              {!c.email && !c.phone && (
                <Alert tone="info">Aucun email ni téléphone public trouvé automatiquement (l'annuaire officiel n'en publie pas). Ouvrez <b>Google Maps</b> : la fiche de l'entreprise affiche souvent son téléphone et son site. Collez-les avec « Modifier » : les messages (email, appel) sont alors préparés automatiquement.</Alert>
              )}
              <div><span className="muted">Site : </span>{c.website ? <a href="#" onClick={(e) => { e.preventDefault(); platform.openUrl(c.website!); }}>{c.website}</a> : 'aucun retenu'}</div>
              <div><SiteBadge c={c} /></div>
              {siteHow && <div className="tiny muted">{siteHow}</div>}
              {c.status !== 'oppose' && (
                <div className="row wrap" style={{ gap: 6 }}>
                  {c.website && c.site_state !== 'confirme' && (
                    <Button size="sm" onClick={async () => { const ok = await confirm({ title: 'Confirmer le site', message: `Avez-vous ouvert ${c.website} et vérifié qu'il s'agit bien du site de ${name} (et pas d'un homonyme) ?`, confirmLabel: "Oui, c'est son site" }); if (ok) await run(() => confirmCandidateSite(ctx.db, id), 'Site confirmé — relancez l’analyse pour mettre l’audit à jour'); }}>Confirmer le site</Button>
                  )}
                  {(!c.website || ['non_trouve', 'parking', 'inaccessible'].includes(c.site_state ?? '')) && !c.no_site_confirmed_at && c.site_state && c.site_state !== 'confirme' && c.site_state !== 'probable' && (
                    <Button size="sm" onClick={async () => { const ok = await confirm({ title: "Confirmer l'absence de site", message: `Avez-vous vérifié (Google, Google Maps, réseaux sociaux) que ${name} n'a pas de site Internet ? Les messages pourront alors le mentionner.`, confirmLabel: "Oui, pas de site" }); if (ok) await run(() => confirmNoSite(ctx.db, id), 'Absence de site confirmée'); }}>Confirmer l'absence de site</Button>
                  )}
                </div>
              )}
              <div><span className="muted">Email : </span>{c.email ?? '—'} {c.email && <EmailStatusBadge status={c.email_status} />}
                {c.email && !['confirmee', 'manuelle'].includes(c.email_status ?? '') && c.status !== 'oppose' && (
                  <> <Button size="sm" variant="ghost" onClick={async () => { const ok = await confirm({ title: "Confirmer l'adresse", message: `Avez-vous vérifié que ${c.email} appartient bien à ${name} (et pas à un prestataire, une agence ou un homonyme) ?`, confirmLabel: 'Oui, adresse vérifiée' }); if (ok) await run(() => confirmCandidateEmail(ctx.db, id), 'Adresse confirmée'); }}>Confirmer l'adresse</Button></>
                )}
              </div>
              {rejectedEmails.length > 0 && <div className="tiny muted">Adresse(s) écartée(s), d'un autre domaine que le site (prestataire probable) : {rejectedEmails.join(', ')}</div>}
              <div><span className="muted">Téléphone : </span>{c.phone ?? '—'}</div>
              {googleCheck && <div className={googleCheck.ok ? '' : 'muted'}><span className="muted">Fiche Google : </span>{googleCheck.note.replace(/^Google : /, '')} <span className="tiny muted">({formatDate(googleCheck.at)})</span></div>}
              <div><span className="muted">LinkedIn : </span>{c.linkedin_url ? <a href="#" onClick={(e) => { e.preventDefault(); platform.openUrl(c.linkedin_url!); }}>profil</a> : '—'}</div>
              <div className="row wrap" style={{ marginTop: 6 }}>
                <Button size="sm" icon={Search} onClick={() => platform.openUrl(`https://www.google.com/maps/search/${encodeURIComponent(`${name} ${c.postal_code ?? ''} ${c.city ?? ''}`.trim())}`)}>Chercher sur Google Maps</Button>
                <Button size="sm" icon={Search} onClick={() => platform.openUrl(`https://www.google.com/search?q=${encodeURIComponent(`${name} ${c.city ?? ''}`)}`)}>Chercher sur Google</Button>
                <Button size="sm" icon={Search} onClick={() => platform.openUrl(linkedinSearchUrl(exec, name))}>{exec ? 'Chercher le dirigeant sur LinkedIn' : "Chercher l'entreprise sur LinkedIn"}</Button>
              </div>
              <div className="tiny muted">Recherches ouvertes dans votre navigateur, par vous : l'agent ne consulte jamais LinkedIn.</div>
            </div>
          </Card>
          {data.score && (
            <Card title="Détail du score (V1)">
              <div className="col" style={{ gap: 10 }}>
                {data.score.parts.map((p) => (
                  <div key={p.key}>
                    <div className="row small"><span className="strong grow">{p.label}</span><span>{p.points} / {p.max}</span></div>
                    <Progress value={(p.points / p.max) * 100} />
                    <div className="tiny muted">{p.reasons.slice(0, 4).join(' · ')}</div>
                  </div>
                ))}
                <div className="small"><b>{data.score.summary}</b></div>
              </div>
            </Card>
          )}
        </div>
        <div className="col span-2" style={{ gap: 16 }}>
          {(c.outcome === 'rdv' || c.outcome === 'interesse' || !!c.last_contact_at) && c.status !== 'oppose' && <MeetingCard candidateId={c.id} />}
          {scoreV2Of(c) && (
            <Card title={`Score commercial${c.segment ? ` — ${segmentLabel(c.segment)}` : ''}${c.family === 'partenaire' ? ' (partenaire)' : ''}`}>
              <ScoreV2Detail v2={scoreV2Of(c)!} />
              {c.family === 'partenaire' && <div className="small muted" style={{ marginTop: 8 }}>Partenaire : son site n'est pas audité pour lui vendre une refonte ; seuls des indices de collaboration sont relevés.</div>}
            </Card>
          )}
          <Card title={`Audit du site${data.audit?.data?.cms ? ` — ${data.audit.data.cms}` : ''}`} actions={data.audit && <Button size="sm" icon={FileDown} onClick={() => run(async () => { const r = await renderAuditPdf(ctx, id); const path = await platform.saveFile(r.filename, r.bytes, { label: 'PDF', extensions: ['pdf'] }); return path ? true : undefined; }, 'Audit enregistré')}>Audit offert (PDF)</Button>}>
            {!data.audit ? <div className="muted">Pas encore analysé.</div> : (
              <div className="col" style={{ gap: 8 }}>
                {data.audit.data?.pagespeed && (
                  <div className="row wrap small" style={{ gap: 16 }}>
                    <span>PageSpeed mobile : <b>{data.audit.data.pagespeed.performance ?? '—'}</b>/100</span>
                    <span>SEO : <b>{data.audit.data.pagespeed.seo ?? '—'}</b>/100</span>
                    <span>Accessibilité : <b>{data.audit.data.pagespeed.accessibility ?? '—'}</b>/100</span>
                    {data.audit.data.pagespeed.lcp_ms != null && <span>Affichage principal : {(data.audit.data.pagespeed.lcp_ms / 1000).toFixed(1)} s</span>}
                  </div>
                )}
                {data.audit.data?.pagespeed_error && <div className="tiny muted">PageSpeed non mesuré : {data.audit.data.pagespeed_error}</div>}
                {data.audit.data?.partial && <Alert tone="warning"><b>Audit partiel</b> : {data.audit.data.partial}. Les constats sur le contenu ne sont pas confirmés et ne seront pas utilisés dans les messages.</Alert>}
                {c.site_state && c.site_state !== 'confirme' && data.audit.findings.length > 0 && <div className="tiny muted">Site non confirmé : aucun constat n'est utilisé dans les messages tant que le site n'est pas confirmé.</div>}
                {data.audit.findings.length === 0 && <div className="muted">Aucun problème détecté.</div>}
                {data.audit.findings.map((f, i) => (
                  <div key={i} className="row top" style={{ gap: 10 }}>
                    <Badge tone={SEV_TONE[f.severity]} plain>{SEV_LABEL[f.severity]}</Badge>
                    <div className="grow">
                      <div className="strong small">{f.message}{f.evidence ? <span className="muted"> — {f.evidence}</span> : null}</div>
                      <div className="tiny muted">{FINDINGS[f.code]?.pitch ? `Pour le client : « ${FINDINGS[f.code].pitch} »` : ''}</div>
                    </div>
                    <span className="col tiny muted" style={{ whiteSpace: 'nowrap', alignItems: 'flex-end', gap: 2 }}>
                      {f.confidence ? <Badge tone={CONF_TONE[f.confidence]} plain>{CONFIDENCE_LABELS[f.confidence]}</Badge> : <span title="Constat antérieur à la vérification : relancez l'analyse.">non daté</span>}
                      <span>{f.service}</span>
                      {f.observed_at && <span title={f.url ?? ''}>{formatDate(f.observed_at)}</span>}
                    </span>
                  </div>
                ))}
                {data.audit.data && <div className="tiny muted">Pages analysées : {data.audit.data.pages.map((p) => new URL(p.url).pathname).join(', ')} · réponse {data.audit.data.response_ms} ms · {data.audit.data.word_count} mots</div>}
              </div>
            )}
          </Card>
          {inCrm && (
            <Card title="Réponse du prospect">
              <div className="row wrap">
                <Button icon={ThumbsUp} onClick={() => reply('interesse')}>Intéressé</Button>
                <Button variant="accent" icon={CalendarCheck} onClick={() => reply('rdv')}>Rendez-vous pris</Button>
                <Button icon={ThumbsDown} onClick={() => reply('pas_interesse')}>Pas intéressé</Button>
                <Button variant="danger" icon={Ban} onClick={() => reply('stop')}>STOP (ne plus contacter)</Button>
              </div>
              <div className="small muted" style={{ marginTop: 8 }}>Toute réponse annule les relances prévues. Un rendez-vous réservé via votre lien est aussi détecté automatiquement si l'adresse iCal de votre agenda est renseignée.</div>
            </Card>
          )}
          <Card title="Messages" actions={c.status !== 'oppose' && <Button size="sm" icon={RefreshCw} onClick={() => run(() => generateDrafts(ctx.db, id, { replace: true, ctx, onAiSkip: (w) => toast(`IA non utilisée : ${w}`, 'info') }), 'Messages régénérés')}>{data.drafts.length ? 'Régénérer' : 'Préparer les messages'}</Button>}>
            {!data.drafts.length ? <div className="muted">Aucun message préparé.</div> : (
              <div className="col" style={{ gap: 12 }}>
                {data.drafts.map((d) => <DraftCard key={d.id} draft={d} candidateId={id} candidateName={name} inCrm={inCrm} linkedinUrl={c.linkedin_url} linkedinSearch={linkedinSearchUrl(exec, name)} />)}
              </div>
            )}
          </Card>
          {c.status !== 'oppose' && (
            <div className="row">
              <span className="grow" />
              <Button size="sm" variant="ghost" icon={Ban} onClick={async () => {
                const ok = await confirm({ title: "Ajouter à la liste d'opposition", message: `${name} (SIREN ${c.siren}) ne sera plus jamais proposé ni contacté.`, confirmLabel: 'Ajouter', danger: true });
                if (ok && c.siren) await run(() => addOptout(ctx.db, 'siren', c.siren!, 'Demande du prospect'), 'Opposition enregistrée');
              }}>Opposition (ne plus jamais contacter)</Button>
            </div>
          )}
        </div>
      </div>
      {contactEdit && <ContactModal id={id} initial={{ website: c.website ?? '', email: c.email ?? '', phone: c.phone ?? '', linkedin: c.linkedin_url ?? '' }} onClose={() => setContactEdit(false)} />}
      {rdvOpen && <RdvModal onClose={() => setRdvOpen(false)} onSave={async (at, note) => { const ok = await run(async () => { await recordReply(ctx, id, 'rdv', { rdvAt: at, note }); return true; }, 'Rendez-vous enregistré dans le CRM'); if (ok) setRdvOpen(false); }} />}
    </>
  );
}

function ContactModal({ id, initial, onClose }: { id: number; initial: { website: string; email: string; phone: string; linkedin: string }; onClose: () => void }) {
  const { ctx, run } = useApp();
  const [v, setV] = useState(initial);
  return (
    <Modal title="Site et coordonnées" onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" onClick={async () => {
      const ok = await run(async () => {
        if (v.website !== initial.website) await setCandidateWebsite(ctx.db, id, v.website);
        await updateCandidateContact(ctx.db, id, { email: v.email, phone: v.phone, linkedin_url: v.linkedin });
        // Nouveaux moyens de contact : les messages non envoyés sont rédigés à nouveau (email, script d'appel).
        if (v.email !== initial.email || v.phone !== initial.phone || v.linkedin !== initial.linkedin) await generateDrafts(ctx.db, id, { replace: true });
        return true;
      }, 'Coordonnées enregistrées');
      if (ok) onClose();
    }}>Enregistrer</Button></>}>
      <div className="col">
        <Field label="Site Internet" help="Après modification du site, relancez l'analyse."><input className="input" value={v.website} onChange={(e) => setV({ ...v, website: e.target.value })} placeholder="https://www.entreprise.fr" /></Field>
        <Field label="Email professionnel"><input className="input" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></Field>
        <Field label="Téléphone"><input className="input" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} /></Field>
        <Field label="Profil LinkedIn du dirigeant" help="Collez l'adresse du profil trouvé vous-même."><input className="input" value={v.linkedin} onChange={(e) => setV({ ...v, linkedin: e.target.value })} placeholder="https://www.linkedin.com/in/…" /></Field>
      </div>
    </Modal>
  );
}

function RdvModal({ onClose, onSave }: { onClose: () => void; onSave: (at: string, note: string) => void }) {
  const [at, setAt] = useState<string | null>(null);
  const [note, setNote] = useState('');
  return (
    <Modal title="Rendez-vous pris" onClose={onClose} footer={<><Button onClick={onClose}>Annuler</Button><Button variant="primary" disabled={!at} onClick={() => at && onSave(at, note)}>Enregistrer</Button></>}>
      <div className="col">
        <Field label="Date et heure" required><DateTimeInput value={at} onChange={setAt} /></Field>
        <Field label="Note"><textarea className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Visio Google Meet, besoin : refonte + SEO local…" /></Field>
        <div className="small muted">Le rendez-vous est ajouté aux activités de la fiche, le statut passe à « RDV / audit » et les relances sont annulées.</div>
      </div>
    </Modal>
  );
}

/**
 * Éditeur de support (lot 5) : miniatures, scène, inspecteur du bloc, notes
 * privées, import et export PDF, contrôle hors ligne, versions présentées,
 * lancement de la présentation (deux écrans ou un écran sécurisé).
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, FileDown, FileUp, History, Lock, Play, Plus, Sparkles, Trash2, WifiOff } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, Dialog, EmptyState, IconButton, Menu, MenuItem, QueryView } from '../../../ds/components';
import {
  ACCENTS, BLOCK_LABEL, BLOCK_TYPES, EVIDENCE_LABEL, addImageSlides, addSlide, buildPublicDeck, deleteSlide, duplicateSlide, getDeck, listProjections, listVersions,
  moveSlide, offlineCheck, presenterNotes, saveAsset, updateDeck, updateSlide, type BlockData, type BlockType, type Evidence, type PublicSlide, type Slide,
 incompleteSlides, prefillSessionDeck } from '@/domain/v2/deck';
import { deckPdf, presenterSheetPdf } from '@/pdf/deck';
import { safeFileName } from '@/lib/files';
import { SlideView } from './SlideView';
import { SUGGESTABLE, applySuggestion, suggestSlide, type SuggestResult } from '@/domain/v2/deckSuggest';
import { captureProtectionStatus, defaultMode, screenCount, setCaptureProtectionStatus, type CaptureStatus } from './channel';

export function DeckEditor({ deckId, sessionId, back }: { deckId: number; sessionId?: number | null; back: string }) {
  const { ctx, run, platform, toast, confirm } = useApp();
  const navigate = useNavigate();
  const q = useQ('opportunites', ['deck', deckId], async (c) => {
    const d = await getDeck(c.db, deckId);
    if (!d) throw new Error('Support introuvable.');
    const pub = await buildPublicDeck(c, deckId);
    return { ...d, pub, incomplete: await incompleteSlides(c.db, deckId) };
  });
  const [sel, setSel] = useState<number | null>(null);
  const [showVersions, setShowVersions] = useState(false);
  const [showProtection, setShowProtection] = useState(false);
  const [screens, setScreens] = useState(1);
  useEffect(() => { void screenCount().then(setScreens); }, []);
  const reload = () => q.reload();

  const slides = q.data?.slides ?? [];
  const current = slides.find((s) => s.id === sel) ?? slides[0];
  const pubById = useMemo(() => new Map((q.data?.pub.slideIds ?? []).map((id, i) => [id, q.data!.pub.deck.slides[i]])), [q.data]);

  const mutate = async (fn: () => Promise<unknown>, msg?: string) => { await run(async () => { await fn(); return true; }, msg); reload(); };

  const present = async (mode: 'deux_ecrans' | 'un_ecran') => {
    const inc = q.data?.incomplete ?? [];
    if (inc.length && !(await confirm({
      title: `${inc.length} diapositive${inc.length > 1 ? 's' : ''} incomplète${inc.length > 1 ? 's' : ''}`,
      message: <><p>Elles seraient montrées telles quelles au prospect :</p><ul>{inc.map((x) => <li key={x.slide_id}>{x.position + 1}. {x.title} — {x.issues.join(', ')}</li>)}</ul><p>Complétez-les ou masquez-les (bouton « Masquer les diapositives incomplètes ») avant de présenter.</p></>,
      confirmLabel: 'Présenter quand même',
    }))) return;
    const p = new URLSearchParams({ mode, retour: back });
    if (sessionId) p.set('session', String(sessionId));
    navigate(`/projeter/${deckId}?${p}`);
  };

  const exportPdf = () => run(async () => {
    const pub = await buildPublicDeck(ctx, deckId);
    const bytes = await deckPdf(pub.deck);
    const path = await platform.saveFile(`${safeFileName(pub.deck.title)}.pdf`, bytes, { label: 'PDF', extensions: ['pdf'] });
    return path ? true : undefined;
  }, 'Support exporté en PDF (sans les notes)');

  const exportSheet = () => run(async () => {
    const pub = await buildPublicDeck(ctx, deckId);
    const bytes = await presenterSheetPdf(pub.deck, await presenterNotes(ctx.db, pub.slideIds));
    const path = await platform.saveFile(`${safeFileName(pub.deck.title)} - fiche présentateur.pdf`, bytes, { label: 'PDF', extensions: ['pdf'] });
    return path ? true : undefined;
  }, 'Fiche présentateur exportée (document personnel)');

  const importPdf = () => run(async () => {
    const f = await platform.pickFile({ title: 'Importer un PDF', extensions: ['pdf'], label: 'PDF' });
    if (!f) return undefined;
    const pages = await renderPdfPages(f.bytes);
    const n = await addImageSlides(ctx, deckId, pages, f.name.replace(/\.pdf$/i, ''));
    reload();
    return `${n} page${n > 1 ? 's' : ''} importée${n > 1 ? 's' : ''}`;
  }, undefined).then((r) => { if (typeof r === 'string') toast(r, 'success'); });

  const check = () => run(async () => {
    const r = await offlineCheck(ctx, deckId);
    toast(r.ok ? 'Prêt hors ligne : toutes les images sont locales, aucune ressource distante.' : 'Contrôle hors ligne : à corriger', r.ok ? 'success' : 'error', r.problems);
    return true;
  });

  return (
    <QueryView q={q}>
      {(d) => (
        <>
          <div className="v-row" style={{ gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
            <label className="v-sr" htmlFor="deck-title">Titre du support</label>
            <input id="deck-title" className="v-input" style={{ maxWidth: 360, fontWeight: 600 }} defaultValue={d.deck.title} key={d.deck.title}
              onBlur={(e) => e.target.value !== d.deck.title && void mutate(() => updateDeck(ctx.db, deckId, { title: e.target.value }))} />
            <span className="v-faint v-sm">{d.pub.deck.slides.length} diapositive{d.pub.deck.slides.length > 1 ? 's' : ''} présentée{d.pub.deck.slides.length > 1 ? 's' : ''}{d.pub.excluded.length ? ` · ${d.pub.excluded.length} exclue${d.pub.excluded.length > 1 ? 's' : ''}` : ''}</span>
            <span className="v-sp" />
            <Button size="sm" variant="ghost" icon={<History size={14} aria-hidden="true" />} onClick={() => setShowVersions(true)}>Versions présentées</Button>
            <Button size="sm" variant="ghost" icon={<WifiOff size={14} aria-hidden="true" />} onClick={check}>Contrôle hors ligne</Button>
            <Button size="sm" variant="ghost" icon={<FileUp size={14} aria-hidden="true" />} onClick={importPdf}>Importer un PDF</Button>
            <DropMenu label="Exporter" button={<><FileDown size={14} aria-hidden="true" /> Exporter</>}
              items={[['Support PDF (sans les notes)', exportPdf], ['Fiche présentateur PDF (avec notes)', exportSheet]]} />
            <Button size="sm" variant="primary" icon={<Play size={14} aria-hidden="true" />} disabled={!d.pub.deck.slides.length}
              onClick={() => present(defaultMode(screens))}>
              Présenter{defaultMode(screens) === 'deux_ecrans' ? ' (deux écrans)' : ' (un écran sécurisé)'}
            </Button>
            <DropMenu label="Choisir le mode de présentation" button={<>Mode…</>}
              items={[['Deux écrans : fenêtre publique + présentateur', () => present('deux_ecrans')], ['Un écran sécurisé : aucune note affichée', () => present('un_ecran')], ['Protection contre la capture…', () => setShowProtection(true)]]} />
          </div>
          {screens < 2 && <p className="v-sm v-faint" style={{ marginTop: -4 }}>Un seul écran détecté : le mode un écran sécurisé est proposé par défaut.</p>}
          {screens >= 2 && captureProtectionStatus() === 'inoperante' && <p className="v-sm v-faint" style={{ marginTop: -4 }}>Protection contre la capture inopérante sur cet ordinateur : le mode un écran sécurisé est proposé par défaut.</p>}
          {showProtection && <ProtectionDialog onClose={() => setShowProtection(false)} />}
          {sessionId && (
            <div className="v-row v-sm" style={{ gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
              <Button size="sm" variant="ghost" onClick={() => void run(async () => { const n = await prefillSessionDeck(ctx.db, deckId, sessionId); reload(); return n ? `${n} diapositive${n > 1 ? 's' : ''} complétée${n > 1 ? 's' : ''} avec la découverte et l’offre` : 'Aucun champ générique à compléter avec les informations disponibles'; }, undefined).then((m) => { if (typeof m === 'string') toast(m, 'success'); })}>
                Reprendre la découverte et l’offre
              </Button>
              <span className="v-faint">Remplit seulement les champs encore génériques, sans rien inventer.</span>
            </div>
          )}
          {d.incomplete.length > 0 && (
            <div className="v-banner warn" role="status">
              <span>{d.incomplete.length} diapositive{d.incomplete.length > 1 ? 's' : ''} incomplète{d.incomplete.length > 1 ? 's' : ''} : {d.incomplete.map((x) => `${x.position + 1}. ${x.title} (${x.issues.join(', ')})`).join(' ; ')}.</span>
              <Button size="sm" onClick={() => void mutate(async () => { for (const x of d.incomplete) await updateSlide(ctx.db, x.slide_id, { hidden: true }); }, 'Diapositives incomplètes masquées (réaffichables à tout moment)')}>Masquer les diapositives incomplètes</Button>
            </div>
          )}

          {slides.length === 0 ? (
            <EmptyState title="Support vide" action={<AddSlideMenu onAdd={(t) => void mutate(() => addSlide(ctx.db, deckId, t))} />}>Ajoutez un bloc ou importez un PDF.</EmptyState>
          ) : (
            <div className="ed-grid">
              <nav className="ed-thumbs" aria-label="Diapositives">
                {slides.map((s, i) => {
                  const pub = pubById.get(s.id);
                  const ex = d.pub.excluded.find((e) => e.slide_id === s.id);
                  return (
                    <button key={s.id} type="button" className={`ed-thumb ${ex ? 'hidden-s' : ''}`} aria-current={current?.id === s.id} onClick={() => setSel(s.id)}>
                      <span className="n" aria-hidden="true">{i + 1}</span>
                      <span className="v-sr">Diapositive {i + 1} : {s.data.title || BLOCK_LABEL[s.layout]}</span>
                      <span aria-hidden="true">{pub ? <SlideView slide={pub} index={i} total={slides.length} footer="" accent={d.pub.deck.accent} mini /> : <Placeholder s={s} />}</span>
                      <span className="l">{BLOCK_LABEL[s.layout]}{ex ? ` · exclue (${ex.reason})` : ''}</span>
                    </button>
                  );
                })}
                <AddSlideMenu onAdd={(t) => void mutate(async () => { const nid = await addSlide(ctx.db, deckId, t, current?.position); setSel(nid); })} />
              </nav>
              {current && (
                <>
                  <section className="ed-stage" aria-label="Aperçu de la diapositive">
                    {pubById.get(current.id)
                      ? <SlideView slide={pubById.get(current.id)!} index={slides.indexOf(current)} total={slides.length} footer={d.pub.deck.footer} accent={d.pub.deck.accent} />
                      : <Placeholder s={current} />}
                    <div className="v-row v-sm v-faint" style={{ gap: 6 }}>
                      <span>Diapositive {slides.indexOf(current) + 1} sur {slides.length} · {BLOCK_LABEL[current.layout]}</span>
                      <span className="v-sp" />
                      <IconButton label="Monter" disabled={current.position === 0} onClick={() => void mutate(() => moveSlide(ctx.db, current.id, slides.indexOf(current) - 1))}><ArrowUp size={14} aria-hidden="true" /></IconButton>
                      <IconButton label="Descendre" disabled={slides.indexOf(current) === slides.length - 1} onClick={() => void mutate(() => moveSlide(ctx.db, current.id, slides.indexOf(current) + 1))}><ArrowDown size={14} aria-hidden="true" /></IconButton>
                      <IconButton label="Dupliquer" onClick={() => void mutate(async () => setSel(await duplicateSlide(ctx.db, current.id)))}><Copy size={14} aria-hidden="true" /></IconButton>
                      <IconButton label={current.hidden ? 'Afficher dans la présentation' : 'Masquer dans la présentation'} onClick={() => void mutate(() => updateSlide(ctx.db, current.id, { hidden: !current.hidden }))}>
                        {current.hidden ? <Eye size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />}
                      </IconButton>
                      <IconButton label="Supprimer la diapositive" onClick={() => void mutate(async () => { await deleteSlide(ctx.db, current.id); setSel(null); })}><Trash2 size={14} aria-hidden="true" /></IconButton>
                    </div>
                  </section>
                  <aside className="ed-insp" aria-label="Inspecteur">
                    <Inspector key={current.id} slide={current} canSuggest={!!d.deck.session_id} onSave={(patch) => void mutate(() => updateSlide(ctx.db, current.id, patch))} onReload={reload} />
                    <div className="v-field">
                      <label htmlFor="deck-accent">Couleur d’accent</label>
                      <select id="deck-accent" className="v-input" value={d.deck.accent ?? 'turquoise'} onChange={(e) => void mutate(() => updateDeck(ctx.db, deckId, { accent: e.target.value }))}>
                        {ACCENTS.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
                      </select>
                    </div>
                  </aside>
                </>
              )}
            </div>
          )}
          {showVersions && <VersionsDialog deckId={deckId} onClose={() => setShowVersions(false)} />}
        </>
      )}
    </QueryView>
  );
}

function DropMenu({ label, button, items }: { label: string; button: ReactNode; items: [string, () => unknown][] }) {
  return (
    <div className="ed-menu-l">
      <Menu label={label} trigger={(p) => <button type="button" className="v-btn v-btn-secondary v-btn-sm" {...p}>{button}</button>}>
        {(close) => items.map(([l, fn]) => <MenuItem key={l} onSelect={() => { close(); void fn(); }}>{l}</MenuItem>)}
      </Menu>
    </div>
  );
}

function Placeholder({ s }: { s: Slide }) {
  return <div className="pv-slide" style={{ opacity: 0.5 }}><div className="pv-in pv-wait">{BLOCK_LABEL[s.layout]} · exclue de la présentation</div></div>;
}

function AddSlideMenu({ onAdd }: { onAdd: (t: BlockType) => void }) {
  return (
    <DropMenu label="Ajouter un bloc" button={<><Plus size={14} aria-hidden="true" /> Ajouter un bloc</>}
      items={BLOCK_TYPES.map((b) => [b.label, () => onAdd(b.type)] as [string, () => void])} />
  );
}

/** Champs du bloc : enregistrés à la sortie du champ (pas de bouton « Enregistrer » à oublier). */
function Inspector({ slide, onSave, canSuggest, onReload }: { slide: Slide; onSave: (p: { data?: BlockData; notes?: string }) => void; canSuggest: boolean; onReload: () => void }) {
  const [d, setD] = useState<BlockData>(slide.data);
  const [notes, setNotes] = useState(slide.notes);
  const commit = (next = d) => { if (JSON.stringify(next) !== JSON.stringify(slide.data)) onSave({ data: next }); };
  const set = <K extends keyof BlockData>(k: K, v: BlockData[K]) => setD((x) => ({ ...x, [k]: v }));
  const id = (k: string) => `f-${slide.id}-${k}`;
  const txt = (k: 'kicker' | 'title' | 'subtitle' | 'quote' | 'author' | 'caption' | 'note', label: string, rows = 1) => (
    <div className="v-field">
      <label htmlFor={id(k)}>{label}</label>
      {rows > 1
        ? <textarea id={id(k)} className="v-input" rows={rows} value={d[k] ?? ''} onChange={(e) => set(k, e.target.value)} onBlur={() => commit()} />
        : <input id={id(k)} className="v-input" value={d[k] ?? ''} onChange={(e) => set(k, e.target.value)} onBlur={() => commit()} />}
    </div>
  );
  const lines = (label: string, value: string[], put: (v: string[]) => void) => (
    <div className="v-field">
      <label htmlFor={id(label)}>{label} <span className="v-faint">(une ligne par point)</span></label>
      <textarea id={id(label)} className="v-input" rows={5} value={value.join('\n')} onChange={(e) => put(e.target.value.split('\n'))} onBlur={() => commit()} />
    </div>
  );
  const t = slide.layout;
  return (
    <>
      <h3 className="v-h3" style={{ margin: 0 }}>{BLOCK_LABEL[t]}</h3>
      {t !== 'citation' && t !== 'image' && txt('kicker', 'Surtitre')}
      {t !== 'citation' && txt('title', 'Titre', 2)}
      {t === 'couverture' && txt('subtitle', 'Sous-titre')}
      {t === 'texte' && (
        <div className="v-field"><label htmlFor={id('body')}>Texte</label>
          <textarea id={id('body')} className="v-input" rows={7} value={d.body ?? ''} onChange={(e) => set('body', e.target.value)} onBlur={() => commit()} /></div>
      )}
      {(t === 'liste' || t === 'contact') && lines('Points', d.items ?? [], (v) => set('items', v))}
      {t === 'citation' && <>{txt('quote', 'Citation', 3)}{txt('author', 'Auteur')}</>}
      {t === 'diagnostic' && (d.findings ?? []).map((f, i) => (
        <fieldset key={i} className="v-field" style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 8 }}>
          <legend className="v-sm">Constat {i + 1}</legend>
          <label className="v-sr" htmlFor={id(`ft${i}`)}>Titre du constat {i + 1}</label>
          <input id={id(`ft${i}`)} className="v-input" value={f.title} onChange={(e) => set('findings', d.findings!.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} onBlur={() => commit()} />
          <label className="v-sr" htmlFor={id(`fx${i}`)}>Texte du constat {i + 1}</label>
          <textarea id={id(`fx${i}`)} className="v-input" rows={2} value={f.text} onChange={(e) => set('findings', d.findings!.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} onBlur={() => commit()} />
          <label className="v-sm" htmlFor={id(`fe${i}`)}>Niveau de preuve</label>
          <select id={id(`fe${i}`)} className="v-input" value={f.evidence} onChange={(e) => { const n = { ...d, findings: d.findings!.map((x, j) => (j === i ? { ...x, evidence: e.target.value as Evidence } : x)) }; setD(n); commit(n); }}>
            {(Object.keys(EVIDENCE_LABEL) as Evidence[]).map((k) => <option key={k} value={k}>{EVIDENCE_LABEL[k]}</option>)}
          </select>
        </fieldset>
      ))}
      {t === 'etapes' && lines('Étapes (titre : texte)', (d.steps ?? []).map((s) => (s.text ? `${s.title} : ${s.text}` : s.title)), (v) => set('steps', v.map((l) => { const [a, ...b] = l.split(' : '); return { title: a, text: b.join(' : ') }; })))}
      {t === 'chiffres' && lines('Chiffres (valeur : libellé)', (d.figures ?? []).map((g) => `${g.value} : ${g.label}`), (v) => set('figures', v.map((l) => { const [a, ...b] = l.split(' : '); return { value: a, label: b.join(' : ') }; }).slice(0, 4)))}
      {t === 'tarifs' && <>
        {lines('Montants (libellé : montant : détail)', (d.prices ?? []).map((p) => [p.label, p.amount, p.detail].filter((x, i) => i < 2 || x).join(' : ')), (v) => set('prices', v.map((l) => { const [a, b = '', ...c] = l.split(' : '); return { label: a, amount: b, detail: c.join(' : ') }; })))}
        {txt('note', 'Mention (TVA, validité…)')}
      </>}
      {t === 'deux_colonnes' && <>
        {lines('Colonne gauche (1re ligne = titre)', [d.left?.title ?? '', ...(d.left?.items ?? [])], (v) => set('left', { title: v[0] ?? '', items: v.slice(1) }))}
        {lines('Colonne droite (1re ligne = titre)', [d.right?.title ?? '', ...(d.right?.items ?? [])], (v) => set('right', { title: v[0] ?? '', items: v.slice(1) }))}
      </>}
      {t === 'realisations' && <p className="v-sm v-muted">Contenu tiré de Paramètres › Entreprise › Réalisations vérifiées : seules les réalisations vérifiées (avec preuve) et publiables sont montrées. Sans elles, cette diapositive est exclue automatiquement.</p>}
      {t === 'image' && <ImageField d={d} onChange={(n) => { setD(n); commit(n); }} />}
      {t === 'image' && txt('caption', 'Légende')}
      {SUGGESTABLE.includes(t) && <SuggestPanel slide={slide} enabled={canSuggest} onAccepted={(n) => { setD(n); onReload(); }} />}
      <div className="v-field">
        <label htmlFor={id('notes')}><Lock size={12} aria-hidden="true" /> Notes privées</label>
        <textarea id={id('notes')} className="v-input" rows={5} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== slide.notes && onSave({ notes })} />
        <span className="v-help">Jamais envoyées à la fenêtre publique, ni en mode un écran, ni dans le PDF du support.</span>
      </div>
    </>
  );
}

function ImageField({ d, onChange }: { d: BlockData; onChange: (d: BlockData) => void }) {
  const { platform, ctx, run } = useApp();
  return (
    <div className="v-field">
      <span className="v-sm">Image {d.asset ? <span className="v-faint">· enregistrée dans le dossier local</span> : <span className="v-faint">· aucune</span>}</span>
      <Button size="sm" onClick={() => run(async () => {
        const f = await platform.pickFile({ title: 'Choisir une image', extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg'], label: 'Image' });
        if (!f) return undefined;
        const ext = f.name.split('.').pop()!.toLowerCase();
        const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'svg' ? 'image/svg+xml' : 'image/jpeg';
        onChange({ ...d, asset: await saveAsset(ctx, f.bytes, mime), title: d.title || f.name });
        return true;
      })}>Importer depuis le disque…</Button>
      <span className="v-help">Le fichier est copié dans le dossier local de Signal Desk : il s’affiche hors ligne.</span>
    </div>
  );
}

function VersionsDialog({ deckId, onClose }: { deckId: number; onClose: () => void }) {
  const q = useQ('opportunites', ['deck-versions', deckId], async (c) => ({ versions: await listVersions(c.db, deckId), projections: await listProjections(c.db, { deckId }) }));
  return (
    <Dialog title="Versions présentées" onClose={onClose}>
      <QueryView q={q}>
        {(d) => d.versions.length === 0 ? <p className="v-muted">Ce support n’a pas encore été présenté. La première projection enregistre une version figée (contenu et empreinte SHA-256).</p> : (
          <table className="v-tbl compact" aria-label="Versions présentées">
            <thead><tr><th scope="col">Version</th><th scope="col">Figée le</th><th scope="col">Empreinte</th><th scope="col" className="v-num">Projections</th></tr></thead>
            <tbody>{d.versions.map((v) => (
              <tr key={v.id}><td>v{v.version}</td><td>{new Date(v.created_at).toLocaleString('fr-FR')}</td><td className="v-num" title={v.sha256}>{v.sha256.slice(0, 4)}…{v.sha256.slice(-4)}</td><td className="v-num">{v.projections}</td></tr>
            ))}</tbody>
          </table>
        )}
      </QueryView>
    </Dialog>
  );
}

/** Import PDF : chaque page est rendue localement en image (aucun envoi). */
async function renderPdfPages(bytes: Uint8Array): Promise<{ bytes: Uint8Array; mime: string }[]> {
  const { pdfjs } = await import('../../../components/PdfViewer');
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const out: { bytes: Uint8Array; mime: string }[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const base = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: Math.min(3, 1600 / base.width) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    await page.render({ canvasContext: canvas.getContext('2d')!, viewport: vp, canvas } as never).promise;
    const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Rendu de page impossible'))), 'image/jpeg', 0.88));
    out.push({ bytes: new Uint8Array(await blob.arrayBuffer()), mime: 'image/jpeg' });
  }
  return out;
}

export type { PublicSlide };

/** Suggestion IA (AC-SS-07) : marquée « suggestion », sources affichées, validateur, acceptation explicite. */
function SuggestPanel({ slide, enabled, onAccepted }: { slide: Slide; enabled: boolean; onAccepted: (d: BlockData) => void }) {
  const { ctx, run, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<SuggestResult | null>(null);
  if (!enabled) return <p className="v-sm v-muted">Suggestions IA : disponibles sur le support d’un rendez-vous (Sales Studio), à partir des faits enregistrés.</p>;
  const ask = async () => {
    setBusy(true);
    try {
      const r = await suggestSlide(ctx, slide.id);
      if (r.skipped) toast(`Aucune suggestion : ${r.skipped}. Le support reste modifiable à la main.`, 'info');
      setRes(r.suggestion ? r : null);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
    } finally { setBusy(false); }
  };
  const factOf = (fid: string) => res?.facts.find((f) => f.id === fid);
  return (
    <div className="ed-sugg">
      {!res && <Button size="sm" icon={<Sparkles size={14} aria-hidden="true" />} disabled={busy} onClick={ask}>{busy ? 'Suggestion en cours…' : 'Proposer une suggestion IA'}</Button>}
      {res?.suggestion && (
        <section className="ed-sugg-box" aria-label="Suggestion de l’IA">
          <p className="v-row" style={{ gap: 6, margin: 0 }}><span className="v-pill warn">Suggestion</span><span className="v-sm v-muted">non intégrée tant que vous ne l’acceptez pas</span></p>
          <p style={{ margin: '6px 0 2px', fontWeight: 600 }}>{res.suggestion.title}</p>
          {res.suggestion.body && <p className="v-sm" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{res.suggestion.body}</p>}
          {!!res.suggestion.items?.length && <ul className="v-sm" style={{ margin: 0, paddingLeft: 18 }}>{res.suggestion.items.map((x, i) => <li key={i}>{x}</li>)}</ul>}
          <h4 className="v-sm" style={{ margin: '8px 0 2px' }}>Sources</h4>
          <ul className="v-sm v-muted" aria-label="Sources de la suggestion" style={{ margin: 0, paddingLeft: 18 }}>
            {res.suggestion.sources.map((sid) => { const f = factOf(sid); return <li key={sid}>{sid} — {f ? `${f.text} (${f.source})` : 'source inexistante'}</li>; })}
          </ul>
          {res.errors.length > 0
            ? <div role="alert" className="v-sm" style={{ marginTop: 6 }}><b>Refusée par le validateur :</b><ul style={{ margin: 0, paddingLeft: 18 }}>{res.errors.map((e) => <li key={e}>{e}</li>)}</ul></div>
            : <p className="v-sm" style={{ margin: '6px 0 0' }}>Validateur : aucun problème détecté.</p>}
          <div className="v-row" style={{ gap: 6, marginTop: 8 }}>
            <Button size="sm" variant="primary" disabled={res.errors.length > 0} onClick={() => void run(async () => {
              const data = await applySuggestion(ctx, slide.id, res.suggestion!, res.facts);
              onAccepted(data); setRes(null); return true;
            }, 'Suggestion intégrée à la diapositive')}>Accepter la suggestion</Button>
            <Button size="sm" onClick={() => setRes(null)}>Ignorer</Button>
          </div>
        </section>
      )}
    </div>
  );
}

/** Constat manuel de la protection contre la capture sur cet ordinateur (AC-SS-35, AC-SS-40). */
function ProtectionDialog({ onClose }: { onClose: () => void }) {
  const { toast } = useApp();
  const [v, setV] = useState<CaptureStatus>(captureProtectionStatus());
  const opts: [CaptureStatus, string][] = [
    ['non_verifiee', 'Non vérifiée (par défaut)'],
    ['verifiee', 'Vérifiée : la fenêtre présentateur n’apparaît pas chez le participant'],
    ['inoperante', 'Inopérante : la fenêtre présentateur apparaît chez le participant'],
  ];
  return (
    <Dialog title="Protection contre la capture" onClose={onClose} footer={<>
      <Button onClick={onClose}>Annuler</Button>
      <Button variant="primary" onClick={() => { setCaptureProtectionStatus(v); toast('Constat enregistré pour cet ordinateur', 'success'); onClose(); }}>Enregistrer le constat</Button>
    </>}>
      <p className="v-sm">Signal Desk demande au système de masquer la fenêtre présentateur des captures et des partages d’écran. Son efficacité dépend du système et de l’outil de visio : elle reste « non vérifiée » tant que vous ne l’avez pas constatée.</p>
      <ol className="v-sm">
        <li>Lancez une présentation en mode deux écrans.</li>
        <li>Dans Google Meet, Teams ou Zoom, partagez l’écran entier avec un second appareil.</li>
        <li>Regardez sur le second appareil si la fenêtre présentateur (notes, minuteur) est visible.</li>
      </ol>
      <fieldset className="v-field" style={{ border: 0, padding: 0 }}>
        <legend className="v-sm" style={{ fontWeight: 600 }}>Constat sur cet ordinateur</legend>
        {opts.map(([k, l]) => (
          <label key={k} className="v-row v-sm" style={{ gap: 6 }}><input type="radio" name="prot" checked={v === k} onChange={() => setV(k)} /> {l}</label>
        ))}
      </fieldset>
      <p className="v-sm v-muted">Si elle est inopérante, le mode un écran sécurisé devient le mode par défaut et le mode deux écrans affiche un avertissement bloquant.</p>
    </Dialog>
  );
}

/**
 * Supports de présentation (lot 5) : modèles réutilisables, éditeur, étape
 * « Présentation » du Sales Studio, réalisations vérifiées.
 */
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Copy, Plus, Presentation } from 'lucide-react';
import { useApp, useQ } from '../../../core/app';
import { Button, EmptyState, PageHeader, QueryView } from '../../../ds/components';
import {
  archiveDeck, createDeck, deckForSession, ensureDefaultTemplate, listDecks, templateVars,
  prefillSessionDeck } from '@/domain/v2/deck';
import { DeckEditor } from './DeckEditor';

export function DecksPage() {
  const { ctx, run } = useApp();
  const navigate = useNavigate();
  const q = useQ('opportunites', ['decks'], async (c) => { await ensureDefaultTemplate(c.db); return listDecks(c.db, 'modele'); });
  return (
    <>
      <PageHeader title="Supports de présentation" sub="Modèles réutilisables · copiés et personnalisés pour chaque rendez-vous dans le Sales Studio"
        actions={<Button variant="primary" icon={<Plus size={14} aria-hidden="true" />} onClick={() => run(async () => {
          const id = await createDeck(ctx.db, { title: 'Nouveau modèle' });
          navigate(`/opportunites/presentations/${id}`);
          return true;
        })}>Nouveau modèle</Button>} />
      <QueryView q={q}>
        {(rows) => (
          <table className="v-tbl" aria-label="Modèles de présentation">
            <thead><tr><th scope="col">Modèle</th><th scope="col" className="v-num">Diapositives</th><th scope="col" className="v-num">Projections</th><th scope="col">Modifié</th><th scope="col"><span className="v-sr">Actions</span></th></tr></thead>
            <tbody>{rows.map((d) => (
              <tr key={d.id}>
                <td className="v-main-c"><Link to={`/opportunites/presentations/${d.id}`}>{d.title}</Link></td>
                <td className="v-num">{d.slides}</td><td className="v-num">{d.projections}</td>
                <td>{new Date(d.updated_at).toLocaleDateString('fr-FR')}</td>
                <td className="v-right">
                  <Button size="sm" variant="ghost" icon={<Copy size={14} aria-hidden="true" />} onClick={() => run(async () => {
                    const id = await createDeck(ctx.db, { title: `${d.title} (copie)`, from_deck_id: d.id });
                    navigate(`/opportunites/presentations/${id}`);
                    return true;
                  })}>Dupliquer</Button>
                  <Button size="sm" variant="ghost" onClick={() => run(async () => { await archiveDeck(ctx.db, d.id); q.reload(); return true; }, 'Modèle archivé (son historique est conservé)')}>Archiver</Button>
                </td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </QueryView>
    </>
  );
}

export function DeckPage() {
  const { id } = useParams();
  const deckId = Number(id);
  return (
    <>
      <PageHeader title="Éditeur de support" sub="Les modifications sont enregistrées à la sortie de chaque champ · la version présentée est figée à la projection" />
      <DeckEditor deckId={deckId} back={`/opportunites/presentations/${deckId}`} />
    </>
  );
}

/** Étape « Présentation » du Sales Studio : support de la session, copié d'un modèle et personnalisé. */
export function StudioPresentation({ sessionId, prospect, back }: { sessionId: number; prospect: { name: string; city?: string | null }; back: string }) {
  const { ctx, run } = useApp();
  const q = useQ('opportunites', ['session-deck', sessionId], async (c) => {
    await ensureDefaultTemplate(c.db);
    return { deck: await deckForSession(c.db, sessionId), templates: await listDecks(c.db, 'modele') };
  });
  return (
    <QueryView q={q}>
      {(d) => d.deck ? <DeckEditor deckId={d.deck.id} sessionId={sessionId} back={back} /> : (
        <EmptyState title="Aucun support pour ce rendez-vous" icon={<Presentation className="v-i" aria-hidden="true" />}>
          <p>Choisissez un modèle : il est copié et personnalisé pour {prospect.name} (nom, ville, date). Le modèle d’origine n’est pas modifié.</p>
          <div className="v-row" style={{ gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
            {d.templates.map((t) => (
              <Button key={t.id} variant="primary" onClick={() => run(async () => {
                const deckId = await createDeck(ctx.db, { title: `${t.title} — ${prospect.name}`, kind: 'session', session_id: sessionId, from_deck_id: t.id, vars: await templateVars(ctx.db, prospect) });
                await prefillSessionDeck(ctx.db, deckId, sessionId);
                q.reload();
                return true;
              }, 'Support préparé')}>Partir de « {t.title} »</Button>
            ))}
          </div>
        </EmptyState>
      )}
    </QueryView>
  );
}


import { useState } from 'react';
import { useApp, useQ } from '../../../core/app';
import { Button, Dialog, QueryView } from '../../../ds/components';
import { deleteReference, listReferences, saveReference, type VerifiedReference } from '@/domain/v2/deck';

/** Paramètres › Entreprise : réalisations vérifiées (seules sources de la diapositive « Réalisations »). */
export function ReferencesCard() {
  const { ctx, run, confirm } = useApp();
  const q = useQ('parametres', ['references'], (c) => listReferences(c.db));
  const [edit, setEdit] = useState<Partial<VerifiedReference> & { verified?: boolean } | null>(null);
  return (
    <section className="v-set-card" aria-labelledby="refs-h">
      <div className="v-sec-h"><h2 id="refs-h">Réalisations vérifiées</h2><span className="v-sp" /><Button size="sm" onClick={() => setEdit({ client_name: '', publishable: 0 })}>Ajouter</Button></div>
      <p className="v-sm v-muted">Seules les réalisations marquées vérifiées (avec une preuve : adresse du site, accord écrit…) <b>et</b> publiables (accord du client) apparaissent dans une présentation. Aucune autre référence n’est jamais montrée.</p>
      <QueryView q={q} empty={(r) => (r.length ? null : <p className="v-sm v-faint">Aucune réalisation enregistrée : la diapositive « Réalisations vérifiées » est exclue des présentations.</p>)}>
        {(rows) => (
          <table className="v-tbl compact" aria-label="Réalisations">
            <thead><tr><th scope="col">Client</th><th scope="col">Statut</th><th scope="col"><span className="v-sr">Actions</span></th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}>
                <td className="v-main-c">{r.client_name}<span className="v-sub">{r.sector}</span></td>
                <td>{r.verified_at ? (r.publishable ? 'Vérifiée · publiable' : 'Vérifiée · non publiable') : 'Non vérifiée'}</td>
                <td className="v-right">
                  <Button size="sm" variant="ghost" onClick={() => setEdit({ ...r, verified: !!r.verified_at })}>Modifier</Button>
                  <Button size="sm" variant="ghost" onClick={async () => {
                    if (await confirm({ title: 'Supprimer cette réalisation ?', message: 'Elle ne sera plus proposée dans les présentations futures. Les versions déjà présentées restent inchangées.', confirmLabel: 'Supprimer', danger: true }))
                      await run(async () => { await deleteReference(ctx.db, r.id); q.reload(); return true; }, 'Réalisation supprimée');
                  }}>Supprimer</Button>
                </td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </QueryView>
      {edit && (
        <Dialog title={edit.id ? 'Modifier la réalisation' : 'Nouvelle réalisation'} onClose={() => setEdit(null)}
          footer={<><Button onClick={() => setEdit(null)}>Annuler</Button><Button variant="primary" onClick={() => run(async () => {
            await saveReference(ctx.db, { id: edit.id, client_name: edit.client_name ?? '', sector: edit.sector ?? '', description: edit.description ?? '', url: edit.url ?? '', result: edit.result ?? '', proof: edit.proof ?? '', publishable: !!edit.publishable, verified: !!edit.verified });
            setEdit(null); q.reload(); return true;
          }, 'Réalisation enregistrée')}>Enregistrer</Button></>}>
          {([['client_name', 'Client'], ['sector', 'Secteur'], ['description', 'Ce qui a été réalisé'], ['result', 'Résultat constaté'], ['url', 'Adresse du site'], ['proof', 'Preuve (adresse, accord écrit du…)']] as const).map(([k, l]) => (
            <div className="v-field" key={k}>
              <label htmlFor={`ref-${k}`}>{l}</label>
              <input id={`ref-${k}`} className="v-input" value={(edit[k] as string) ?? ''} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} />
            </div>
          ))}
          <label className="v-row v-sm" style={{ gap: 6 }}><input type="checkbox" checked={!!edit.verified} onChange={(e) => setEdit({ ...edit, verified: e.target.checked })} />Réalisation vérifiée (preuve obligatoire)</label>
          <label className="v-row v-sm" style={{ gap: 6 }}><input type="checkbox" checked={!!edit.publishable} onChange={(e) => setEdit({ ...edit, publishable: e.target.checked ? 1 : 0 })} />Le client accepte qu’elle soit montrée</label>
        </Dialog>
      )}
    </section>
  );
}

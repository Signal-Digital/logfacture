/** Paramètres › Diagnostics : chargement des données de démonstration (développement uniquement). */
import { useApp } from '../../core/app';
import { Button } from '../../ds/components';
import { loadDemoData } from '@/domain/v2/demo';

export function DemoDataCard() {
  const { platform, ctx, run, confirm } = useApp();
  const allowed = platform.kind === 'browser' || platform.info.channel === 'developpement';
  if (!allowed) return null;
  const load = async () => {
    const ok = await confirm({
      title: 'Charger les données de démonstration ?',
      message: 'Entreprises, devis, factures et pistes entièrement fictifs, avec des adresses en .invalid (jamais livrables). Refusé si la base contient déjà des données.',
      confirmLabel: 'Charger',
    });
    if (!ok) return;
    await run(async () => loadDemoData(ctx.db, { allowed }), 'Données de démonstration chargées', {
      invalidate: ['accueil', 'objectifs', 'prospection', 'messagerie', 'opportunites', 'clients', 'projets', 'facturation', 'finances', 'parametres'],
    });
  };
  return (
    <section className="card" aria-labelledby="demo-h" style={{ marginBottom: 16 }}>
      <h2 id="demo-h" className="v-h-card">Données de démonstration</h2>
      <p className="v-sm v-muted">Disponible uniquement dans la version de développement et la démonstration navigateur. Aucune donnée réelle, aucun envoi possible.</p>
      <Button onClick={load}>Charger les données de démonstration</Button>
    </section>
  );
}

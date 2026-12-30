/**
 * Distribution des emails de prospection : seuil d'échecs (fenêtre, dénominateur,
 * échantillon minimal), suspension automatique, adresses exclues ou en quarantaine
 * (levée d'une quarantaine par vous, avec un motif) et statistiques par moteur,
 * campagne et mois.
 */
import { useApp, useQ } from '../../../core/app';
import { Button, Pill, QueryView } from '../../../ds/components';
import { SUPPRESSION_LABELS, SUSPENSION_RULES, failureWindow, lastAutoSuspension, listSuppressions, releaseQuarantine } from '@/domain/prospecting/addressSafety';
import { ENGINE_LABELS, deliveryStats } from '@/domain/prospecting/deliveryStats';
import { getSetting } from '@/domain/settings';

const pct = (x: number) => `${(x * 100).toFixed(1).replace('.', ',')} %`;
const fr = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');

export function DeliverabilityCard() {
  const { ctx, run, confirm } = useApp();
  const q = useQ('parametres', ['distribution'], async (c) => ({
    window: await failureWindow(c.db),
    auto: await lastAutoSuspension(c.db),
    paused: (await getSetting(c.db, 'prospecting')).sending_paused,
    list: await listSuppressions(c.db),
    stats: await deliveryStats(c.db),
  }));
  const R = SUSPENSION_RULES;
  const release = async (id: number, email: string) => {
    const reason = await confirm({
      title: 'Lever la quarantaine ?',
      message: `Ne levez la quarantaine de ${email} que si vous avez vérifié l’adresse exacte auprès de l’entreprise. Un nouvel échec la remettra en quarantaine.`,
      confirmLabel: 'Lever la quarantaine',
      input: { label: 'Comment avez-vous vérifié cette adresse ?', placeholder: 'Ex. confirmée par téléphone avec le gérant', required: true },
    });
    if (typeof reason === 'string') await run(() => releaseQuarantine(ctx.db, id, reason), 'Quarantaine levée', { invalidate: ['parametres', 'prospection'] });
  };
  return (
    <section className="card" aria-labelledby="dist-h" style={{ marginBottom: 16 }} data-testid="distribution-card">
      <h2 id="dist-h" className="v-h-card">Distribution des emails : seuil, exclusions, statistiques</h2>
      <QueryView q={q}>
        {(d) => (
          <div className="v-stack" style={{ gap: 14 }}>
            {d.auto && d.paused && (
              <p className="v-sm" role="alert" style={{ margin: 0 }}>
                <Pill tone="err">Suspension automatique</Pill> le {fr(d.auto.at)} : {d.auto.reason}. Aucune reprise automatique : vérifiez la cause avant de lever la suspension ci-dessus.
              </p>
            )}
            <div className="v-sm">
              <b>Règle de suspension automatique</b>
              <ul style={{ margin: '4px 0 0 18px' }}>
                <li>Fenêtre : {R.windowDays} derniers jours, à partir de votre dernière reprise manuelle au plus tôt.</li>
                <li>Dénominateur : adresses distinctes ayant reçu un premier email dans la fenêtre ; une adresse en échec n’est comptée qu’une fois.</li>
                <li>À partir de {R.minSample} destinataires : suspension au-delà de 3 % d’échecs définitifs, ou de 5 % d’échecs définitifs ou incertains.</li>
                <li>En dessous de {R.minSample} destinataires (petits volumes) : suspension dès {R.smallSampleMaxDefinitive} échecs définitifs, ou {R.smallSampleMaxFailures} échecs définitifs ou incertains.</li>
                <li>Refus de type blocage (filtrage, réputation, authentification) : suspension immédiate.</li>
                <li>Les avis de retard et les accusés de lecture ne sont jamais comptés.</li>
              </ul>
            </div>
            <p className="v-sm" style={{ margin: 0 }} data-testid="distribution-window">
              Depuis le {fr(d.window.since)} : {d.window.sent} destinataire{d.window.sent > 1 ? 's' : ''}, {d.window.definitive} échec{d.window.definitive > 1 ? 's' : ''} définitif{d.window.definitive > 1 ? 's' : ''} ({pct(d.window.definitiveRate)}), {d.window.uncertain} incertain{d.window.uncertain > 1 ? 's' : ''}, {d.window.blockages} blocage{d.window.blockages > 1 ? 's' : ''}
              {d.window.smallSample ? ' — petit volume, seuils préventifs appliqués' : ''}.{' '}
              {d.window.breach ? <Pill tone="err">Seuil dépassé</Pill> : <Pill tone="ok">Sous le seuil</Pill>}
            </p>
            <div>
              <b className="v-sm">Adresses bloquées ({d.list.length})</b>
              {d.list.length === 0 ? <p className="v-sm v-faint" style={{ margin: '4px 0 0' }}>Aucune adresse exclue ni en quarantaine.</p> : (
                <table className="v-tbl compact" aria-label="Adresses exclues ou en quarantaine" style={{ marginTop: 6 }}>
                  <thead><tr><th>Adresse</th><th>Statut</th><th>Motif</th><th>Code</th><th>Depuis</th><th /></tr></thead>
                  <tbody>
                    {d.list.map((s) => (
                      <tr key={s.id}>
                        <td>{s.email}</td>
                        <td><Pill tone={s.status === 'exclue' ? 'err' : 'warn'}>{SUPPRESSION_LABELS[s.status]}</Pill></td>
                        <td className="v-sm">{s.reason}</td>
                        <td className="v-sm">{s.smtp_status ?? '—'}</td>
                        <td className="v-sm">{fr(s.updated_at)}</td>
                        <td>{s.status === 'quarantaine' && <Button size="sm" onClick={() => release(s.id, s.email)}>Lever la quarantaine</Button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="v-sm v-faint" style={{ margin: '4px 0 0' }}>Une adresse exclue (échec définitif prouvé) ne peut plus recevoir aucun email. Rien n’est supprimé : l’historique reste consultable.</p>
            </div>
            <div>
              <b className="v-sm">Statistiques par moteur, campagne et mois</b>
              {d.stats.length === 0 ? <p className="v-sm v-faint" style={{ margin: '4px 0 0' }}>Aucun premier email envoyé.</p> : (
                <table className="v-tbl compact" aria-label="Statistiques de distribution" style={{ marginTop: 6 }}>
                  <thead><tr><th>Mois</th><th>Moteur</th><th>Campagne</th><th>Destinataires</th><th>Définitifs</th><th>Incertains</th><th>Blocages</th><th>Taux d’échec</th><th>Réponses</th><th>Positives</th></tr></thead>
                  <tbody>
                    {d.stats.map((r) => (
                      <tr key={`${r.month}|${r.engine}|${r.campaign}`}>
                        <td>{r.month.slice(5)}/{r.month.slice(0, 4)}</td>
                        <td title={ENGINE_LABELS[r.engine]}>{r.engine === 'ancien' ? 'Ancien' : 'Nouveau'}</td>
                        <td>{r.campaign}</td>
                        <td>{r.sent}</td><td>{r.definitive}</td><td>{r.uncertain}</td><td>{r.blockages}</td>
                        <td>{pct(r.failureRate)}</td><td>{r.replies}</td><td>{r.positives}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </QueryView>
    </section>
  );
}

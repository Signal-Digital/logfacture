/**
 * Courbe de tendance discrète (maquette validée, fonction spark) : la dernière
 * valeur est marquée. Le libellé décrit toutes les valeurs (lecteurs d'écran).
 */
export function Spark({ values, label }: { values: number[]; label: string }) {
  const w = 104, h = 30, n = values.length;
  if (n < 2) return null;
  const max = Math.max(...values), min = 0;
  const pts = values.map((v, i) => [2 + (i * (w - 6)) / (n - 1), h - 3 - ((v - min) / (max - min || 1)) * (h - 8)] as const);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
  const [lx, ly] = pts[n - 1];
  return (
    <svg className="v-spark" viewBox={`0 0 ${w} ${h}`} width={w} height={h} role="img" aria-label={label}>
      <path d={d} fill="none" stroke="var(--chart-2)" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={lx.toFixed(1)} cy={ly.toFixed(1)} r={2.6} fill="var(--chart-1)" />
    </svg>
  );
}

/** Donnée inconnue : « — » avec l'info-bulle « inconnu », jamais 0. */
export function Unknown({ reason }: { reason?: string }) {
  return (
    <span className="v-unknown" title={reason ? `inconnu : ${reason}` : 'inconnu'} data-unknown="">
      <span aria-hidden="true">—</span><span className="v-sr">inconnu</span>
    </span>
  );
}

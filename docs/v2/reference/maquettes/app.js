/* Signal Desk 2.0 — prototype de maquettes. Données entièrement fictives. Aucune connexion réseau, aucune base. */
const ic = (n, c = '') => `<svg class="i ${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const MAC = !/Win/.test(navigator.platform);
const MOD = MAC ? '⌘' : 'Ctrl';
const k = (s) => `<kbd>${s}</kbd>`;
const unk = (t = 'inconnu') => `<span class="unknown" title="Donnée non disponible : elle n’est pas comptée comme zéro">${t}</span>`;

const NAV = [
  { g: 'Pilotage', items: [['accueil', 'house', 'Accueil', '1'], ['objectifs', 'target', 'Objectifs', '2']] },
  { g: 'Acquisition et ventes', items: [['prospection', 'radar', 'Prospection', '3'], ['messagerie', 'inbox', 'Messagerie', '4', '4'], ['opportunites', 'kanban', 'Opportunités', '5']] },
  { g: 'Gestion', items: [['clients', 'building-2', 'Clients', '6'], ['projets', 'folder-kanban', 'Projets', '7'], ['facturation', 'receipt-text', 'Facturation', '8'], ['finances', 'landmark', 'Finances', '9']] },
];
/* ------------------------------------------------------------------ 2. Accueil */
/* ------------------------------------------------------------------ 1. Palette (coquille) */
function paletteOverlay() {
  return `<div class="overlay" role="dialog" aria-modal="true" aria-label="Palette de commandes"><div class="palette">
    <div class="palette-in">${ic('search', 'i-lg')}<input value="del" aria-label="Rechercher"><kbd>Échap</kbd></div>
    <div class="pal-g">Entreprises et pistes</div>
    <div class="pal-i sel">${ic('building-2')}Couverture Delorme<span class="faint sm">Prospect · Beaune · score 71</span>${k('↵')}</div>
    <div class="pal-i">${ic('radar')}Delorme Charpente<span class="faint sm">Piste · Pilote couvreurs</span></div>
    <div class="pal-g">Opportunités et documents</div>
    <div class="pal-i">${ic('kanban')}Refonte site + SEO local — Couverture Delorme<span class="faint sm">RDV planifié</span></div>
    <div class="pal-i">${ic('file-text')}Devis D-2026-0031<span class="faint sm">Delorme · brouillon</span></div>
    <div class="pal-g">Commandes</div>
    <div class="pal-i">${ic('plus')}Nouveau devis pour Couverture Delorme…${k(MOD + ' D')}</div>
    <div class="pal-i">${ic('inbox')}Aller à Messagerie${k(MOD + ' 4')}</div>
    <div class="pal-i">${ic('sun-moon')}Basculer le thème</div>
    <div class="pal-f"><span>${k('↑')} ${k('↓')} naviguer</span><span>${k('↵')} ouvrir</span><span>${k('Tab')} filtrer par type</span><span class="sp"></span><span>${MAC ? 'macOS' : 'Windows'} · raccourcis adaptés</span></div>
  </div></div>`;
}

/* ------------------------------------------------------------------ Prospection : en-tête commun */
/* ------------------------------------------------------------------ 4. Liste des campagnes */
function campagnes() {
  const rows = [
    ['Pilote — Couvreurs Bourgogne', 'ok', 'Active', 'Couvreurs (43.91B) · direct', "Côte-d’Or, Saône-et-Loire", 'Site artisan', '64', '41', '3', '1', '1 490 €', '0 / 10'],
    ['Pilote — Agences partenaires', 'ok', 'Active', 'Agences web · marque blanche', 'France', 'Marque blanche', '38', '29', '2', '1', unk('—'), '0 / 10'],
    ['Piscinistes 21-71', '', 'Brouillon', 'Piscines (43.22B, 47.78C)', "Côte-d’Or, Saône-et-Loire", 'Site artisan', '—', '—', '—', '—', '—', '—'],
    ['Rénovation Normandie', '', 'Terminée', 'Rénovation (41.20A, 43.39Z)', 'Orne, Calvados', 'Site artisan', '112', '86', '4', '2', '2 980 €', '—'],
  ];
  return `<div class="page">${prosHead('campagnes')}
  <div class="filters"><input class="input fsearch" placeholder="Filtrer les campagnes"><span class="fchip">Statut : <b>Toutes</b></span><span class="fchip">Offre : <b>Toutes</b></span><span class="sp"></span><span class="faint sm">Plafonds communs : 20 nouveaux contacts et 40 envois par jour</span></div>
  <table class="tbl"><thead><tr><th>Campagne</th><th>Statut</th><th>Zone</th><th>Offre</th><th class="num">Pistes</th><th class="num">Contactés</th><th class="num">Réponses +</th><th class="num">RDV qualifiés</th><th class="num">CA attribuable</th><th class="num">Aujourd’hui</th></tr></thead><tbody>
  ${rows.map((r, i) => `<tr class="click" onclick="location.hash='#/campagne'"><td class="main-c">${r[0]}<span class="sub">${r[3]}</span></td><td><span class="status"><span class="dot ${r[1]}"></span>${r[2]}</span></td><td>${r[4]}</td><td>${r[5]}</td>
    <td class="num">${r[6]}</td><td class="num">${r[7]}</td><td class="num">${r[8]}</td><td class="num">${r[9]}</td><td class="num">${r[10]}</td><td class="num">${r[11]}</td></tr>`).join('')}
  </tbody></table>
  <p class="cap faint" style="margin-top:12px">« Contactés » = premiers emails acceptés par le serveur d’envoi. La remise dans la boîte du destinataire n’est pas connue. « — » : non applicable ou inconnu, jamais zéro.</p>
</div>`;
}

/* ------------------------------------------------------------------ 5. Fiche campagne */
/* ------------------------------------------------------------------ 6 et 7. File de prospects (+ panneau) */
/* ------------------------------------------------------------------ 8. Messagerie */
/* ------------------------------------------------------------------ 9. Pipeline */
/* ------------------------------------------------------------------ 10. Fiche opportunité */
function oppHeader(tab) {
  const st = ['Contact établi', 'RDV planifié', 'Besoin qualifié', 'Offre envoyée', 'Négociation', 'Gagnée'];
  return `<div class="crumb"><a href="#/opportunites">Opportunités</a>${ic('chevron-right', 'i-sm')}<a href="#/opportunites">Pipeline</a></div>
  <div class="ph"><div><h1>Refonte site + SEO local</h1><div class="sub row"><a class="acc" href="#/clients">Couverture Delorme</a><span class="faint">·</span>Julien Delorme (gérant)<span class="faint">·</span>source : Pilote — Couvreurs Bourgogne, réponse du 28/12</div></div>
    <div class="ph-act"><button class="btn btn-ghost">${ic('ellipsis')}</button><button class="btn btn-secondary">${ic('circle-x')}Perdue</button><a class="btn btn-primary" href="#/ss-prep">${ic('presentation')}Reprendre Sales Studio</a></div></div>
  <div class="stages">${st.map((s, i) => `<div class="stg ${i < 1 ? 'done' : i === 1 ? 'cur' : ''}">${s}</div>`).join('')}</div>
  <nav class="tabs"><a href="#/opportunite" aria-selected="${tab === 'over'}">Vue d’ensemble</a><a href="#/ss-prep" aria-selected="${tab === 'ss'}">Sales Studio <span class="cnt">en cours</span></a><a aria-selected="false">Devis et documents <span class="cnt">0</span></a><a href="#/ss-historique" aria-selected="${tab === 'hist'}">Historique</a></nav>`;
}
/* ------------------------------------------------------------------ Sales Studio : barre d’étapes */
function ssBar(cur) {
  const s = [['ss-prep', 'Préparation', 'done'], ['ss-decouverte', 'Découverte', 'part'], ['ss-editeur', 'Présentation', 'done'], ['ss-offre', 'Offre', 'part'], ['ss-devis', 'Devis', ''], ['ss-conclusion', 'Conclusion', '']];
  return `<div class="ss-bar" role="navigation" aria-label="Étapes Sales Studio (accès libre)">${s.map(([r, l, st], i) => `<a class="ss-step ${st}" ${r ? `href="#/${r}"` : ''} ${r === cur ? 'aria-current="step"' : ''}><span class="n">${st === 'done' && r !== cur ? ic('check', 'i-sm') : i + 1}</span>${l}</a>`).join('')}
    <span class="ss-save">${ic('cloud-off', 'i-sm')}Enregistré localement · 14:22</span></div>`;
}

/* ------------------------------------------------------------------ 11. Préparation */
function ssPrep() {
  return `<div class="page">${oppHeader('ss')}${ssBar('ss-prep')}
  <div class="grid-2b">
    <div class="brief">
      <section><div class="sec-h"><h3>Faits vérifiés</h3><span class="meta">chaque fait cite sa source</span></div>
        <ul><li>Le domaine toitures-delorme.fr affiche une page d’attente d’hébergeur <span class="faint sm">— constaté le 27/12/2026</span></li>
          <li>Entreprise créée le 10/08/2026, dirigeant Julien Delorme <span class="faint sm">— annuaire officiel des entreprises</span></li>
          <li>Activité : travaux de couverture (43.91B), Beaune (21) <span class="faint sm">— annuaire officiel</span></li></ul></section>
      <section><div class="sec-h"><h3>Ce que le prospect a dit</h3></div>
        <ul><li>« On a pas mal de demandes par le bouche-à-oreille mais on aimerait être trouvés sur Google » <span class="faint sm">— email du 28/12</span></li></ul></section>
      <section><div class="sec-h"><h3>Audit de présence numérique</h3><a class="act btn btn-ghost btn-sm">${ic('file-text', 'i-sm')}Audit offert (PDF)</a></div>
        <div class="kv"><dt>Site</dt><dd>Page d’attente, aucun contenu <span class="tag-ev fact">Fait vérifié</span></dd><dt>Fiche Google</dt><dd>${unk('Non vérifiée')} — à demander pendant le RDV</dd><dt>Vitesse</dt><dd>${unk('Mesure indisponible')} (pas de clé PageSpeed)</dd></div></section>
      <section><div class="sec-h"><h3>Questions recommandées</h3></div>
        <ul><li>D’où viennent vos chantiers aujourd’hui, et lesquels préférez-vous ?</li><li>Avez-vous des photos de chantiers récents utilisables ?</li><li>Qui décide, et pour quand voulez-vous être visible ?</li></ul></section>
      <section><div class="sec-h"><h3>Objections probables</h3></div>
        <div class="kv"><dt>« Le bouche-à-oreille suffit »</dt><dd class="muted">Le site sert d’abord à rassurer ceux qui vous ont été recommandés et vous cherchent.</dd><dt>« C’est cher »</dt><dd class="muted">Site 1 490 € HT ; maintenance 49 €/mois facultative. Pas d’engagement sur le SEO.</dd></div></section>
    </div>
    <aside class="stack">
      <div class="panel"><div class="panel-h"><b>Présentation</b></div><div class="panel-b">
        <div class="row"><div class="slide cover" style="width:120px;flex:none"><div class="sl-in" style="padding:10px"><div class="kick" style="font-size:7px">Signal Digital</div></div></div>
          <div class="sm"><div class="strong">Couvreurs — Site vitrine v3</div><div class="muted">9 diapositives · personnalisé pour Delorme</div></div></div>
        <a class="btn btn-secondary btn-sm" href="#/ss-editeur" style="width:100%;margin-top:12px">Modifier la présentation</a></div></div>
      <div class="panel"><div class="panel-h"><b>Prêt pour le RDV</b></div><div class="panel-b check-l">
        <div class="c">${ic('circle-check', 'pos')}<span>Contenus disponibles hors connexion<br><span class="faint cap">9 diapositives · 6 images locales · aucune ressource distante</span></span></div>
        <div class="c">${ic('circle-check', 'pos')}<span>Fiche présentateur PDF exportée</span></div>
        <div class="c">${ic('circle-dashed', 'faint')}<span>Mode de présentation<br><span class="seg" style="margin-top:6px"><button aria-pressed="false">Deux écrans</button><button aria-pressed="true">Un écran sécurisé</button></span><br><span class="faint cap">Un seul écran détecté : aucune note ne sera affichée</span></span></div>
      </div></div>
    </aside>
  </div></div>`;
}

/* ------------------------------------------------------------------ 12. Découverte */
function ssDecouverte() {
  const q = (n, t, body, to) => `<div class="q"><div class="q-h"><span class="n">${n}</span><b>${t}</b>${to ? `<span class="to">${ic('corner-down-right', 'i-sm')}repris dans ${to}</span>` : ''}</div>${body}</div>`;
  const chips = (a, on) => `<div class="chips">${a.map((x) => `<span class="chip ${on.includes(x) ? 'on' : ''}">${x}</span>`).join('')}</div>`;
  return `<div class="page">${oppHeader('ss')}${ssBar('ss-decouverte')}
  <div class="grid-2b"><div>
    <div class="row" style="margin-bottom:4px"><h2>Découverte</h2><span class="faint sm">Questionnaire « Artisan — site vitrine » · 3 réponses sur 10 · personnalisable dans Paramètres</span></div>
    ${q(1, 'Activité et clientèle cible', '<input class="input" value="Couverture, zinguerie, réparations après tempête. Particuliers surtout, quelques syndics.">')}
    ${q(2, 'Présence en ligne actuelle', chips(['Aucun site', 'Page d\u2019attente', 'Site ancien', 'Fiche Google', 'Réseaux sociaux'], ['Page d\u2019attente', 'Réseaux sociaux']))}
    ${q(3, 'Origine des clients aujourd\u2019hui', '<input class="input" value="Bouche-à-oreille (80 %), panneaux de chantier.">')}
    ${q(4, 'Objectif principal', chips(['Plus d\u2019appels', 'Plus de devis', 'Image professionnelle', 'Recrutement'], []) + '<div class="cap faint" style="margin-top:6px">Reprise ici : la session s\u2019était arrêtée à cette question</div>', 'l\u2019offre')}
    ${q(5, 'Délai souhaité', chips(['Moins d\u20191 mois', '1 à 3 mois', 'Plus tard'], []), 'la date de signature prévue')}
    ${q(6, 'Budget envisagé', chips(['< 1 000 €', '1 000 – 2 000 €', '2 000 – 4 000 €', 'Ne sait pas'], []), 'le configurateur')}
    <div class="q"><div class="q-h"><span class="n">7–10</span><b class="faint">Décisionnaire · Contenus disponibles · Contraintes · Critères de choix</b></div></div>
    <div class="field" style="margin-top:16px"><label>Notes libres (privées)</label><textarea class="textarea" rows="3">A perdu un chantier faute de site « sérieux » (dit au téléphone).</textarea></div>
  </div>
  <aside class="stack">
    <div class="panel"><div class="panel-h"><b>Résumé pour l’offre</b></div><div class="panel-b sm stack">
      <div><span class="faint">Besoin détecté</span><div>Site vitrine + visibilité locale</div></div>
      <div><span class="faint">Offre suggérée</span><div>Site artisan 1 490 € HT ; SEO local à discuter</div></div>
      <div><span class="faint">Budget</span><div>${unk('non renseigné')}</div></div>
      <a class="btn btn-secondary btn-sm" href="#/ss-offre" style="width:100%">Aller à l’offre</a></div></div>
    <div class="subtle sm muted">${ic('info', 'i-sm')} Les étapes sont libres : vous pouvez présenter, revenir ici puis configurer l’offre, dans n’importe quel ordre. Tout est enregistré en continu.</div>
  </aside></div></div>`;
}

/* ------------------------------------------------------------------ Diapositive « Diagnostic » */
function slideDiag(extra = '') {
  return `<div class="slide ${extra}"><span class="wm">Maquette · données fictives</span><div class="sl-in">
    <div class="kick">Diagnostic · Couverture Delorme</div>
    <h4>Aujourd’hui, un client qui vous cherche tombe sur une page vide.</h4>
    <div class="cols">
      <div class="obs"><b>Votre site</b><span>toitures-delorme.fr affiche une page d’attente d’hébergeur.</span><em>Constaté le 27/12/2026</em></div>
      <div class="obs"><b>Vos clients</b><span>80 % viennent du bouche-à-oreille et vérifient en ligne avant d’appeler.</span><em>Selon vous, RDV du 31/12</em></div>
      <div class="obs"><b>L’enjeu</b><span>Rassurer les clients recommandés et apparaître sur « couvreur Beaune ».</span><em>Objectif exprimé</em></div>
    </div></div><div class="foot"><span>Signal Digital · signal-digital.fr</span><span class="p">4 / 9</span></div></div>`;
}

/* ------------------------------------------------------------------ 13. Éditeur */
/* ------------------------------------------------------------------ 14. Fenêtre présentateur */
/* ------------------------------------------------------------------ 15. Fenêtre publique */
/* ------------------------------------------------------------------ 16. Configurateur */
/* ================================================================== v1.1 — raffinement (écrans examinés) */
const MODULE_OF = { accueil: 'accueil', palette: 'accueil', prospection: 'prospection', campagne: 'prospection', prospects: 'prospection', prospect: 'prospection', 'prospect-msg': 'prospection',
  messagerie: 'messagerie', 'messagerie-reporter': 'messagerie', opportunites: 'opportunites', 'opportunites-clavier': 'opportunites', opportunite: 'opportunites',
  'ss-prep': 'opportunites', 'ss-decouverte': 'opportunites', 'ss-editeur': 'opportunites', 'ss-ressources': 'opportunites', 'ss-apercu': 'opportunites', 'ss-offre': 'opportunites', 'ss-offre-client': 'opportunites' ,
  objectifs: 'objectifs', 'objectifs-plan': 'objectifs', 'objectifs-plan-brut': 'objectifs', clients: 'clients', client: 'clients', projets: 'projets', 'projets-liste': 'projets', projet: 'projets', 'projets-modeles': 'projets',
  facturation: 'facturation', 'facturation-transformer': 'facturation', factures: 'facturation', facture: 'facturation', finances: 'finances', 'finances-tresorerie': 'finances', 'finances-micro': 'finances',
  parametres: 'parametres', 'parametres-ia': 'parametres', 'ss-devis': 'opportunites', 'ss-conclusion': 'opportunites', 'ss-historique': 'opportunites', parcours: '', etats: '' };

/* Formatage monétaire français (espace fine insécable), utilisé pour vérifier les montants affichés */
const eur = (n, d = 2) => n.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }) + ' €';

/* Poignée de redimensionnement : la largeur est une variable CSS sur la racine (conservée entre les écrans) */
const rz = (v, min, max, dir = 1, label = 'Redimensionner') => `<div class="rz" data-rz="${v}" data-min="${min}" data-max="${max}" data-dir="${dir}" role="separator" aria-orientation="vertical" aria-label="${label} (glisser, flèches gauche et droite, double-clic pour la largeur par défaut)" tabindex="0"></div>`;

/* Courbe de tendance discrète. Valeurs fictives déclarées dans le code, la dernière = valeur affichée. */
function spark(vals, label) {
  const w = 104, h = 30, n = vals.length, max = Math.max(...vals), min = 0;
  const pts = vals.map((v, i) => [2 + (i * (w - 6)) / (n - 1), h - 3 - ((v - min) / (max - min || 1)) * (h - 8)]);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const [lx, ly] = pts[n - 1];
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${label}"><path d="${d}" fill="none" stroke="var(--chart-2)" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="2.6" fill="var(--chart-1)"/></svg>`;
}
const delta = (txt, dir) => `<span class="delta ${dir}">${ic(dir === 'up' ? 'arrow-up-right' : dir === 'down' ? 'arrow-down-right' : 'minus', 'i-sm')}${txt}</span>`;

function shell(route, content, opts = {}) {
  const mod = MODULE_OF[route];
  const nav = NAV.map((g) => `<div class="nav-g">${g.g}</div>` + g.items.map(([id, icon, label, key, cnt]) =>
    `<a class="nav-i" href="#/${id}" ${mod === id ? 'aria-current="page"' : ''} title="${label} (${MOD}${key})">${ic(icon)}<span>${label}</span>${cnt ? `<span class="cnt hot">${cnt}</span>` : `<kbd>${MOD}${key}</kbd>`}</a>`).join('')).join('');
  return `<div class="app">
  <aside class="side" aria-label="Navigation principale">
    <div class="brand"><span class="brand-mark">${ic('activity', 'i-sm')}</span><div>Signal Desk<small>Signal Digital</small></div>
      <button class="icon-btn side-tg" data-toggle="side-collapsed" aria-label="Replier la barre latérale (${MOD}\\)" title="Replier la barre latérale (${MOD}\\)">${ic('panel-left')}</button></div>
    ${nav}
    <div class="side-foot"><a class="nav-i" href="#/parametres" ${mod === 'parametres' ? 'aria-current="page"' : ''} title="Paramètres (${MOD},)">${ic('settings')}<span>Paramètres</span><kbd>${MOD},</kbd></a></div>
  </aside>
  <header class="top">
    <div class="search" data-palette role="button" tabindex="0" aria-label="Rechercher ou lancer une commande">${ic('search')}<span>Rechercher, aller à, créer…</span>${k(MOD)}${k('K')}</div>
    <div class="top-sp"></div>
    <span class="mock-tag" title="Toutes les données de ces maquettes sont inventées">Maquette · données fictives</span>
    <a class="agent-chip" href="#/prospection" title="Agent actif : il prépare et classe les pistes. Envois de prospection suspendus : aucun premier email ni relance ne part."><span class="dot ok"></span><span class="ag-l">Agent actif</span><span class="faint ag-l">·</span><span class="dot warn"></span>Prospection suspendue</a>
    <button class="btn btn-primary btn-sm">${ic('plus', 'i-sm')}Créer<span class="kbd-in">${MOD}N</span></button>
    <button class="icon-btn" aria-label="Notifications (3)">${ic('bell')}<span class="badge-dot"></span></button>
    <button class="icon-btn" data-theme-toggle aria-label="Changer de thème">${ic('sun-moon')}</button>
  </header>
  <main class="main" id="main">${content}</main>
</div>${opts.overlay || ''}<div class="toast-zone" aria-live="polite"></div>`;
}

/* ------------------------------------------------------------------ 2. Accueil (v1.1) */
function accueil() {
  const prio = [
    ['reply', 'Répondre à Couverture Delorme', 'Demande de RDV : « Pouvez-vous m’appeler jeudi ? »', 'Reçue il y a 2 h · piste score 71', 'Répondre', 'messagerie'],
    ['video', 'Préparer le RDV avec Atelier Lumen', 'Aujourd’hui 14:00 · visio · brief et support prêts hors ligne', 'Dans 4 h 50', 'Préparer', 'ss-prep'],
    ['mail-plus', 'Demande entrante : Maison Ferrand', 'Formulaire du site : refonte et fiche Google', 'Hier 18:40 · sans réponse depuis 14 h', 'Ouvrir', 'messagerie'],
  ];
  const next = [
    ['handshake', 'Relancer Piscines du Val', 'Négociation · 4 200 € HT · aucune activité depuis 14 j', 'Relancer', 'opportunite'],
    ['receipt-text', 'Relancer la facture F-2026-0014', 'Boulangerie Coste · 990,00 € · échue depuis 12 j', 'Préparer', 'facture'],
    ['list-checks', 'Valider 9 pistes et 4 premiers messages', 'Prospection · les envois restent suspendus', 'Valider', 'prospects'],
    ['wallet', 'Catégoriser 4 dépenses', 'Décembre 2026', 'Ouvrir', 'finances'],
  ];
  /* Séries fictives (juil. → déc.). Décembre = montant à date (28/12). */
  const signe = [2980, 1490, 4470, 3980, 4690, 3480], encaisse = [2480, 1990, 3120, 4050, 3680, 2190];
  return `<div class="page home">
  <div class="ph"><div><h1>Bonjour Giovani</h1><div class="sub">Lundi 28 décembre 2026 · 09:10 · 3 priorités, 2 rendez-vous aujourd’hui</div></div>
    <div class="ph-act"><a class="btn btn-primary" href="#/messagerie">${ic('arrow-right')}Commencer : répondre à Delorme</a></div></div>

  <div class="kpis kpis-t">
    <div class="kpi"><div class="kpi-l">CA signé · décembre à date<span class="kpi-p">6 mois</span></div><div class="kpi-row"><div class="kpi-v num">3 480 €</div>${spark(signe, 'CA signé par mois, juillet à décembre 2026 : 2 980, 1 490, 4 470, 3 980, 4 690 et 3 480 euros (décembre à date)')}</div>
      <div class="kpi-f">${delta('−16,9&nbsp;%', 'down')} vs 28/11 <span class="nw">(4&nbsp;190&nbsp;€)</span></div></div>
    <div class="kpi"><div class="kpi-l">CA encaissé · décembre à date<span class="kpi-p">6 mois</span></div><div class="kpi-row"><div class="kpi-v num">2 190 €</div>${spark(encaisse, 'CA encaissé par mois, juillet à décembre 2026 : 2 480, 1 990, 3 120, 4 050, 3 680 et 2 190 euros (décembre à date)')}</div>
      <div class="kpi-f">${delta('−31,8&nbsp;%', 'down')} vs 28/11 <span class="nw">(3&nbsp;210&nbsp;€)</span> · <span class="nw">990&nbsp;€ échus</span></div></div>
    <div class="kpi"><div class="kpi-l">RDV qualifiés · 30 jours</div><div class="kpi-row"><div class="kpi-v num">3</div><span class="kpi-side">sur 5 RDV tenus<br>2 planifiés aujourd’hui</span></div>
      <div class="kpi-f">${delta('+2', 'up')} vs les 30 jours précédents <span class="nw">(1)</span></div></div>
    <div class="kpi"><div class="kpi-l">Réponses positives · 30 jours</div><div class="kpi-row"><div class="kpi-v num">5</div><span class="kpi-side">sur 70 premiers emails<br>acceptés par le serveur (7,1 %)</span></div>
      <div class="kpi-f">${delta('Pas de comparaison', 'flat')} première période, depuis le 14/12</div></div>
  </div>

  <div class="grid-2">
    <section>
      <div class="sec-h"><h2>Priorités</h2><span class="meta">3 · urgence puis valeur</span></div>
      <div class="prio">${prio.map(([i, t, d, why, cta, to], n) => `
        <a class="prio-r" href="#/${to}"><span class="prio-n">${n + 1}</span><span class="act-ic r1">${ic(i)}</span>
          <span class="prio-tx"><span class="act-t">${t}</span><span class="act-d">${d}</span><span class="why">${why}</span></span>
          <span class="btn ${n === 0 ? 'btn-primary' : 'btn-secondary'} btn-sm">${cta}</span></a>`).join('')}
      </div>
      <div class="sec-h" style="margin-top:28px"><h3>Ensuite</h3><span class="meta">4 sur 28 restantes</span><a class="act btn btn-ghost btn-sm" href="#/messagerie">Tout voir${ic('chevron-right', 'i-sm')}</a></div>
      <div class="acts">${next.map(([i, t, d, cta, to]) => `
        <a class="act-r compact" href="#/${to}"><span class="act-ic">${ic(i, 'i-sm')}</span>
          <span><span class="act-t">${t}</span><span class="act-d"> · ${d}</span></span>
          <span class="btn btn-ghost btn-sm">${cta}${ic('chevron-right', 'i-sm')}</span></a>`).join('')}
      </div>
    </section>

    <aside class="stack-l">
      <section>
        <div class="sec-h"><h2>Objectifs de décembre</h2><a class="act btn btn-ghost btn-sm" href="#/objectifs">Objectifs${ic('chevron-right', 'i-sm')}</a></div>
        <div class="obj"><div class="row sm"><span>CA signé</span><span class="sp"></span><span class="num strong">3 480 € <span class="faint">/ 6 000 €</span></span></div>
          <div class="bar"><i style="width:58%"></i></div>
          <div class="row cap faint"><span>58 % · reste 2 520 € à signer · 3 jours ouvrés</span></div>
          <div class="cap faint">Aucune affaire ouverte n’a de signature prévue d’ici le 31/12.</div></div>
        <div class="obj"><div class="row sm"><span>RDV qualifiés</span><span class="sp"></span><span class="num strong">3 <span class="faint">/ 8</span></span></div>
          <div class="bar"><i style="width:37.5%"></i></div>
          <div class="row cap faint"><span>38 % · reste 5 · 2 RDV planifiés aujourd’hui, pas encore qualifiés</span></div></div>
      </section>
      <section>
        <div class="sec-h"><h2>Aujourd’hui</h2><span class="meta">2 rendez-vous planifiés</span></div>
        <div class="ev"><div class="ev-t">14:00<small>45 min</small></div><div><div class="strong">Atelier Lumen</div><div class="sm muted row">${ic('video', 'i-sm')} Visio · refonte site vitrine</div><a class="btn btn-secondary btn-sm" href="#/ss-prep" style="margin-top:8px">${ic('presentation', 'i-sm')}Ouvrir Sales Studio</a></div></div>
        <div class="ev"><div class="ev-t">17:30<small>30 min</small></div><div><div class="strong">Garage Pernot</div><div class="sm muted row">${ic('map-pin', 'i-sm')} Sur place · Dijon · présentation du devis</div></div></div>
      </section>
      <section>
        <div class="sec-h"><h2>Alertes</h2><span class="meta">3</span></div>
        <div class="alerts sm">
          <div class="row">${ic('calendar-clock', 'wrn')}<span>Déclaration URSSAF du 4ᵉ trimestre avant le 31/01/2027</span></div>
          <div class="row">${ic('triangle-alert', 'wrn')}<span>Type d’activité (BNC/BIC) non renseigné : cotisations non estimées</span></div>
          <div class="row">${ic('shield-check', 'pos')}<span class="muted">Dernière sauvegarde vérifiée : hier 18:02</span></div>
        </div>
      </section>
    </aside>
  </div>
</div>`;
}

/* ------------------------------------------------------------------ Prospection (v1.1) */
const SCORE_RULE = 'Prioritaire ≥ 70 · À explorer 50 à 69 · Faible < 50 · Bloqué : critère éliminatoire, quel que soit le score';
const cat = (s) => (s >= 70 ? ['Prioritaire', 'ok'] : s >= 50 ? ['À explorer', 'info'] : ['Faible', '']);
function prosHead(tab) {
  return `<div class="ph"><div><h1>Prospection</h1><div class="sub">Campagnes, pistes détectées et résultats. Chaque premier message est approuvé par vous, puis envoyé par vous.</div></div>
    <div class="ph-act">${tab === 'campagnes' ? `<button class="btn btn-primary">${ic('plus')}Nouvelle campagne</button>` : ''}</div></div>
  <div class="banner warn">${ic('pause-circle')}<span><b>Envois de prospection suspendus.</b> Premiers emails et relances ne partent pas : vous pouvez valider des pistes et approuver des messages, ils attendent dans la file. Les réponses aux personnes qui vous ont écrit restent possibles.</span><a class="act btn btn-secondary btn-sm" href="#/index">Règles d’envoi</a></div>
  <nav class="tabs" role="tablist">
    <a href="#/prospection" role="tab" aria-selected="${tab === 'campagnes'}">Campagnes <span class="cnt">4</span></a>
    <a href="#/prospects" role="tab" aria-selected="${tab === 'prospects'}">Pistes <span class="cnt">9 à valider</span></a>
    <a role="tab" aria-selected="false">File d’envoi <span class="cnt">6 approuvés</span></a>
    <a role="tab" aria-selected="false">Performances</a></nav>`;
}
/* [nom, ville, score, raison, campagne, détectée, état] — état : dup (doublon à résoudre), block (bloqué), sel (sélectionnée) */
const PROS = [
  ['Couverture Delorme', 'Beaune', 71, 'Site en page d’attente', 'Pilote couvreurs', '27/12', 'dup sel'],
  ['Toitures Aubry', 'Dijon', 68, 'Aucun site trouvé', 'Pilote couvreurs', '27/12', 'sel'],
  ['Atelier Zinc & Ardoise', 'Chalon-sur-Saône', 62, 'Site non adapté au téléphone', 'Pilote couvreurs', '27/12', 'sel'],
  ['Studio Ondine (agence)', 'Lyon', 60, 'Agence sans développeur interne', 'Pilote partenaires', '26/12', ''],
  ['Atelier Faure Couverture', 'Autun', 58, 'Adresse email non confirmée', 'Pilote couvreurs', '25/12', 'block'],
  ['Charpentes Morel', 'Mâcon', 57, 'Fiche Google sans site', 'Pilote couvreurs', '26/12', ''],
  ['Couvreur Bernard', 'Auxonne', 55, 'Site sans HTTPS', 'Pilote couvreurs', '26/12', ''],
  ['Menuiserie Vasseur', 'Dijon', 52, 'Domaine expiré', 'Sans campagne (historique)', '19/12', ''],
  ['Laurent Toiture', 'Nuits-Saint-Georges', 48, 'Site récent et complet', 'Pilote couvreurs', '26/12', ''],
];
function prosTable(selRow) {
  return `<div class="filters"><input class="input fsearch" placeholder="Rechercher une piste"><span class="fchip">Campagne : <b>Toutes</b></span><span class="fchip on">Statut : <b>À valider</b>${ic('x', 'i-sm')}</span><span class="fchip dashed">${ic('plus', 'i-sm')}Filtre</span><span class="sp"></span><span class="faint sm">9 pistes sur 9 · tri : score décroissant</span></div>
  <div class="bulk"><b>3 sélectionnées</b><span class="faint">·</span><span>2 validables</span><span class="faint">·</span><span class="wrn row ell" title="Couverture Delorme : doublon à résoudre avant validation">${ic('copy', 'i-sm')}Delorme : doublon à résoudre</span><span class="sp"></span><button class="btn btn-ghost btn-sm" aria-label="Désélectionner">${ic('x', 'i-sm')}</button><button class="btn btn-primary btn-sm" data-toast="2 pistes validées · Couverture Delorme reste à valider (doublon)">${ic('check', 'i-sm')}Valider 2 pistes</button></div>
  <table class="tbl ${selRow ? 'tbl-split' : ''}"><thead><tr><th style="width:28px"></th><th>Entreprise</th><th class="num">Score</th><th>Catégorie</th><th>Raison principale</th><th>Campagne</th><th class="num">Détectée</th></tr></thead><tbody>
  ${PROS.map((p, i) => { const b = p[6].includes('block'), s = p[6].includes('sel'), [c, t] = b ? ['Bloqué', 'err'] : cat(p[2]);
    return `<tr class="click ${selRow && i === 0 ? 'sel' : ''} ${b ? 'blocked' : ''}" onclick="location.hash='#/prospect'"><td>${b ? `<span class="chk dis" title="Piste bloquée : elle ne peut pas être sélectionnée pour validation">${ic('lock', 'i-sm')}</span>` : `<span class="chk ${s ? 'on' : ''}">${s ? ic('check', 'i-sm') : ''}</span>`}</td>
    <td class="main-c">${p[0]}${p[6].includes('dup') ? ` <span class="ico-flag wrn" title="Doublon possible à résoudre avant validation">${ic('copy', 'i-sm')}</span>` : ''}<span class="sub">${p[1]}</span></td><td class="num"><span class="score-n">${p[2]}</span></td><td><span class="pill ${t}">${c}</span></td><td>${p[3]}</td><td>${p[4]}</td><td class="num">${p[5]}</td></tr>`; }).join('')}
  </tbody></table>
  <p class="cap faint" style="margin-top:10px">${ic('info', 'i-sm')} ${SCORE_RULE}.</p>`;
}
function prospects() { return `<div class="page">${prosHead('prospects')}${prosTable(false)}</div>`; }
function sheetHead(tab) {
  return `<div class="sheet-h">
      <div class="row"><span class="cap faint">Piste · Pilote — Couvreurs Bourgogne · 1 sur 9</span><span class="sp"></span><button class="icon-btn" aria-label="Précédente (K)">${ic('chevron-up')}</button><button class="icon-btn" aria-label="Suivante (J)">${ic('chevron-down')}</button><button class="icon-btn" data-toggle="sheet-collapsed" aria-label="Replier le panneau">${ic('panel-right-close')}</button><a class="icon-btn" href="#/prospects" aria-label="Fermer (Échap)">${ic('x')}</a></div>
      <div class="row" style="align-items:flex-start;margin-top:6px"><div style="min-width:0"><h2 class="sheet-t">Couverture Delorme</h2><div class="sm muted">SARL · SIREN 900 000 101 · Beaune (21) · créée le 10/08/2026</div></div><span class="sp"></span>
        <div class="score-box"><div class="score-big"><b>71</b><span class="faint">/ 100</span></div><span class="pill ok">Prioritaire</span></div></div>
      <nav class="tabs" style="margin-top:12px"><a href="#/prospect" aria-selected="${tab === 'a'}">Analyse</a><a href="#/prospect-msg" aria-selected="${tab === 'm'}">Premier message ${tab === 'a' ? '<span class="cnt">après validation</span>' : '<span class="cnt">à approuver</span>'}</a><a aria-selected="false">Historique <span class="cnt">2</span></a></nav>
    </div>`;
}
function prospect() {
  const crit = [['Besoin commercial et technique', 24, 30], ['Timing', 20, 30], ['Capacité financière', 4, 15], ['Fiabilité des informations', 13, 15], ['Adéquation avec vos offres', 10, 10]];
  return `<div class="split" data-rz-scope>
  <div class="left">${prosHead('prospects')}${prosTable(true)}</div>
  ${rz('--sheet-w', 400, 680, -1, 'Redimensionner le panneau de la piste')}
  <aside class="sheet" aria-label="Qualification de la piste">${sheetHead('a')}
    <div class="sheet-b">
      <div class="dup"><div class="row strong">${ic('copy')}Doublon possible : à résoudre avant validation</div>
        <div style="margin:6px 0 10px" class="muted">« Delorme Couverture » existe déjà dans Clients (statut prospect, <b>même SIREN</b>). Rien n’est fusionné ni créé sans votre choix.</div>
        <div class="row" style="flex-wrap:wrap"><button class="btn btn-secondary btn-sm" data-toast="Piste rattachée à Delorme Couverture · aucune donnée existante modifiée">Rattacher à Delorme Couverture</button><button class="btn btn-ghost btn-sm">Comparer</button><button class="btn btn-ghost btn-sm">Ce n’est pas la même entreprise</button></div></div>

      <div class="sec-h" style="margin:22px 0 4px"><h3>Score commercial</h3><span class="meta">71 = somme des 5 critères</span></div>
      <div class="sm muted" style="margin-bottom:8px">3 faits vérifiés, 1 indice, 1 inconnu · aucun critère bloquant · indices d’opportunité, pas d’intention d’achat exprimée</div>
      ${crit.map(([l, v, m]) => `<div class="crit"><span>${l}</span><div class="bar"><i style="width:${(v / m) * 100}%"></i></div><span class="num faint" style="text-align:right">${v} / ${m}</span></div>`).join('')}

      <h3 style="margin:22px 0 4px">Observations</h3>
      <div class="ev-list">
        <div class="e"><span><span class="tag-ev fact">Fait vérifié</span></span><span>Le domaine toitures-delorme.fr affiche une page d’attente d’hébergeur<span class="src">Constaté le 27/12/2026 · page d’accueil du domaine</span></span></div>
        <div class="e"><span><span class="tag-ev fact">Fait vérifié</span></span><span>Entreprise active, créée le 10/08/2026, gérant : Julien Delorme<span class="src">Annuaire officiel des entreprises</span></span></div>
        <div class="e"><span><span class="tag-ev fact">Fait vérifié</span></span><span>Adresse contact@toitures-delorme.fr sur le domaine de l’entreprise<span class="src">Confirmée par vous le 27/12</span></span></div>
        <div class="e"><span><span class="tag-ev hint">Indice</span></span><span>Domaine au nom de l’entreprise : projet de site probable<span class="src">Déduction, non vérifiable</span></span></div>
        <div class="e"><span><span class="tag-ev unk">Inconnu</span></span><span>Vitesse du site : aucune mesure disponible, non utilisée dans le score<span class="src">Clé PageSpeed non configurée</span></span></div>
      </div>
    </div>
    <div class="sheet-f"><button class="btn btn-danger">${ic('ban')}Exclure…</button><span class="sp"></span><span class="faint cap">${k('V')} valider</span>
      <span title="Résolvez d’abord le doublon"><button class="btn btn-primary" disabled>${ic('check')}Valider la piste</button></span></div>
    <div class="sheet-why cap">${ic('info', 'i-sm')} Validation possible après résolution du doublon. La piste suivante s’ouvre ensuite sur son premier message.</div>
  </aside></div>`;
}
function prospectMsg() {
  return `<div class="split" data-rz-scope>
  <div class="left">${prosHead('prospects')}${prosTable(true)}</div>
  ${rz('--sheet-w', 400, 680, -1, 'Redimensionner le panneau de la piste')}
  <aside class="sheet" aria-label="Premier message de la piste">${sheetHead('m')}
    <div class="sheet-b">
      <div class="done-l sm">${ic('circle-check', 'pos')}<span>Piste validée à 10:24 · rattachée à <b>Delorme Couverture</b> (doublon résolu)</span></div>
      <div class="flow" aria-label="Cycle du premier message">
        <div class="fl cur"><span class="n">1</span><span><b>Approuver</b><br><span class="faint cap">votre accord sur ce texte</span></span></div>
        <div class="fl"><span class="n">2</span><span><b>En file d’envoi</b><br><span class="faint cap">attend votre clic « Envoyer »</span></span></div>
        <div class="fl"><span class="n">3</span><span><b>Envoyé</b><br><span class="faint cap">accepté par le serveur</span></span></div>
      </div>
      <div class="field" style="margin-top:14px"><label class="row">Destinataire<span class="sp"></span><span class="pill ok">${ic('circle-check', 'i-sm')}adresse confirmée</span></label><input class="input ro" value="contact@toitures-delorme.fr" readonly></div>
      <div class="field" style="margin-top:12px"><label>Objet</label><input class="input" value="Votre site toitures-delorme.fr"></div>
      <div class="field" style="margin-top:12px"><label class="row">Message<span class="sp"></span><span class="faint cap">Modèle de campagne « Couvreurs — A » · sans IA · 74 mots</span></label>
        <textarea class="textarea" rows="8">Bonjour Monsieur Delorme,

En cherchant votre entreprise, j’ai constaté que toitures-delorme.fr affiche encore une page d’attente de l’hébergeur.

Je crée des sites pour les artisans de Bourgogne : un site simple, lisible sur téléphone, qui rassure les clients qui vous ont été recommandés.

Seriez-vous d’accord pour en parler 15 minutes cette semaine ?</textarea></div>
      <div class="valid sm">${ic('shield-check', 'pos')}<span><b>Validateur : 1 affirmation, 1 source</b><br><span class="muted">« page d’attente de l’hébergeur » → fait vérifié du 27/12. Mention d’opposition ajoutée automatiquement à l’envoi.</span></span></div>
      <div class="row" style="margin-top:10px"><button class="btn btn-ghost btn-sm">${ic('wand-sparkles', 'i-sm')}Reformuler avec l’IA</button><span class="faint cap">sur demande uniquement · le résultat repasse par le validateur</span></div>
      <div class="banner warn" style="margin:14px 0 0">${ic('pause-circle')}<span>Prospection suspendue : une fois approuvé, ce message attendra dans la file d’envoi. Il ne partira que lorsque la suspension sera levée <b>et</b> que vous cliquerez « Envoyer ».</span></div>
    </div>
    <div class="sheet-f"><button class="btn btn-secondary">${ic('calendar-clock')}Reporter…</button><span class="sp"></span>
      <span title="Approuvez ou reportez d’abord ce message"><button class="btn btn-ghost" disabled>Passer${ic('chevron-down', 'i-sm')}</button></span>
      <button class="btn btn-primary" data-toast="Message approuvé · placé dans la file d’envoi, non envoyé" title="Approuver puis ouvrir la piste suivante (A)">${ic('check')}Approuver${ic('arrow-right', 'i-sm')}suivante</button></div>
  </aside></div>`;
}

/* ------------------------------------------------------------------ 5. Fiche campagne : entonnoir cohérent */
function campagne() {
  const f = [['Détectées', '64', ''], ['Analysées', '58', '91 % des détectées'], ['Éligibles', '49', '84 % des analysées'], ['Validées', '44', '90 % des éligibles'], ['Contactées', '41', '93 % des validées'], ['Réponses +', '3', '7,3 % des contactées'], ['RDV qualifiés', '1', '33 % des réponses +'], ['Signées', '1', '1 490 € HT']];
  return `<div class="page">
  <div class="crumb"><a href="#/prospection">Prospection</a>${ic('chevron-right', 'i-sm')}<a href="#/prospection">Campagnes</a></div>
  <div class="ph"><div><h1>Pilote — Couvreurs Bourgogne</h1><div class="sub row"><span class="status"><span class="dot ok"></span>Active</span><span class="faint">·</span>Couvreurs · Côte-d’Or, Saône-et-Loire · offre Site artisan · 10 nouveaux contacts par jour au maximum</div></div>
    <div class="ph-act"><button class="btn btn-secondary">${ic('pause')}Suspendre</button><a class="btn btn-primary" href="#/prospects">${ic('list-checks')}Valider 7 pistes</a></div></div>
  <nav class="tabs"><a aria-selected="true">Résultats</a><a>Pistes <span class="cnt">64</span></a><a>Messages <span class="cnt">3 à approuver</span></a><a>Réglages</a></nav>
  <div class="sec-h"><h2>Entonnoir</h2><span class="meta">depuis le 14/12/2026 · chaque taux indique son dénominateur</span></div>
  <div class="kpis" style="grid-template-columns:repeat(8,1fr)">${f.map(([l, v, h]) => `<div class="kpi" style="padding:12px 14px"><div class="kpi-l">${l}</div><div class="kpi-v num" style="font-size:22px">${v}</div><div class="kpi-f">${h || '&nbsp;'}</div></div>`).join('')}</div>
  <div class="grid-2">
    <section>
      <div class="sec-h"><h2>Variantes A/B</h2><span class="meta">répartition équilibrée</span></div>
      <table class="tbl"><thead><tr><th>Variante</th><th class="num">Contactés</th><th class="num">Rép. +</th><th class="num">Taux</th><th class="num">Nég.</th><th class="num" title="Oppositions">Opp.</th></tr></thead><tbody>
        <tr><td class="main-c">A — Constat sur le site<span class="sub">« J’ai constaté que votre domaine affiche une page d’attente… »</span></td><td class="num">21</td><td class="num">2</td><td class="num">9,5 %</td><td class="num">1</td><td class="num">0</td></tr>
        <tr><td class="main-c">B — Question ouverte<span class="sub">« Comment vos clients vous trouvent-ils aujourd’hui ? »</span></td><td class="num">20</td><td class="num">1</td><td class="num">5,0 %</td><td class="num">2</td><td class="num">1</td></tr>
      </tbody></table>
      <div class="banner info" style="margin-top:12px">${ic('info')}<span>Échantillon insuffisant (41 contacts) : aucune variante ne peut être déclarée meilleure. Seuil indicatif : 100 contacts par variante.</span></div>
    </section>
    <aside>
      <div class="sec-h"><h2>Délivrabilité</h2><span class="meta">lecture seule · 27/12</span></div>
      <div class="alerts sm">
        <div class="row">${ic('circle-check', 'pos')}SPF publié pour signal-digital.fr</div>
        <div class="row">${ic('circle-check', 'pos')}DKIM publié (2 sélecteurs)</div>
        <div class="row">${ic('triangle-alert', 'wrn')}DMARC en mode observation (p=none)</div>
        <div class="row">${ic('circle-check', 'pos')}Rebonds : 1 sur 41 (2,4 %)</div>
      </div>
      <hr class="divider">
      <div class="sec-h"><h2>Protections actives</h2><span class="meta">inchangées</span></div>
      <div class="alerts sm muted">
        <div class="row">${ic('shield-check', 'acc')}Validation de chaque piste et approbation de chaque premier message</div>
        <div class="row">${ic('shield-check', 'acc')}Validateur d’affirmations et liste d’opposition avant tout envoi</div>
        <div class="row">${ic('shield-check', 'acc')}20 nouveaux contacts et 40 envois par jour au total · semaine uniquement · envois espacés</div>
        <div class="row">${ic('shield-check', 'acc')}Arrêt des relances après réponse, opposition ou rebond</div>
      </div>
    </aside>
  </div>
</div>`;
}

/* ------------------------------------------------------------------ 8. Messagerie (v1.1) */
function messagerie(reporter) {
  const q = [['sparkles', 'Prioritaires', '4', 1], ['message-square-reply', 'Réponses reçues', '6'], ['list-checks', 'À approuver', '4'], ['repeat', 'Relances', '7'], ['phone', 'Appels', '10'], ['calendar-clock', 'Reportées', '1'], ['circle-check', 'Traitées', ''], ['history', 'Historique', '']];
  const th = [
    ['Couverture Delorme', 'Demande de RDV', 'acc', '10:12', 'Bonjour, oui votre remarque sur le site est juste, on n’a jamais eu le temps de s’en occuper. Pouvez-vous m’appeler jeudi ?', 'Pilote couvreurs · piste 71', true],
    ['Maison Ferrand', 'Demande entrante', 'acc', 'hier', 'Formulaire du site : « Nous voudrions refaire notre site et créer une fiche Google. Quel budget prévoir ? »', 'Site signal-digital.fr'],
    ['Toitures Aubry', 'Question', 'info', 'hier', 'C’est combien à peu près un site comme ça ? On est une petite équipe.', 'Pilote couvreurs · piste 68'],
    ['Studio Ondine', 'Intéressé', 'ok', '26/12', 'Nous cherchons justement un développeur en marque blanche pour 2027. Disponible début janvier ?', 'Pilote partenaires'],
  ];
  return `<div class="page full"><div class="mail" data-rz-scope>
  <nav class="mail-q" aria-label="Files de travail"><div class="nav-g" style="padding-top:0">Messagerie</div>
    ${q.map(([i, l, c, cur]) => `<a class="nav-i" ${cur ? 'aria-current="page"' : ''} title="${l}">${ic(i)}<span>${l}</span>${c ? `<span class="cnt ${cur ? 'hot' : ''}">${c}</span>` : ''}</a>`).join('')}
    <div class="nav-g" style="margin-top:12px">Outils</div>
    <a class="nav-i">${ic('file-text')}<span>Modèles d’emails</span></a><a class="nav-i">${ic('pen-line')}<span>Signatures</span></a>
  </nav>
  ${rz('--mq-w', 160, 280, 1, 'Redimensionner les files')}
  <section class="mail-l" aria-label="Conversations">
    <div class="mail-lh"><div class="msearch">${ic('search', 'i-sm')}<input placeholder="Rechercher dans les conversations" aria-label="Rechercher dans les conversations"><kbd>/</kbd></div><button class="icon-btn" aria-label="Filtrer">${ic('list-filter')}</button></div>
    <div class="mail-sub"><b>Prioritaires</b><span class="faint">4 · urgence puis valeur</span></div>
    ${th.map(([n, cat, tone, t, s, ctx, sel]) => `<div class="th ${sel ? 'sel' : ''}"><div class="th-top"><span class="th-n">${n}</span><span class="th-time">${t}</span></div>
      <div class="th-s">${s}</div><div class="row"><span class="pill ${tone}">${cat}</span><span class="cap faint ell">${ctx}</span></div></div>`).join('')}
    <div class="mail-sub"><b>Traitées aujourd’hui</b><span class="faint">1</span></div>
    <div class="th read done"><div class="th-top">${ic('circle-check', 'i-sm pos')}<span class="th-n">Couvreur Bernard</span><span class="th-time">09:02</span></div><div class="th-s">Réponse automatique : absent jusqu’au 4 janvier. Relance décalée au 05/01.</div></div>
  </section>
  ${rz('--ml-w', 280, 480, 1, 'Redimensionner la liste des conversations')}
  <section class="mail-c" aria-label="Conversation">
    <div class="conv-h"><div class="row"><div style="min-width:0"><h2>Couverture Delorme</h2><div class="sm muted ell">Julien Delorme · contact@toitures-delorme.fr · 03 80 00 00 01</div></div><span class="sp"></span>
      <div class="pop-wrap"><button class="btn btn-secondary btn-sm" ${reporter ? 'aria-expanded="true"' : ''}>${ic('calendar-clock', 'i-sm')}Reporter${ic('chevron-down', 'i-sm')}</button>
        ${reporter ? `<div class="pop" role="menu"><div class="pop-h">Reporter la conversation</div>
          <a class="pop-i" role="menuitem">Demain matin<span class="faint">mar. 29/12 · 09:00</span></a><a class="pop-i" role="menuitem">Lundi prochain<span class="faint">lun. 04/01 · 09:00</span></a><a class="pop-i" role="menuitem">Dans un mois<span class="faint">jeu. 28/01 · 09:00</span></a>
          <div class="pop-sep"></div><div class="pop-f"><label class="cap faint">Date choisie</label><div class="row"><input class="input" value="15/01/2027"><input class="input" value="09:00" style="width:76px"></div>
          <label class="row sm muted" style="margin-top:8px"><span class="chk on">${ic('check', 'i-sm')}</span>Revenir en Prioritaires à cette date</label>
          <button class="btn btn-primary btn-sm" style="width:100%;margin-top:10px" data-toast="Conversation reportée au 15/01/2027 · 09:00">Reporter au 15/01/2027</button></div></div>` : ''}</div>
      <button class="btn btn-secondary btn-sm" data-toast="Conversation marquée comme traitée · Annuler">${ic('circle-check', 'i-sm')}Marquer traitée<span class="kbd-in">E</span></button>
      <button class="icon-btn" aria-label="Plus d’actions : créer une opportunité, voir la piste, archiver">${ic('ellipsis')}</button></div>
      <div class="ctx-chips"><span class="pill">Piste 71 · Prioritaire</span><span class="pill">Pilote — Couvreurs Bourgogne · variante A</span><span class="pill">Opportunité : aucune</span><a class="pill link" href="#/prospect">Voir la piste</a></div></div>
    <div class="conv-b">
      <div class="msg collapsed"><div class="row">${ic('send', 'i-sm')}<b>Vous</b><span class="faint">· premier email · 15/12 09:42</span><span class="sp"></span><span class="cap faint">accepté par le serveur</span></div>« Bonjour Monsieur Delorme, en cherchant votre entreprise, j’ai constaté que toitures-delorme.fr affiche encore une page d’attente… »</div>
      <div class="msg collapsed"><div class="row">${ic('repeat', 'i-sm')}<b>Vous</b><span class="faint">· relance 1 · 22/12 10:05</span><span class="sp"></span><span class="cap faint">accepté par le serveur</span></div>« Je me permets de revenir vers vous… »</div>
      <div class="msg in"><div class="msg-h"><b>Julien Delorme</b><span class="faint">aujourd’hui 10:12</span><span class="sp"></span><span class="pill acc">Demande de RDV</span><button class="btn btn-ghost btn-sm">Corriger la catégorie</button></div>
        <div class="msg-b">Bonjour,

Oui votre remarque sur le site est juste, on n’a jamais eu le temps de s’en occuper. On a pas mal de demandes par le bouche-à-oreille mais on aimerait être trouvés sur Google.

Pouvez-vous m’appeler jeudi en fin de matinée ?

Julien Delorme</div></div>
      <div class="sys">${ic('circle-stop', 'i-sm')}Relances arrêtées pour ce contact : réponse reçue</div>
    </div>
    <div class="composer">
      <div class="rdv-prop">${ic('calendar-plus', 'acc')}<span class="rdv-t"><b>RDV demandé</b> · jeu. 31/12 · 11:00 · 30 min · appel <span class="faint">(détecté, à confirmer)</span></span><span class="sp"></span>
        <button class="btn btn-ghost btn-sm">Modifier</button><button class="btn btn-ghost btn-sm">Ignorer</button><button class="btn btn-secondary btn-sm" data-toast="RDV créé : jeu. 31/12 11:00 · aucune opportunité créée sans votre choix">Créer le rendez-vous</button></div>
      <div class="row comp-tools"><b class="sm nw">Votre réponse</b><span class="pill ell" title="Modèle « Réponse — demande de RDV »">Modèle · sans IA</span><span class="sp"></span>
        <button class="btn btn-ghost btn-sm">${ic('file-text', 'i-sm')}Modèles${ic('chevron-down', 'i-sm')}</button><button class="btn btn-ghost btn-sm">${ic('pen-line', 'i-sm')}Signature${ic('chevron-down', 'i-sm')}</button></div>
      <textarea class="textarea" aria-label="Réponse">Bonjour Monsieur Delorme,

Merci pour votre retour. Avec plaisir : je vous appelle jeudi 31 décembre vers 11 h au 03 80 00 00 01. Si un autre créneau vous convient mieux, dites-le-moi.</textarea>
      <div class="sig cap faint"><span class="send-rule">${ic('info', 'i-sm')}Réponse à un message reçu : envoi possible pendant la suspension de la prospection · validateur et liste d’opposition toujours vérifiés · signature « Signal Digital » ajoutée</span></div>
      <div class="row" style="margin-top:10px"><button class="btn btn-ghost btn-sm">${ic('paperclip', 'i-sm')}Joindre l’audit (PDF)</button><button class="btn btn-ghost btn-sm">${ic('wand-sparkles', 'i-sm')}Proposer avec l’IA</button><span class="sp"></span>
        <button class="btn btn-primary" data-toast="Réponse acceptée par le serveur d’envoi · 10:31">${ic('send')}Envoyer<span class="kbd-in">${MOD}↵</span></button></div>
    </div>
  </section></div></div>`;
}

/* ------------------------------------------------------------------ 9. Pipeline (v1.1) */
/* [titre, entreprise, montant HT | null (inconnu), prochaine action, échéance, état (late|stale|today), dernière activité] */
const COLS = [
  ['Contact établi', 20, [['Site vitrine', 'Maison Ferrand', null, 'Répondre à la demande', 'Aujourd’hui', 'today'], ['Marque blanche 2027', 'Studio Ondine (agence)', null, 'Appel découverte', 'Lun. 04/01', '']]],
  ['RDV planifié', 30, [['Refonte site + SEO local', 'Couverture Delorme', 2984, 'RDV · appel', 'Jeu. 31/12 11:00', ''], ['Refonte site vitrine', 'Atelier Lumen', 1490, 'RDV · visio', 'Aujourd’hui 14:00', 'today']]],
  ['Besoin qualifié', 50, [['Site + fiche Google', 'Garage Pernot', 1589, 'Présenter le devis', 'Aujourd’hui 17:30', 'today']]],
  ['Offre envoyée', 60, [['SEO local 12 mois', 'Cabinet Roussel', 2988, 'Relancer le devis D-2026-0029', 'Hier', 'late', 'Sans activité · 18 j'], ['Site vitrine', 'Fleurs de Louise', 0, 'Signer l’offre gracieuse (partenariat)', 'Ven. 08/01', '']]],
  ['Négociation', 80, [['Site + maintenance', 'Piscines du Val', 4200, 'Relancer', 'Aujourd’hui', 'today', 'Sans activité · 14 j']]],
];
function opportunites(kb) {
  const tot = COLS.map(([, p, cs]) => { const known = cs.filter((c) => c[2] !== null); const s = known.reduce((a, c) => a + c[2], 0); return { s, w: (s * p) / 100, unknown: cs.length - known.length, zero: cs.filter((c) => c[2] === 0).length }; });
  const S = tot.reduce((a, t) => a + t.s, 0), W = tot.reduce((a, t) => a + t.w, 0);
  return `<div class="page full"><div class="pipe-h">
    <div class="ph"><div><h1>Opportunités</h1><div class="sub">8 affaires ouvertes · <span class="num">${eur(S, 0)} HT</span> connus sur 6 · pondéré <span class="num strong" style="color:var(--text)">${eur(W)}</span> · ${unk('2 sans montant')} <span class="faint">exclues du pondéré</span></div></div>
      <div class="ph-act"><button class="btn btn-primary">${ic('plus')}Nouvelle opportunité</button></div></div>
    <nav class="tabs"><a aria-selected="true">Pipeline</a><a>Liste</a><a>Prévisions</a></nav>
    <div class="filters"><input class="input fsearch" placeholder="Filtrer"><span class="fchip">Source : <b>Toutes</b></span><span class="fchip">Signature prévue : <b>Tous les mois</b></span><span class="fchip">Sans activité : <b>tous</b></span><span class="sp"></span><span class="faint sm">Pondéré = montant × probabilité de l’étape · « sans activité » après 14 jours</span></div>
    <div class="kb-hint cap">${ic('keyboard', 'i-sm')} Clavier : ${k('↑')}${k('↓')} carte · ${k('←')}${k('→')} changer d’étape (avec confirmation) · ${k('↵')} ouvrir · ${k('M')} déplacer vers… · le glisser-déposer reste disponible</div></div>
  <div class="board">${COLS.map(([name, p, cards], ci) => `<div class="col"><div class="col-h"><b>${name}</b><span class="n">${cards.length}</span><span class="tot">${p} %</span></div>
    <div class="col-s">${tot[ci].s || tot[ci].zero ? `<span class="num strong">${eur(tot[ci].s, 0)}</span><span class="faint nw">pondéré ${eur(tot[ci].w)}</span>` : `<span class="faint">Aucun montant connu</span>`}${tot[ci].unknown ? `<span class="unknown sm">${tot[ci].unknown} inconnu${tot[ci].unknown > 1 ? 's' : ''}</span>` : ''}</div>
    ${cards.map(([t, c, a, nx, when, st, stale], j) => { const focus = kb && ci === 2 && j === 0;
      return `<a class="card ${focus ? 'kfocus' : ''}" href="#/opportunite" tabindex="0"><div class="card-t">${t}</div><div class="card-c">${c}</div>
      <div class="card-m">${a === null ? `<span class="unknown" title="Montant non renseigné : exclu des totaux et du pondéré">Montant inconnu</span>` : a === 0 ? `<span class="amt">0 €</span><span class="faint" title="Montant saisi à zéro : compté pour 0 €">saisi</span>` : `<span class="amt">${eur(a, 0)}</span>`}${stale ? `<span class="sp"></span><span class="pill warn sm-p">${stale}</span>` : ''}</div>
      <div class="card-next ${st}">${ic(st === 'late' ? 'clock-alert' : 'arrow-right', 'i-sm')}<span class="nx">${nx}</span><span class="when">${st === 'late' ? 'En retard · ' : ''}${when}</span></div>
      ${focus ? `<div class="pop card-menu" role="menu"><div class="pop-h">Déplacer « Site + fiche Google » vers…</div><a class="pop-i">RDV planifié<span class="faint">30 %</span></a><a class="pop-i sel">Offre envoyée<span class="faint">60 %</span></a><a class="pop-i">Négociation<span class="faint">80 %</span></a><div class="pop-sep"></div><a class="pop-i">${ic('trophy', 'i-sm')}Gagnée…</a><a class="pop-i">${ic('circle-x', 'i-sm')}Perdue… <span class="faint">motif demandé</span></a></div>` : ''}</a>`; }).join('')}
    </div>`).join('')}
    <div class="drops"><div class="drop-z">${ic('trophy')}<span>Gagnée</span><span class="cap">montant final demandé</span></div><div class="drop-z">${ic('circle-x')}<span>Perdue</span><span class="cap">motif demandé</span></div></div>
  </div></div>`;
}

/* ------------------------------------------------------------------ 10. Fiche opportunité (montant corrigé) */
function opportunite() {
  return `<div class="page">${oppHeader('over')}
  <div class="facts">
    <div class="fact"><div class="l">Montant estimé</div><div class="v num">2 984 € HT</div><div class="h">site 1 490 € + SEO local 6 × 249 €</div></div>
    <div class="fact"><div class="l">Probabilité (étape)</div><div class="v num">30 %</div><div class="h">pondéré 895,20 €</div></div>
    <div class="fact"><div class="l">Signature prévue</div><div class="v">15/01/2027</div><div class="h">modifiable</div></div>
    <div class="fact"><div class="l">Prochaine action</div><div class="v">RDV jeu. 31/12 11:00</div><div class="h">appel · préparé</div></div>
  </div>
  <div class="grid-2b">
    <section>
      <div class="sec-h"><h2>Besoin</h2><button class="act btn btn-ghost btn-sm">${ic('pencil', 'i-sm')}Modifier</button></div>
      <p class="muted" style="margin:0 0 20px">Être trouvé sur Google à Beaune et alentours ; remplacer la page d’attente par un site vitrine. Demandes actuelles surtout par bouche-à-oreille (déclaratif, réponse du 28/12).</p>
      <div class="sec-h"><h2>Activité récente</h2><a class="act btn btn-ghost btn-sm">Tout l’historique${ic('chevron-right', 'i-sm')}</a></div>
      <div class="tl">
        <div class="t">${ic('calendar-plus')}<span><b>RDV créé par vous</b> jeu. 31/12 11:00 · appel</span><span class="cap faint">28/12 10:31</span></div>
        <div class="t">${ic('send')}<span>Réponse envoyée (acceptée par le serveur)</span><span class="cap faint">28/12 10:31</span></div>
        <div class="t">${ic('message-square-reply')}<span><b>Réponse reçue</b> — demande de RDV · « Pouvez-vous m’appeler jeudi ? »</span><span class="cap faint">28/12 10:12</span></div>
        <div class="t">${ic('repeat')}<span>Relance 1 envoyée (variante A)</span><span class="cap faint">22/12</span></div>
        <div class="t">${ic('send')}<span>Premier email approuvé puis envoyé par vous</span><span class="cap faint">15/12</span></div>
      </div>
    </section>
    <aside class="stack">
      <div class="panel"><div class="panel-h">${ic('presentation', 'acc')}<b>Sales Studio</b><span class="sp"></span><span class="pill warn">En cours</span></div>
        <div class="panel-b sm"><div class="muted">Session interrompue hier 18:10 · reprise à l’étape <b style="color:var(--text)">2. Découverte</b>, question 4.</div>
          <a class="btn btn-primary btn-sm" href="#/ss-decouverte" style="margin-top:12px;width:100%">Reprendre la session</a></div></div>
      <div class="panel"><div class="panel-h"><b>Contact</b></div><div class="panel-b sm"><div class="strong">Julien Delorme</div><div class="muted">Gérant · décisionnaire (déclaratif)</div><div class="muted">contact@toitures-delorme.fr · 03 80 00 00 01</div></div></div>
    </aside>
  </div></div>`;
}

/* ------------------------------------------------------------------ Diapositives (contenu fictif) */
const SL = [
  ['cover', 'Signal Digital', 'Couverture Delorme : être trouvé quand on vous recommande', 'Proposition préparée par Giovani Zunino · 31/12/2026'],
  ['list', 'Signal Digital', 'Un développeur indépendant, en Bourgogne', ['Sites pour artisans et commerces', 'Un seul interlocuteur, du devis à la mise en ligne', 'Basé à Dijon, rendez-vous sur place possible']],
  ['list', 'Votre entreprise', 'Couverture Delorme, Beaune', ['Couverture, zinguerie, réparations', 'Créée le 10/08/2026', 'Clients : particuliers et syndics']],
  ['diag'],
  ['list', 'Problématiques', 'Trois freins qui vous coûtent des chantiers', ['Les clients recommandés ne trouvent rien', 'Aucune photo de vos chantiers en ligne', 'Pas de moyen simple de demander un devis']],
  ['list', 'Solution proposée', 'Un site artisan de 5 pages et votre fiche Google', ['Accueil, prestations, réalisations, zone, contact', 'Lisible sur téléphone, formulaire de devis', 'Fiche Google créée et optimisée']],
  ['list', 'Méthode', 'Quatre étapes, un point à chaque étape', ['1. Contenus et photos', '2. Maquette validée par vous', '3. Site et fiche Google', '4. Mise en ligne et prise en main']],
  ['price'],
  ['list', 'Prochaines étapes', 'Pour démarrer en janvier', ['Validation de l’offre', 'Acompte de 30 % à la signature', 'Premier atelier contenus sous 10 jours']],
];
function slide(i, cls = '') {
  const s = SL[i];
  if (s[0] === 'diag') return slideDiag(cls);
  const foot = `<div class="foot"><span>Signal Digital · signal-digital.fr</span><span class="p">${i + 1} / 9</span></div>`;
  const wm = `<span class="wm">Maquette · données fictives</span>`;
  if (s[0] === 'cover') return `<div class="slide cover ${cls}">${wm}<div class="sl-in"><div class="kick">${s[1]}</div><h4>${s[2]}</h4><div class="who">${s[3]}</div></div></div>`;
  if (s[0] === 'price') return `<div class="slide ${cls}">${wm}<div class="sl-in"><div class="kick">Tarifs</div><h4>1 574,15 € HT, puis 49 € par mois</h4>
    <div class="cols"><div class="obs"><b>Site + fiche Google</b><span>1 574,15 € HT, remise incluse</span></div><div class="obs"><b>Paiement</b><span>30 % à la signature, solde à la mise en ligne</span></div><div class="obs"><b>Maintenance</b><span>49 € HT par mois, 12 mois</span></div></div></div>${foot}</div>`;
  return `<div class="slide ${cls}">${wm}<div class="sl-in"><div class="kick">${s[1]}</div><h4>${s[2]}</h4><ul class="sl-l">${s[3].map((x) => `<li>${x}</li>`).join('')}</ul></div>${foot}</div>`;
}

/* ------------------------------------------------------------------ 13. Éditeur (v1.1) */
function ssEditeur(view) {
  const names = ['Couverture', 'Signal Digital', 'Votre entreprise', 'Diagnostic', 'Problématiques', 'Solution proposée', 'Méthode', 'Tarifs', 'Prochaines étapes'];
  const insp = view === 'res' ? `
      <nav class="tabs tabs-s"><a>Bloc</a><a aria-selected="true">Ressources</a><a>Apparence</a></nav>
      <div class="msearch" style="margin-bottom:10px">${ic('search', 'i-sm')}<input placeholder="Rechercher une ressource"></div>
      <div class="cap faint" style="margin-bottom:8px">Bibliothèque locale · 14 fichiers · 38 Mo · aucun fichier distant</div>
      <div class="res-g">${[['chantier-beaune-01.jpg', 'Delorme · fourni le 28/12', 1], ['chantier-beaune-02.jpg', 'Delorme · fourni le 28/12', 0], ['logo-delorme.png', 'Delorme · logo', 1], ['schema-methode.svg', 'Signal Digital', 1], ['portrait-giovani.jpg', 'Signal Digital', 0], ['capture-page-attente.png', 'Constat du 27/12', 1]].map(([f, d, u]) =>
        `<div class="res"><div class="res-img">${ic('image', 'i-lg')}</div><div class="res-n ell">${f}</div><div class="cap faint ell">${d}${u ? ' · utilisée' : ''}</div></div>`).join('')}</div>
      <button class="btn btn-secondary btn-sm" style="width:100%;margin-top:10px">${ic('folder-open', 'i-sm')}Importer depuis le disque…</button>
      <div class="help" style="margin-top:8px">Les fichiers sont copiés dans le dossier local de Signal Desk. Les images d’un client ne sont proposées que pour ce client.</div>
      <h3 style="margin:22px 0 10px">Apparence du support</h3>
      <div class="field"><label>Modèle</label><select class="select"><option>Artisan — sobre (Signal Digital)</option></select></div>
      <div class="field" style="margin-top:12px"><label>Couleur d’accent</label><div class="swatches">${[['#2DD4BF', 'Turquoise', 1], ['#7DD3FC', 'Ardoise'], ['#FCA5A5', 'Brique'], ['#86EFAC', 'Forêt']].map(([c, n, on]) => `<button class="sw ${on ? 'on' : ''}" style="--c:${c}" aria-pressed="${!!on}"><i></i>${n}</button>`).join('')}</div>
        <span class="help">4 accents prévus par le design system, contraste vérifié sur le fond des diapositives.</span></div>
      <label class="row sm" style="margin-top:12px"><span class="switch on"></span>Afficher le logo du client sur la couverture</label>` : `
      <nav class="tabs tabs-s"><a aria-selected="true">Bloc</a><a href="#/ss-ressources">Ressources</a><a href="#/ss-ressources">Apparence</a></nav>
      <div class="stack">
        <div class="field"><label>Type de bloc</label><select class="select"><option>Diagnostic · 3 constats</option></select></div>
        <div class="field"><label>Titre</label><textarea class="textarea" rows="2">Aujourd’hui, un client qui vous cherche tombe sur une page vide.</textarea></div>
        <div class="field"><label>Constats (3)</label><div class="sm subtle cons"><div class="row">1 · Votre site<span class="sp"></span><span class="tag-ev fact">Fait vérifié</span></div><div class="row">2 · Vos clients<span class="sp"></span><span class="tag-ev unk">Déclaratif</span></div><div class="row">3 · L’enjeu<span class="sp"></span><span class="tag-ev unk">Déclaratif</span></div></div></div>
        <div class="sugg"><div class="row strong" style="margin-bottom:6px">${ic('sparkles', 'i-sm')}Suggestion IA demandée à 14:18</div>
          Ajouter : « Une recherche "couvreur Beaune" ne fait pas apparaître votre entreprise. »
          <div class="cap" style="margin:6px 0 8px;color:var(--warning)">${ic('triangle-alert', 'i-sm')} Refusée par le validateur : aucune source vérifiée pour cette affirmation.</div>
          <div class="row"><button class="btn btn-secondary btn-sm" disabled>Accepter</button><button class="btn btn-ghost btn-sm">Ignorer</button></div></div>
        <div class="field"><label class="row">${ic('lock', 'i-sm')}Notes privées</label>
          <div class="notes-box sm">Laisser parler sur le bouche-à-oreille. Rappeler le chantier perdu faute de site (dit au téléphone). Ne pas parler du SEO avant la diapositive 6.</div>
          <span class="help">Jamais envoyées à la fenêtre publique ni dans le PDF du support.</span></div>
      </div>`;
  return `<div class="page page-ed">${oppHeader('ss')}${ssBar('ss-editeur')}
  <div class="ed-h"><h2>Couvreurs — Site vitrine v3</h2><span class="faint sm">personnalisée pour Delorme · 1 présentation enregistrée du modèle</span><span class="sp"></span>
    <button class="btn btn-ghost btn-sm">${ic('history', 'i-sm')}Versions présentées</button><button class="btn btn-ghost btn-sm">${ic('file-down', 'i-sm')}PDF</button><a class="btn btn-secondary btn-sm" href="#/ss-apercu">${ic('maximize-2', 'i-sm')}Aperçu agrandi<span class="kbd-in">P</span></a>
    <span class="btn-group"><a class="btn btn-primary btn-sm" href="#/ss-presentateur">${ic('play', 'i-sm')}Présenter</a><button class="btn btn-primary btn-sm" aria-label="Choisir le mode">${ic('chevron-down', 'i-sm')}</button></span></div>
  <div class="editor" data-rz-scope>
    <div class="thumbs" aria-label="Diapositives"><div class="th-hd cap faint"><span>9 · 1 masquée</span><button class="icon-btn sm-i" data-toggle="thumbs-collapsed" aria-label="Replier les miniatures">${ic('panel-left-close', 'i-sm')}</button></div>
      ${names.map((l, i) => `<div class="thumb ${i === 3 ? 'sel' : ''}"><span class="tn">${i + 1}</span><div class="tmini">${slide(i, 'mini-s')}</div><span class="lbl">${l}</span></div>`).join('')}
      <div class="thumb hidden-s"><span class="tn">—</span><div class="tmini"><div class="slide mini-s ghost"><div class="sl-in"><div class="kick">Réalisations</div></div></div></div><span class="lbl">Réalisations vérifiées</span><span class="hid cap">Masquée : aucune réalisation vérifiée</span></div>
      <button class="btn btn-ghost btn-sm" style="width:100%">${ic('plus', 'i-sm')}Ajouter un bloc</button></div>
    ${rz('--thumbs-w', 140, 260, 1, 'Redimensionner les miniatures')}
    <div class="stage"><div class="stage-in">${slide(3)}</div><div class="stage-f cap faint"><span>Diapositive 4 sur 9 · Diagnostic</span><span class="sp"></span><span>${k('↑')}${k('↓')} diapositive · ${k('P')} aperçu</span></div></div>
    ${rz('--insp-w', 280, 420, -1, 'Redimensionner l’inspecteur')}
    <div class="insp">${insp}</div>
  </div></div>`;
}
function apercuOverlay() {
  return `<div class="overlay ov-dark" role="dialog" aria-modal="true" aria-label="Aperçu agrandi"><div class="apercu">
    <div class="ap-top"><span class="strong">Aperçu agrandi</span><span class="faint sm">tel que le verra le prospect · sans notes</span><span class="sp"></span><span class="sm muted">4 / 9</span><a class="icon-btn" href="#/ss-editeur" aria-label="Fermer (Échap)">${ic('x')}</a></div>
    <div class="ap-stage"><button class="icon-btn ap-nav" aria-label="Précédente">${ic('chevron-left')}</button>${slide(3)}<button class="icon-btn ap-nav" aria-label="Suivante">${ic('chevron-right')}</button></div>
    <div class="ap-strip">${[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => `<div class="ap-t ${i === 3 ? 'sel' : ''}">${slide(i, 'mini-s')}</div>`).join('')}</div></div></div>`;
}

/* ------------------------------------------------------------------ 14. Présentateur (v1.1) */
function ssPresentateur(lost) {
  return `<div class="bare"><div class="win">
    <div class="win-bar"><span class="tl"><i></i><i></i><i></i></span><span class="ttl">Signal Desk — Présentateur · Couverture Delorme</span>
      <span class="pill warn" title="Fonction prévue sous réserve de validation technique (lot 5). Rien ne garantit aujourd’hui que cette fenêtre est exclue d’une capture ou d’un partage d’écran entier.">${ic('shield-alert', 'i-sm')}Protection contre la capture : non vérifiée</span></div>
    <div class="presenter">
      <div class="pr-top"><span class="timer">12:34</span><span class="faint sm">écoulé · prévu 30 min</span><span class="sp"></span>
        ${lost ? `<span class="sync err">${ic('unplug', 'i-sm')}Fenêtre publique : synchronisation perdue</span>` : `<span class="sync ok"><span class="dot ok"></span>Fenêtre publique synchronisée · 4 / 9</span>`}
        <span class="pill">Mode deux écrans</span><span class="mock-tag">Maquette · données fictives</span></div>
      ${lost ? `<div class="pr-alert">${ic('triangle-alert')}<div><b>La fenêtre publique ne répond plus depuis 8 s.</b> Le prospect voit peut-être encore la diapositive 4 ; vos notes ne lui sont jamais transmises.
        <div class="row" style="margin-top:10px"><button class="btn btn-primary btn-sm">${ic('refresh-cw', 'i-sm')}Rétablir la fenêtre</button><button class="btn btn-secondary btn-sm">Écran noir côté prospect</button><button class="btn btn-secondary btn-sm">${ic('monitor', 'i-sm')}Passer en mode un écran sécurisé</button></div></div></div>` : `<div class="pr-share">${ic('monitor-up', 'i-sm')}Dans votre outil de visio, partagez la fenêtre « Signal Desk — Présentation », jamais l’écran entier : un partage d’écran entier ne peut pas être détecté.</div>`}
      <div class="pr-cur">${slide(3)}</div>
      <div class="pr-side">
        <div><div class="cap faint" style="margin-bottom:6px">Suivante · 5. Problématiques</div>${slide(4)}</div>
        <div class="pr-notes"><div class="row cap faint">${ic('lock', 'i-sm')}Notes privées · affichées ici seulement, jamais transmises à la fenêtre publique</div>
          <ul><li>Laisser parler sur le bouche-à-oreille.</li><li>Rappeler le chantier perdu faute de site (dit au téléphone).</li><li>Ne pas parler du SEO avant la diapositive 6.</li></ul></div>
      </div>
      <div class="pr-bot"><button class="btn btn-secondary">${ic('chevron-left')}Précédente</button><button class="btn btn-primary btn-lg">Suivante${ic('chevron-right')}</button>
        <span class="faint sm" style="margin-left:12px">${k('→')} ${k('Espace')} suivante · ${k('←')} précédente · ${k('4')} ${k('↵')} aller à · ${k('B')} écran noir · <a href="#/ss-mono-sortie" style="color:inherit">${k('Échap')} quitter</a></span>
        <span class="sp"></span><a class="btn btn-ghost btn-sm" href="#/ss-presentateur-perte">${ic('pen-line', 'i-sm')}Note de RDV</a><a class="btn btn-ghost btn-sm" href="#/ss-public">${ic('monitor')}Fenêtre publique</a></div>
    </div></div></div>`;
}
function ssPublic(wait) {
  return `<div class="bare"><div class="win">
    <div class="win-bar"><span class="tl"><i></i><i></i><i></i></span><span class="ttl">Signal Desk — Présentation</span><span class="cap faint">fenêtre à partager · aucune note · aucun contrôle</span></div>
    <div class="public-wrap">${wait ? `<div class="pub-wait"><div class="kick">Signal Digital</div><div>La présentation reprend dans un instant.</div></div>` : slide(3)}</div></div></div>`;
}

/* ------------------------------------------------------------------ 16. Offre (v1.1) */
/* Calcul fictif, reproduit à la main et ici : arrondi au centime « demi s’éloignant de zéro », comme money.ts */
const OFFER = (() => {
  const r2 = (x) => Math.sign(x) * Math.round(Math.abs(x) * 100 + 1e-9) / 100;
  const lines = [['Site artisan — 5 pages', 'Accueil, prestations, réalisations, zone d’intervention, contact', 1, 1490, 0], ['Fiche Google Business', 'Création et optimisation', 1, 99, 15]];
  const gross = lines.reduce((a, l) => a + l[2] * l[3], 0), disc = r2(lines.reduce((a, l) => a + (l[2] * l[3] * l[4]) / 100, 0)), net = r2(gross - disc);
  const dep = r2(net * 0.3), bal = r2(net - dep), mo = 49, months = 12;
  return { lines, gross, disc, net, dep, bal, mo, months, rec: mo * months, commit: r2(net + mo * months) };
})();
function offerSummary(client) {
  const o = OFFER;
  return `<div class="panel sum"><div class="panel-h"><b>${client ? 'Votre investissement' : 'Synthèse'}</b><span class="sp"></span><span class="cap faint">${client ? 'montants HT' : 'mis à jour en direct'}</span></div><div class="panel-b">
      <div class="sum-g">Prestations ponctuelles</div>
      <div class="r"><span class="muted">Total avant remise</span><span>${eur(o.gross)}</span></div>
      <div class="r"><span class="muted">Remise${client ? '' : ' (Fiche Google −15 %)'}</span><span>− ${eur(o.disc)}</span></div>
      <div class="r b"><span>Total ponctuel HT</span><span>${eur(o.net)}</span></div>
      <div class="r sub"><span class="muted">dont acompte à la signature, 30 %</span><span>${eur(o.dep)}</span></div>
      <div class="r sub"><span class="muted">dont solde à la mise en ligne</span><span>${eur(o.bal)}</span></div>
      <div class="sum-g">Mensualités</div>
      <div class="r"><span class="muted">Maintenance et hébergement</span><span>${eur(o.mo)} / mois</span></div>
      <div class="r sub"><span class="muted">durée initiale 12 mois, soit</span><span>${eur(o.rec)}</span></div>
      <div class="r t"><span>Engagement initial total</span><span>${eur(o.commit)}</span></div>
      <div class="cap faint" style="margin-top:4px">ponctuel + 12 mois de maintenance · TVA non applicable, art. 293 B du CGI</div>
      ${client ? '' : `<button class="btn btn-primary" style="width:100%;margin-top:14px">${ic('file-plus')}Préparer le devis (brouillon)</button>
      <div class="cap faint" style="margin-top:8px">Calcul repris du moteur de devis existant (acompte calculé sur le total TTC, ici égal au HT). La maintenance devient un contrat récurrent existant. Finalisation et envoi restent manuels.</div>`}
    </div></div>`;
}
function ssOffre() {
  const cat = [['Site artisan — 5 pages', '1 490 €', 'Adapté au téléphone, formulaire, optimisation de base', 1], ['Page supplémentaire', '180 €', 'Par page', 0], ['Fiche Google Business', '99 €', 'Création et optimisation', 1], ['SEO local', '249 €/mois', 'Sans engagement de durée', 0], ['Maintenance et hébergement', '49 €/mois', '12 mois', 1], ['Rédaction de contenus', '90 €/page', '', 0]];
  const o = OFFER;
  return `<div class="page">${oppHeader('ss')}${ssBar('ss-offre')}
  <div class="row" style="margin-bottom:14px"><h2>Offre pour Couverture Delorme</h2><span class="faint sm">pré-remplie d’après la découverte</span><span class="sp"></span>
    <div class="seg" role="group" aria-label="Affichage"><button aria-pressed="true">Vue interne</button><a href="#/ss-offre-client"><button aria-pressed="false">Vue client</button></a></div></div>
  <div class="cfg">
    <section class="cfg-cat"><div class="sec-h"><h3>Catalogue</h3><span class="meta">Paramètres › Catalogue</span></div><input class="input" placeholder="Rechercher une prestation" style="margin-bottom:8px">
      ${cat.map(([n, p, d, a]) => `<div class="cat-i ${a ? 'added' : ''}"><span class="${a ? 'strong' : ''}">${n}</span><span class="p">${a ? ic('check', 'i-sm acc') : ''} ${p}</span>${d ? `<span class="d">${d}</span>` : ''}</div>`).join('')}</section>
    <section>
      <div class="sec-h"><h3>Prestations ponctuelles</h3></div>
      <div class="line h"><span>Prestation</span><span style="text-align:right">Qté</span><span style="text-align:right">Prix unit. HT</span><span style="text-align:right">Remise</span><span style="text-align:right">Total HT</span><span></span></div>
      ${o.lines.map(([n, d, q, p, r]) => `<div class="line"><span><b>${n}</b><br><span class="faint cap">${d}</span></span><input class="input" value="${q}"><span class="num" style="text-align:right">${eur(p)}</span><div class="input-affix"><input class="input" value="${r}" ${r > 10 ? 'style="border-color:var(--warning)"' : ''}><span>%</span></div><span class="num strong" style="text-align:right">${eur(q * p * (1 - r / 100))}</span><button class="icon-btn" aria-label="Retirer">${ic('x', 'i-sm')}</button></div>`).join('')}
      <div class="banner warn" style="margin-top:10px">${ic('triangle-alert')}<span>Remise de 15 % sur la fiche Google, au-delà de votre limite de 10 % : confirmation exigée avant le devis.</span><button class="act btn btn-secondary btn-sm">Confirmer la remise</button></div>
      <div class="sec-h" style="margin-top:22px"><h3>Mensualités</h3><span class="meta">contrat récurrent, facturé chaque mois</span></div>
      <div class="line"><span><b>Maintenance et hébergement</b><br><span class="faint cap">12 mois, puis mensuel sans engagement</span></span><input class="input" value="12"><span class="num" style="text-align:right">49,00 €</span><div class="input-affix"><input class="input" value="0"><span>%</span></div><span class="num strong" style="text-align:right">49,00 € / mois</span><button class="icon-btn" aria-label="Retirer">${ic('x', 'i-sm')}</button></div>
      <div class="row gap4" style="margin-top:20px;align-items:flex-end">
        <div class="field"><label>Acompte à la signature</label><div class="seg"><button aria-pressed="false">0 %</button><button aria-pressed="true">30 %</button><button aria-pressed="false">50 %</button></div></div>
        <div class="field" style="flex:1"><label>Modalités</label><select class="select"><option>Virement · solde à la mise en ligne · 30 jours</option></select></div></div>
      <div class="int-note cap">${ic('lock', 'i-sm')} Interne, jamais affiché en vue client : limite de remise, catalogue, notes de découverte (« budget non renseigné »).</div>
    </section>
    <aside class="sum-col">${offerSummary(false)}</aside>
  </div></div>`;
}
function ssOffreClient() {
  const o = OFFER;
  return `<div class="page">${oppHeader('ss')}${ssBar('ss-offre')}
  <div class="row" style="margin-bottom:14px"><h2>Offre pour Couverture Delorme</h2><span class="sp"></span>
    <div class="seg" role="group" aria-label="Affichage"><a href="#/ss-offre"><button aria-pressed="false">Vue interne</button></a><button aria-pressed="true">Vue client</button></div>
    <a class="btn btn-primary btn-sm" href="#/ss-public">${ic('monitor-up', 'i-sm')}Afficher dans la fenêtre publique</a></div>
  <div class="client-frame"><div class="cf-bar cap">${ic('eye', 'i-sm')}Vue client : uniquement les informations commerciales destinées au prospect · aucune limite de remise, aucune note, aucun catalogue</div>
    <div class="cf-body">
      <div class="cf-main">
        <div class="kick-l">Proposition · Signal Digital</div><h2 class="cf-t">Site artisan et fiche Google pour Couverture Delorme</h2>
        <div class="cf-lines">${o.lines.map(([n, d, q, p, r]) => `<div class="cf-l"><div><b>${n}</b><div class="muted sm">${d}</div></div><div class="num right">${r ? `<span class="faint sm strike">${eur(q * p)}</span> ` : ''}<b>${eur(q * p * (1 - r / 100))}</b>${r ? `<div class="cap acc">remise ${r} %</div>` : ''}</div></div>`).join('')}
          <div class="cf-l"><div><b>Maintenance et hébergement</b><div class="muted sm">Mises à jour, sauvegardes, hébergement · 12 mois, puis sans engagement</div></div><div class="num right"><b>49,00 € / mois</b></div></div></div>
        <div class="cf-steps sm"><div><span class="n">1</span>Signature · acompte ${eur(o.dep)}</div><div><span class="n">2</span>Maquette validée par vous</div><div><span class="n">3</span>Mise en ligne · solde ${eur(o.bal)}</div><div><span class="n">4</span>Maintenance · ${eur(o.mo)} / mois</div></div>
      </div>
      <aside>${offerSummary(true)}</aside>
    </div></div></div>`;
}

/* ------------------------------------------------------------------ Index, routes, interactions */
/* ================================================================== Phase 3.2 — modules restants (données fictives cohérentes, 28/12/2026) */
/* Provenance d’une donnée : réel (issu des documents), saisi (manuel), estimation (calculée, jamais garantie) */
const PROV = { r: ['Réel', 'issu des documents et paiements enregistrés'], s: ['Saisi', 'saisi manuellement par vous'], e: ['Estimation', 'calculée, non garantie'] };
const prov = (t) => `<span class="prov ${t}" title="${PROV[t][0]} : ${PROV[t][1]}">${PROV[t][0]}</span>`;
const provLegend = () => `<div class="prov-l cap">${prov('r')} documents et paiements enregistrés ${prov('s')} saisie manuelle ${prov('e')} calcul, jamais un résultat garanti</div>`;
const tabsNav = (items, cur) => `<nav class="tabs">${items.map(([id, l, n, to]) => `<a ${to ? `href="#/${to}"` : ''} aria-selected="${id === cur}">${l}${n !== undefined && n !== '' ? ` <span class="cnt">${n}</span>` : ''}</a>`).join('')}</nav>`;
const pct = (a, b) => Math.round((a / b) * 100);
const bar = (p, cls = '') => `<div class="bar ${cls}"><i style="width:${Math.min(100, p)}%"></i></div>`;

/* ------------------------------------------------------------------ Objectifs — Suivi */
/* Décembre 2026 au 28/12. Jours ouvrés restants : 29, 30, 31/12 = 3. */
const OBJ_M = [
  // indicateur, réalisé, objectif, unité, provenance, pied, projection
  ['CA signé', 3480, 6000, '€', 'r', '2 devis acceptés : Boulangerie Coste 1 990 €, Menuiserie Arnaud 1 490 €', 'Projection linéaire au 31/12 : ≈ 3 853 €'],
  ['CA facturé', 2370, 5000, '€', 'r', '6 factures émises en décembre (acomptes, solde, abonnements, page supplémentaire)', 'Aucune facture prévue avant le 31/12'],
  ['CA encaissé', 2190, 5000, '€', 'r', '5 paiements enregistrés · 990 € échus non réglés (F-2026-0014)', '2 190 € daté · 3 180 € si F-2026-0014 est réglée'],
  ['Revenus récurrents', 103, 150, '€/mois', 'r', '2 abonnements actifs : Domaine Morin 49 €, Hôtel des Remparts 54 €', '201 €/mois si les 2 maintenances proposées sont acceptées'],
  ['Nouveaux clients', 1, 2, '', 'r', 'Menuiserie Arnaud (11/12)', 'Aucune signature prévue avant le 31/12'],
  ['RDV qualifiés', 3, 8, '', 'r', '3 RDV qualifiés sur 5 tenus · 3 RDV planifiés d’ici le 31/12, non comptés tant qu’ils ne sont pas qualifiés', 'Au plus 6 si les 3 RDV planifiés sont qualifiés'],
  ['Devis envoyés', 5, 8, '', 'r', 'dont 1 à 0 € (partenariat Fleurs de Louise)', '1 devis en brouillon (Garage Pernot)'],
  ['Signatures', 2, 4, '', 'r', 'Boulangerie Coste, Menuiserie Arnaud', 'Aucune signature prévue avant le 31/12'],
];
const fmtV = (v, u) => (u === '€' ? eur(v, 0) : u === '€/mois' ? `${eur(v, 0)}/mois` : String(v));
function objHead(tab) {
  return `<div class="ph"><div><h1>Objectifs</h1><div class="sub">Pilotage de l’activité · réalisé calculé depuis vos devis, factures, paiements et rendez-vous · aucune estimation n’est un résultat garanti</div></div>
    <div class="ph-act"><div class="seg" role="group" aria-label="Période"><button aria-pressed="true">Mois</button><button>Trimestre</button><button>Année</button></div><a class="btn btn-primary" href="#/objectifs-plan">${ic('calculator')}Planifier janvier</a></div></div>
  ${tabsNav([['suivi', 'Suivi', 'déc. 2026', 'objectifs'], ['plan', 'Plan et effort', 'janv. 2027', 'objectifs-plan'], ['hist', 'Historique', '6 mois', 'objectifs']], tab)}`;
}
function objectifs() {
  const hist = [['Juil.', 2980, 4000], ['Août', 1490, 4000], ['Sept.', 4470, 5000], ['Oct.', 3980, 5000], ['Nov.', 4690, 6000], ['Déc.', 3480, 6000]];
  const mx = 6000;
  return `<div class="page">${objHead('suivi')}
  <div class="row obj-period"><b>Décembre 2026</b><span class="faint">· au lundi 28/12 · 3 jours ouvrés restants</span><span class="sp"></span>${provLegend()}</div>
  <div class="obj-grid">${OBJ_M.map(([l, v, t, u, p, foot, proj]) => { const pc = pct(v, t); return `
    <div class="objc"><div class="row objc-h"><span>${l}</span><span class="sp"></span>${prov(p)}</div>
      <div class="row objc-v"><span class="num ${u === '€/mois' ? 'mo' : ''}">${fmtV(v, u)}</span><span class="faint num">/ ${fmtV(t, u)}</span><span class="sp"></span><span class="num strong">${pc} %</span></div>
      ${bar(pc, pc >= 100 ? 'ok' : '')}
      <div class="cap faint objc-f">${foot}</div>
      <div class="cap objc-p">${ic('trending-up', 'i-sm')}<span>${proj}${/≈|si |Au plus/.test(proj) ? ' ' + prov('e') : ''}</span></div></div>`; }).join('')}</div>

  <div class="grid-2">
    <section>
      <div class="sec-h"><h2>Recommandations</h2><span class="meta">calculées automatiquement · aucune action lancée sans vous</span></div>
      <div class="acts reco">
        <div class="act-r"><span class="act-ic">${ic('receipt-text', 'i-sm')}</span><span><span class="act-t">Relancer la facture F-2026-0014 (990 €, échue depuis 12 j)</span><span class="act-d">Encaissé : 2 190 € → 3 180 € si elle est réglée. Relance 1 préparée, à relire.</span></span><a class="btn btn-secondary btn-sm" href="#/facture">Préparer</a></div>
        <div class="act-r"><span class="act-ic">${ic('repeat', 'i-sm')}</span><span><span class="act-t">Proposer la maintenance à Boulangerie Coste et Menuiserie Arnaud</span><span class="act-d">À leur mise en ligne (15/01 et 08/02). Récurrent : 103 → 201 €/mois si acceptées (objectif 150).</span></span><a class="btn btn-ghost btn-sm" href="#/client">Voir</a></div>
        <div class="act-r"><span class="act-ic">${ic('handshake', 'i-sm')}</span><span><span class="act-t">Relancer Piscines du Val (4 200 €, sans activité depuis 14 j)</span><span class="act-d">Signature prévue le 15/01 : aucun effet attendu sur décembre, mais 65 % du pipeline pondéré de janvier (3 360 € sur 5 152,80 €).</span></span><a class="btn btn-ghost btn-sm" href="#/opportunites">Voir</a></div>
      </div>
      <div class="banner info" style="margin-top:16px">${ic('info')}<span>CA signé : il reste 2 520 € à signer en 3 jours ouvrés et aucune affaire n’a de signature prévue d’ici le 31/12. L’objectif de décembre ne sera probablement pas atteint ; c’est une lecture des données, pas une prévision certaine.</span></div>
    </section>
    <aside class="stack-l">
      <section>
        <div class="sec-h"><h2>CA signé · 6 mois</h2><span class="meta">réalisé et objectif</span></div>
        <div class="hbars" role="img" aria-label="CA signé par mois et objectif, de juillet à décembre 2026">${hist.map(([m, v, t]) => `
          <div class="hb"><span class="hb-m">${m}</span><span class="hb-t"><i style="width:${(v / mx) * 100}%"></i><b style="left:${(t / mx) * 100}%" title="Objectif ${eur(t, 0)}"></b></span><span class="num hb-v">${eur(v, 0)}</span><span class="faint num hb-p">${pct(v, t)} %</span></div>`).join('')}</div>
        <div class="cap faint" style="margin-top:8px">Trait vertical : objectif du mois. Décembre : montant à date.</div>
      </section>
      <section>
        <div class="sec-h"><h2>Périodes longues</h2></div>
        <div class="obj"><div class="row sm"><span>T4 2026 · CA signé</span><span class="sp"></span><span class="num strong">12 150 € <span class="faint">/ 17 000 €</span></span></div>${bar(71.5)}<div class="cap faint">72 % · octobre 3 980 €, novembre 4 690 €, décembre 3 480 € à date</div></div>
        <div class="obj"><div class="row sm"><span>Année 2026 · CA signé</span><span class="sp"></span><span class="num strong">21 090 € <span class="faint">/ 24 000 €</span></span></div>${bar(87.9)}<div class="cap faint">88 % · activité suivie depuis juillet 2026</div></div>
      </section>
    </aside>
  </div></div>`;
}

/* ------------------------------------------------------------------ Objectifs — Plan et calculateur d’effort (janvier 2027) */
/* Calcul : reste = 8 000 − 0 − 5 152,80 = 2 847,20 ; clients ⌈2 847,20 / 1 745⌉ = 2 ; RDV ⌈2 / 0,35⌉ = 6 ; réponses ⌈6 / 0,5⌉ = 12 ; messages ⌈12 / 0,07⌉ = 172 ; 172 / 20 j = 8,6 → 9 par jour */
function objectifsPlan(brut = false) {
  const hyp = [
    ['Panier moyen', '1 745 €', 's', 'Valeur mesurée non proposée : 8 affaires gagnées seulement (seuil de fiabilité : 10).'],
    ['RDV qualifié → signature', '35 %', 's', 'Mesuré : 2 sur 3 RDV qualifiés. Échantillon insuffisant, non proposé.'],
    ['Réponse positive → RDV qualifié', '50 %', 's', 'Mesuré : 3 sur 5. Échantillon insuffisant, non proposé.'],
    ['Taux de réponse positive', '7 %', 's', 'Proposé : 7,1 % mesuré sur 70 premiers emails (14 au 28/12).', true],
  ];
  const steps = brut ? [['Reste à signer', '8 000 €', 'objectif entier, aucun pipeline déduit'], ['Clients', '5', '⌈8 000 ÷ 1 745⌉'], ['RDV qualifiés', '15', '⌈5 ÷ 35 %⌉'], ['Réponses positives', '30', '⌈15 ÷ 50 %⌉'], ['Premiers messages', '429', '⌈30 ÷ 7 %⌉'], ['Par jour ouvré', '22', '429 ÷ 20 j = 21,5 · plafond 20 dépassé']] : [['Reste à signer', '2 847,20 €', '8 000 − 5 152,80 de pipeline pondéré'], ['Clients', '2', '⌈2 847,20 ÷ 1 745⌉'], ['RDV qualifiés', '6', '⌈2 ÷ 35 %⌉'], ['Réponses positives', '12', '⌈6 ÷ 50 %⌉'], ['Premiers messages', '172', '⌈12 ÷ 7 %⌉'], ['Par jour ouvré', '9', '172 ÷ 20 j = 8,6 · plafond 20']];
  const weeks = brut ? [['S1 · 04–08/01', 100, 8, 4], ['S2 · 11–15/01', 100, 8, 4], ['S3 · 18–22/01', 100, 7, 4], ['S4 · 25–29/01', 100, 7, 3]] : [['S1 · 04–08/01', 43, 3, 2], ['S2 · 11–15/01', 43, 3, 1], ['S3 · 18–22/01', 43, 3, 2], ['S4 · 25–29/01', 43, 3, 1]];
  return `<div class="page">${objHead('plan')}
  <div class="grid-2b">
    <section>
      <div class="sec-h"><h2>Objectifs de janvier 2027</h2><span class="meta">mensuel · modifiable</span></div>
      <div class="form-g">
        <div class="field"><label>CA signé</label><div class="input-affix"><input class="input num" value="8 000"><span>€</span></div></div>
        <div class="field"><label>CA encaissé</label><div class="input-affix"><input class="input num" value="6 000"><span>€</span></div></div>
        <div class="field"><label>Revenus récurrents</label><div class="input-affix"><input class="input num" value="200"><span>€/mois</span></div></div>
        <div class="field"><label>Nouveaux clients</label><input class="input num" value="2"></div>
        <div class="field"><label>RDV qualifiés</label><input class="input num" value="6"><span class="help">aligné sur le calcul ci-dessous</span></div>
        <div class="field"><label>Jours travaillés</label><input class="input num" value="20"><span class="help">1er janvier férié</span></div>
      </div>

      <div class="sec-h" style="margin-top:24px"><h2>Hypothèses</h2><span class="meta">chaque valeur indique sa source</span></div>
      <table class="tbl"><tbody>${hyp.map(([l, v, p, why, proposed]) => `<tr><td class="main-c">${l}<span class="sub">${why}</span></td><td class="num strong">${v}</td><td>${prov(p)}</td><td class="right">${proposed ? `<button class="btn btn-secondary btn-sm">Utiliser 7,1 %</button>` : ''}</td></tr>`).join('')}</tbody></table>

      <div class="sec-h" style="margin-top:24px"><h2>Calculateur d’effort</h2><span class="meta">en remontant depuis l’objectif ${prov('e')}</span><div class="seg act"><a class="segl" href="#/objectifs-plan" aria-pressed="${!brut}">Pipeline déduit</a><a class="segl" href="#/objectifs-plan-brut" aria-pressed="${brut}">Sans déduction</a></div></div>
      <div class="effort">${steps.map(([l, v, f], i) => `<div class="ef ${i === 5 ? (brut ? 'last over' : 'last') : ''}"><div class="cap faint">${l}</div><div class="num ef-v">${v}</div><div class="cap faint">${f}</div></div>`).join('<span class="ef-arrow">' + ic('chevron-right', 'i-sm') + '</span>')}</div>
      ${brut ? `<div class="banner warn" style="margin-top:16px">${ic('triangle-alert')}<span><b>Scénario prudent : aucune affaire en cours n’est comptée.</b> Il faudrait 429 premiers messages, soit 22 par jour : au-dessus du plafond de 20, qui <b>n’est pas modifié</b>. Au plafond, 400 messages couvrent 93 % du besoin. Leviers proposés : relancer les devis en cours, recontacter les anciens clients et partenaires, viser un panier plus élevé (site + maintenance).</span></div>` : `<div class="banner warn" style="margin-top:16px">${ic('triangle-alert')}<span><b>Dépendance forte au pipeline.</b>  3 360 € viennent de Piscines du Val (sans activité depuis 14 j). Sans cette affaire : reste 6 207,20 €, soit 4 clients, 12 RDV qualifiés, 24 réponses positives, 343 premiers messages, 18 par jour (plafond 20 respecté).</span></div><div class="cap faint" style="margin-top:6px">Scénario prudent « Sans déduction » : 22 premiers messages par jour (plafond 20 dépassé, leviers proposés).</div>`}

      <div class="sec-h" style="margin-top:24px"><h2>Décomposition</h2><span class="meta">hebdomadaire · rythme cible, pas un engagement</span></div>
      <table class="tbl"><thead><tr><th>Semaine</th><th class="num">Premiers messages</th><th class="num">Réponses +</th><th class="num">RDV qualifiés</th></tr></thead><tbody>
        ${weeks.map(([w, m, r, d]) => `<tr><td class="main-c">${w}</td><td class="num">${m}</td><td class="num">${r}</td><td class="num">${d}</td></tr>`).join('')}
        <tr class="tot"><td class="main-c">Janvier</td><td class="num strong">${brut ? '400 sur 429' : 172}</td><td class="num strong">${brut ? 30 : 12}</td><td class="num strong">${brut ? 15 : 6}</td></tr></tbody></table>
      <div class="cap faint" style="margin-top:6px">${brut ? 'Jour type au plafond : approuver 20 premiers messages préparés par l’agent, traiter les réponses classées, relancer les devis en cours.' : 'Jour type : approuver 9 premiers messages préparés par l’agent, traiter les réponses classées, 1 relance de devis, au plus 10 appels.'}</div>
    </section>
    <aside class="stack-l">
      <section>
        <div class="sec-h"><h2>${brut ? 'Pipeline en cours' : 'Pipeline déduit'}</h2><span class="meta">${brut ? 'non déduit dans ce scénario' : 'signature prévue en janvier'}</span></div>
        <table class="tbl compact"><tbody>
          <tr><td class="main-c">Piscines du Val<span class="sub">Négociation · 80 % · prévue 15/01</span></td><td class="num">3 360,00 €</td></tr>
          <tr><td class="main-c">Cabinet Roussel<span class="sub">Offre envoyée · 60 % · prévue 20/01</span></td><td class="num">1 792,80 €</td></tr>
          <tr class="tot"><td class="main-c">${brut ? 'Pondéré (non déduit)' : 'Pondéré déduit'}</td><td class="num strong">5 152,80 €</td></tr></tbody></table>
        <div class="cap faint" style="margin-top:8px">Seules les affaires à l’offre ou en négociation sont déduites. Couverture Delorme (RDV planifié, 30 %) ne l’est pas.</div>
      </section>
      <section>
        <div class="sec-h"><h2>Prévision de janvier</h2>${prov('e')}</div>
        <div class="kv"><dt>CA signé probable</dt><dd class="num">5 152,80 € pondéré</dd><dt>Encaissements datés</dt><dd class="num">1 676 € <span class="faint">(solde Coste 1 393 €, F-2026-0020 180 €, abonnements 103 €)</span></dd><dt>Récurrent</dt><dd class="num">103 €/mois, 201 € si maintenances acceptées</dd></div>
        <div class="cap faint" style="margin-top:10px">Fondée sur les données disponibles. Elle change dès qu’une donnée change et ne garantit aucun résultat.</div>
      </section>
      <section>
        <div class="sec-h"><h2>Garde-fou</h2></div>
        <div class="cap muted">Si le rythme dépasse le plafond de 20 nouveaux contacts par jour, Signal Desk propose des leviers (panier, partenaires, anciens clients, récurrent, échéance). <b>Le plafond n’est jamais modifié.</b></div>
      </section>
      <button class="btn btn-primary" style="width:100%" data-toast="Plan de janvier enregistré · objectifs suivis à partir du 01/01">Enregistrer le plan</button>
    </aside>
  </div></div>`;
}

/* ------------------------------------------------------------------ Clients — liste */
const CLIENTS = [
  ['Boulangerie Coste', 'Dijon', 'Client actif', 'ok', 2980, 597, '990 € en retard', 'err', '1 en cours', '—', 'Relancer F-2026-0014'],
  ['Menuiserie Arnaud', 'Is-sur-Tille', 'Client actif', 'ok', 1490, 447, '—', '', 'à démarrer 04/01', '—', 'Lancement le 04/01'],
  ['Hôtel des Remparts', 'Beaune', 'Client actif', 'ok', 1670, 1598, '180 € à échoir', '', '—', '54 €/mois', 'Facture récurrente 01/01'],
  ['Domaine Morin', 'Nuits-Saint-Georges', 'Client actif', 'ok', 1490, 1588, '—', '', '—', '49 €/mois', 'Renouvellement domaine 12/02'],
  ['Couverture Delorme', 'Beaune', 'Prospect validé', 'info', null, 0, '—', '', '—', '—', 'RDV jeu. 31/12 11:00'],
  ['Garage Pernot', 'Dijon', 'Prospect validé', 'info', null, 0, '—', '', '—', '—', 'RDV aujourd’hui 17:30'],
  ['Fleurs de Louise', 'Dijon', 'Partenaire', 'acc', 0, 0, '—', '', '—', '—', 'Signer l’offre gracieuse'],
];
function clients() {
  return `<div class="page">
  <div class="ph"><div><h1>Clients</h1><div class="sub">Une seule fiche par entreprise : la piste validée, ses opportunités et le client sont la même fiche, sans copie</div></div>
    <div class="ph-act"><button class="btn btn-primary">${ic('plus')}Nouvelle entreprise</button></div></div>
  ${tabsNav([['tous', 'Toutes', 12], ['pv', 'Prospects validés', 4], ['ca', 'Clients actifs', 4], ['anc', 'Anciens clients', 1], ['par', 'Partenaires', 1]], 'tous')}
  <div class="filters"><input class="input fsearch" placeholder="Rechercher une entreprise, un contact, un SIREN"><span class="fchip">Ville : <b>Toutes</b></span><span class="fchip">Avec créances</span><span class="sp"></span><span class="faint sm">7 sur 12 · tri : prochaine action</span></div>
  <table class="tbl"><thead><tr><th>Entreprise</th><th>Relation</th><th class="num">Signé 2026</th><th class="num">Encaissé 2026</th><th>Créances</th><th>Projets</th><th>Récurrent</th><th>Prochaine action</th></tr></thead><tbody>
    ${CLIENTS.map(([n, v, st, tone, s, e, cr, crt, pj, rec, nx], i) => `<tr class="click ${i === 0 ? 'sel' : ''}" onclick="location.hash='#/client'"><td class="main-c">${n}<span class="sub">${v}</span></td><td><span class="pill ${tone}">${st}</span></td><td class="num">${s === null ? '<span class="faint">—</span>' : eur(s, 0)}</td><td class="num">${eur(e, 0)}</td><td>${crt ? `<span class="pill ${crt}">${cr}</span>` : `<span class="${cr === '—' ? 'faint' : ''}">${cr}</span>`}</td><td>${pj}</td><td class="num">${rec}</td><td>${nx}</td></tr>`).join('')}
  </tbody></table>
  <div class="cap faint" style="margin-top:10px">Montants HT, TVA non applicable (art. 293 B du CGI). « Signé » = devis acceptés ; « Encaissé » = paiements enregistrés.</div>
</div>`;
}

/* ------------------------------------------------------------------ Client 360° — Boulangerie Coste */
/* Signé : D-2026-0021 990 € (06/11) + D-2026-0026 1 990 € (03/12) = 2 980 € ; facturé : F-2026-0014 990 + F-2026-0018 597 = 1 587 € ; encaissé : 597 € ; créance : 990 € */
function client() {
  return `<div class="page">
  <div class="crumb"><a href="#/clients">Clients</a>${ic('chevron-right', 'i-sm')}<a href="#/clients">Clients actifs</a></div>
  <div class="ph"><div><h1>Boulangerie Coste</h1><div class="sub row"><span class="pill ok">Client actif</span><span class="faint">·</span>EURL · Dijon<span class="faint">·</span>client depuis le 06/11/2026<span class="faint">·</span>source : formulaire du site, 28/10</div></div>
    <div class="ph-act"><button class="btn btn-ghost" aria-label="Plus d’actions">${ic('ellipsis')}</button><button class="btn btn-secondary">${ic('mail', 'i-sm')}Écrire</button><button class="btn btn-primary">${ic('plus')}Nouvelle opportunité</button></div></div>
  <div class="facts f5">
    <div class="fact"><div class="l">CA signé</div><div class="v num">2 980 €</div><div class="h">2 devis acceptés</div></div>
    <div class="fact"><div class="l">Facturé</div><div class="v num">1 587 €</div><div class="h">reste 1 393 € (solde)</div></div>
    <div class="fact"><div class="l">Encaissé</div><div class="v num">597 €</div><div class="h">acompte du 10/12</div></div>
    <div class="fact"><div class="l">Créances</div><div class="v num err-t">990 €</div><div class="h">F-2026-0014 · échue depuis 12 j</div></div>
    <div class="fact"><div class="l">Récurrent</div><div class="v">Aucun</div><div class="h">maintenance à proposer</div></div>
  </div>
  ${tabsNav([['vue', 'Vue d’ensemble'], ['act', 'Activité', 18], ['aff', 'Affaires et projets', 3], ['doc', 'Documents', 7], ['fac', 'Facturation', 3]], 'vue')}
  <div class="grid-2b">
    <section>
      <div class="sec-h"><h2>Prochaines actions</h2><span class="meta">3</span></div>
      <div class="acts">
        <a class="act-r compact" href="#/facture"><span class="act-ic">${ic('receipt-text', 'i-sm')}</span><span><span class="act-t">Relancer la facture F-2026-0014</span><span class="act-d"> · 990,00 € · relance 1 préparée, à valider</span></span><span class="pill err">En retard</span></a>
        <a class="act-r compact" href="#/projet"><span class="act-ic">${ic('image', 'i-sm')}</span><span><span class="act-t">Photos de la boutique</span><span class="act-d"> · attendues depuis le 09/12 · bloque la tâche « Contenus »</span></span><span class="pill warn">Client</span></a>
        <a class="act-r compact" href="#/projet"><span class="act-ic">${ic('rocket', 'i-sm')}</span><span><span class="act-t">Mise en ligne du site</span><span class="act-d"> · prévue le 15/01 · solde de 1 393 € à facturer alors</span></span><span class="faint sm">15/01</span></a>
      </div>

      <div class="sec-h" style="margin-top:24px"><h2>Projets</h2><span class="meta">1 en cours · 1 terminé</span></div>
      <table class="tbl"><tbody>
        <tr class="click" onclick="location.hash='#/projet'"><td class="main-c">Refonte site vitrine<span class="sub">Intégration · 3 tâches sur 9 · mise en ligne 15/01</span></td><td>${bar(67)}<span class="cap faint">21 h 30 / 32 h</span></td><td class="num">1 990 €</td><td><span class="pill acc">En cours</span></td></tr>
        <tr><td class="main-c">Audit SEO et fiche Google<span class="sub">terminé le 14/11</span></td><td class="cap faint">6 h</td><td class="num">990 €</td><td><span class="pill">Terminé</span></td></tr>
      </tbody></table>

      <div class="sec-h" style="margin-top:24px"><h2>Prestations souscrites</h2></div>
      <table class="tbl compact"><thead><tr><th>Prestation</th><th>Devis</th><th>Type</th><th class="num">Montant HT</th></tr></thead><tbody>
        <tr><td class="main-c">Site artisan — 5 pages</td><td>D-2026-0026</td><td>ponctuel</td><td class="num">1 490,00 €</td></tr>
        <tr><td class="main-c">Commande en ligne (retrait en boutique)</td><td>D-2026-0026</td><td>ponctuel</td><td class="num">500,00 €</td></tr>
        <tr><td class="main-c">Audit SEO</td><td>D-2026-0021</td><td>ponctuel</td><td class="num">390,00 €</td></tr>
        <tr><td class="main-c">Optimisation fiche Google Business</td><td>D-2026-0021</td><td>ponctuel</td><td class="num">600,00 €</td></tr>
      </tbody></table>

      <div class="sec-h" style="margin-top:24px"><h2>Fidélisation et ventes additionnelles</h2><span class="meta">recommandations automatiques · à décider</span></div>
      <div class="acts reco">
        <div class="act-r"><span class="act-ic">${ic('repeat', 'i-sm')}</span><span><span class="act-t">Maintenance et hébergement · 49 €/mois</span><span class="act-d">À proposer à la mise en ligne (15/01) : site avec commande en ligne, mises à jour nécessaires.</span></span><button class="btn btn-ghost btn-sm">Planifier</button></div>
        <div class="act-r"><span class="act-ic">${ic('star', 'i-sm')}</span><span><span class="act-t">Avis Google après la mise en ligne</span><span class="act-d">Fiche optimisée le 14/11 ; aucune campagne d’avis en place (constat de l’audit).</span></span><button class="btn btn-ghost btn-sm">Planifier</button></div>
      </div>
    </section>
    <aside class="stack-l">
      <section>
        <div class="kv" style="margin-bottom:16px"><dt>Forme</dt><dd>EURL · SIREN 900 000 204 (fictif)</dd><dt>Activité</dt><dd>Boulangerie-pâtisserie, 2 boutiques</dd><dt>Site</dt><dd>boulangerie-coste.fr</dd></div>
        <div class="sec-h"><h2>Contacts</h2><button class="act btn btn-ghost btn-sm">${ic('plus', 'i-sm')}</button></div>
        <div class="ct"><b>Claire Coste</b> <span class="faint">· gérante · décisionnaire</span><div class="sm muted">contact@boulangerie-coste.fr · 03 80 00 00 21</div></div>
        <div class="ct"><b>Marc Coste</b> <span class="faint">· associé · contenus et photos</span><div class="sm muted">03 80 00 00 22</div></div>
      </section>
      <section>
        <div class="sec-h"><h2>Échéances</h2></div>
        <div class="kv"><dt>F-2026-0014</dt><dd><span class="err-t">990,00 € · échue le 16/12</span></dd><dt>Solde refonte</dt><dd>1 393,00 € · à la mise en ligne</dd><dt>Nom de domaine</dt><dd>renouvellement 03/12/2027</dd></div>
      </section>
      <section>
        <div class="sec-h"><h2>Documents</h2><span class="meta">7</span></div>
        <div class="docs sm">
          <div class="row">${ic('signature', 'i-sm')}<span>Contrat de prestation · signé 03/12</span><span class="sp"></span>${ic('lock', 'i-sm faint')}</div>
          <div class="row">${ic('file-check', 'i-sm')}<span>D-2026-0026 · accepté 03/12 · signature</span></div>
          <div class="row">${ic('file-check', 'i-sm')}<span>D-2026-0021 · accepté 06/11</span></div>
          <div class="row">${ic('receipt-text', 'i-sm')}<span>F-2026-0018 · acompte · payée</span></div>
          <div class="row">${ic('receipt-text', 'i-sm')}<span>F-2026-0014 · en retard</span></div>
          <div class="row">${ic('file-image', 'i-sm')}<span>Maquette accueil v2.pdf · validée 18/12</span></div>
          <div class="row">${ic('file-text', 'i-sm')}<span>Rapport d’audit SEO.pdf</span></div>
        </div>
      </section>
      <section>
        <div class="sec-h"><h2>Activité récente</h2><a class="act btn btn-ghost btn-sm">Tout${ic('chevron-right', 'i-sm')}</a></div>
        <div class="tl">
          <div class="t">${ic('mail')}<span>Relance « photos de la boutique » envoyée par vous</span><span class="cap faint">22/12</span></div>
          <div class="t">${ic('circle-check')}<span>Maquette validée par Claire Coste</span><span class="cap faint">18/12</span></div>
          <div class="t">${ic('bell')}<span>Rappel avant échéance F-2026-0014</span><span class="cap faint">13/12</span></div>
          <div class="t">${ic('wallet')}<span>Paiement reçu · 597,00 € · virement</span><span class="cap faint">10/12</span></div>
          <div class="t">${ic('signature')}<span>Devis D-2026-0026 signé à l’écran</span><span class="cap faint">03/12</span></div>
        </div>
      </section>
    </aside>
  </div></div>`;
}
/* ------------------------------------------------------------------ Projets — vue globale (Kanban par statut) */
function projHead(view) {
  return `<div class="ph"><div><h1>Projets</h1><div class="sub">2 actifs · 6 tâches cette semaine (9 h estimées) · 1 tâche en retard (attente client)</div></div>
    <div class="ph-act"><div class="seg" role="group" aria-label="Vue"><a class="segl" href="#/projets" aria-pressed="${view === 'kb'}">${ic('kanban', 'i-sm')}Kanban</a><a class="segl" href="#/projets-liste" aria-pressed="${view === 'list'}">${ic('list', 'i-sm')}Liste</a></div>
      <a class="btn btn-secondary" href="#/projets-modeles">${ic('copy', 'i-sm')}Modèles</a><button class="btn btn-primary">${ic('plus')}Nouveau projet</button></div></div>
  <div class="renew"><span class="cap faint">${ic('repeat', 'i-sm')} Maintenance et renouvellements · 60 jours</span>
    <span class="rn"><b>Domaine Morin</b> maintenance 49 €/mois · facture du 01/01 préparée</span>
    <span class="rn"><b>Hôtel des Remparts</b> maintenance 54 €/mois · facture du 01/01 préparée</span>
    <span class="rn"><b>domaine-morin.fr</b> renouvellement du domaine le 12/02 ${prov('s')}</span></div>`;
}
const PJ = [
  ['À démarrer', [['Site artisan — 5 pages', 'Menuiserie Arnaud', '1 490 €', '0 / 8 tâches', 'Lancement lun. 04/01', '', 0]]],
  ['En cours', [['Refonte site vitrine', 'Boulangerie Coste', '1 990 €', '3 / 9 tâches · 1 en retard', 'Mise en ligne 15/01', 'late', 67]]],
  ['En attente du client', []],
  ['À valider', []],
  ['Terminé · 60 j', [['Page « Séminaires »', 'Hôtel des Remparts', '180 €', '4 / 4 tâches', 'Livrée le 21/12', '', 100], ['Site vitrine', 'Domaine Morin', '1 490 €', '8 / 8 tâches', 'Mis en ligne le 28/11', '', 100], ['Audit SEO et fiche Google', 'Boulangerie Coste', '990 €', '5 / 5 tâches', 'Terminé le 14/11', '', 100]]],
];
function projets() {
  return `<div class="page full"><div class="pipe-h">${projHead('kb')}</div>
  <div class="board pj-board">${PJ.map(([st, cards]) => `<div class="col"><div class="col-h"><b>${st}</b><span class="n">${cards.length}</span></div>
    ${cards.length ? cards.map(([t, c, a, tk, nx, late, p]) => `<a class="card" href="#/projet"><div class="card-t">${t}</div><div class="card-c">${c}</div>
      <div class="card-m"><span class="amt">${a}</span><span class="sp"></span><span>${tk}</span></div>${p && p < 100 ? bar(p) : ''}
      <div class="card-next ${late}">${ic(late ? 'clock-alert' : 'flag', 'i-sm')}<span class="nx">${nx}</span></div></a>`).join('') : `<div class="col-empty cap faint">Aucun projet</div>`}</div>`).join('')}</div></div>`;
}
function projetsListe() {
  const rows = [['Refonte site vitrine', 'Boulangerie Coste', 'En cours', 'acc', 'Intégration', '15/01/2027', '3 / 9', '21 h 30 / 32 h', '1 990 €', '597 €'], ['Site artisan — 5 pages', 'Menuiserie Arnaud', 'À démarrer', '', 'Cadrage', '08/02/2027', '0 / 8', '0 h / 31 h', '1 490 €', '447 €'], ['Page « Séminaires »', 'Hôtel des Remparts', 'Terminé', 'ok', '—', '21/12/2026', '4 / 4', '3 h 15 / 3 h', '180 €', '180 €'], ['Site vitrine', 'Domaine Morin', 'Terminé', 'ok', '—', '28/11/2026', '8 / 8', '30 h / 30 h', '1 490 €', '1 490 €'], ['Audit SEO et fiche Google', 'Boulangerie Coste', 'Terminé', 'ok', '—', '14/11/2026', '5 / 5', '6 h / 6 h', '990 €', '990 €']];
  return `<div class="page">${projHead('list')}
  <div class="filters"><input class="input fsearch" placeholder="Filtrer les projets"><span class="fchip">Statut : <b>Tous</b></span><span class="fchip">Client : <b>Tous</b></span><span class="sp"></span><span class="faint sm">5 projets · tri : échéance</span></div>
  <table class="tbl"><thead><tr><th>Projet</th><th>Statut</th><th>Jalon courant</th><th>Échéance</th><th class="num">Tâches</th><th class="num">Temps réel / estimé</th><th class="num">Budget HT</th><th class="num">Facturé</th></tr></thead><tbody>
  ${rows.map(([t, c, s, tone, j, d, tk, tm, b, f], i) => `<tr class="click ${i === 0 ? 'sel' : ''}" onclick="location.hash='#/projet'"><td class="main-c">${t}<span class="sub">${c}</span></td><td><span class="pill ${tone}">${s}</span></td><td>${j}</td><td>${d}</td><td class="num">${tk}</td><td class="num">${tm}</td><td class="num">${b}</td><td class="num">${f}</td></tr>`).join('')}</tbody></table>
  <div class="cap faint" style="margin-top:10px">Hôtel des Remparts : 3 h 15 réelles pour 3 h estimées. Menuiserie Arnaud : 31 h estimées par le modèle, à valider avant le lancement.</div></div>`;
}

/* ------------------------------------------------------------------ Fiche projet — Refonte site vitrine, Boulangerie Coste */
/* Estimé 1,5+1+6+0,5+14+3+3+2+1 = 32 h ; réel 1,5+0,75+7+0,75+11,5 = 21,5 h ; rentabilité estimée (1 990 − 71) ÷ 32 = 59,97 €/h */
const TASKS = [
  ['done', 'Réunion de lancement et recueil des besoins', 'Normale', '04/12', '1 h 30', '1 h 30', ''],
  ['late', 'Collecte des contenus (textes, logo, photos)', 'Haute', '09/12', '1 h', '0 h 45', 'En attente du client · photos de la boutique manquantes'],
  ['done', 'Maquette de la page d’accueil', 'Normale', '14/12', '6 h', '7 h', ''],
  ['done', 'Validation de la maquette par le client', 'Normale', '18/12', '0 h 30', '0 h 45', ''],
  ['cur', 'Intégration des pages', 'Haute', '06/01', '14 h', '11 h 30', '', [['done', 'Accueil'], ['done', 'Nos produits'], ['cur', 'Commande en ligne (retrait en boutique)'], ['', 'Contact et accès'], ['', 'Mentions légales et confidentialité']]],
  ['', 'Optimisation SEO de base', 'Normale', '08/01', '3 h', '—', ''],
  ['', 'Recette et corrections', 'Normale', '11/01', '3 h', '—', ''],
  ['', 'Mise en ligne', 'Haute', '15/01', '2 h', '—', 'Jalon · replanifiée (initialement 08/01)'],
  ['', 'Formation à la prise en main', 'Normale', '18/01', '1 h', '—', 'Ajoutée au modèle'],
];
const MS = [['Cadrage', '04/12', 'done'], ['Maquette', '14/12', 'done'], ['Validation', '18/12', 'done'], ['Intégration', '06/01', 'cur'], ['Contenus', 'en retard', 'late'], ['Recette', '11/01', ''], ['Mise en ligne', '15/01', ''], ['Formation', '18/01', '']];
function projet() {
  const tIc = { done: ic('circle-check', 'pos'), late: ic('clock-alert', 'err-t'), cur: ic('circle-dot', 'acc'), '': ic('circle', 'faint') };
  return `<div class="page">
  <div class="crumb"><a href="#/projets">Projets</a>${ic('chevron-right', 'i-sm')}<a href="#/client">Boulangerie Coste</a></div>
  <div class="ph"><div><h1>Refonte site vitrine</h1><div class="sub row"><span class="pill acc">En cours</span><span class="faint">·</span><a class="acc" href="#/client">Boulangerie Coste</a><span class="faint">·</span>devis D-2026-0026 signé le 03/12<span class="faint">·</span>modèle « Création de site Internet »</div></div>
    <div class="ph-act"><button class="btn btn-secondary" title="Minuteur optionnel : la saisie manuelle reste possible">${ic('timer', 'i-sm')}Minuteur</button><button class="btn btn-primary">${ic('alarm-clock-plus')}Saisir du temps</button></div></div>
  <div class="ms" role="list" aria-label="Jalons">${MS.map(([l, d, st]) => `<div class="ms-i ${st}" role="listitem"><span class="ms-d"></span><b>${l}</b><span class="cap">${d}</span></div>`).join('')}</div>
  <div class="facts">
    <div class="fact"><div class="l">Mise en ligne</div><div class="v">15/01/2027</div><div class="h">replanifiée : contenus attendus</div></div>
    <div class="fact"><div class="l">Temps</div><div class="v num">21 h 30 <span class="faint">/ 32 h</span></div><div class="h">67 % de l’estimation · ${prov('s')}</div></div>
    <div class="fact"><div class="l">Budget</div><div class="v num">1 990 € HT</div><div class="h">facturé 597 € · reste 1 393 €</div></div>
    <div class="fact"><div class="l">Rentabilité</div><div class="v num">≈ 59,97 €/h</div><div class="h">estimée ${prov('e')} · réelle à la clôture</div></div>
  </div>
  ${tabsNav([['t', 'Tâches', '3 / 9'], ['j', 'Jalons et livrables', 4], ['tm', 'Temps', '5 saisies'], ['b', 'Budget'], ['n', 'Notes et documents', 3]], 't')}
  <div class="grid-2b">
    <section>
      <table class="tbl tasks"><thead><tr><th></th><th>Tâche</th><th>Priorité</th><th>Échéance</th><th class="num">Estimé</th><th class="num">Réel</th></tr></thead><tbody>
      ${TASKS.map(([st, t, p, d, e, r, note, subs]) => `<tr class="${st === 'done' ? 'done-r' : ''}"><td class="tk-i">${tIc[st]}</td><td class="main-c">${t}${note ? `<span class="sub ${st === 'late' ? 'err-t' : ''}">${note}</span>` : ''}</td><td>${p === 'Haute' ? '<span class="pill warn">Haute</span>' : '<span class="faint">Normale</span>'}</td><td class="${st === 'late' ? 'err-t' : ''}">${d}${st === 'late' ? ' · 19 j' : ''}</td><td class="num">${e}</td><td class="num">${r}</td></tr>
        ${subs ? subs.map(([ss, sl]) => `<tr class="sub-r"><td></td><td class="sub-t">${tIc[ss]}<span>${sl}</span></td><td></td><td></td><td></td><td></td></tr>`).join('') : ''}`).join('')}
        <tr class="tot"><td></td><td class="main-c">9 tâches · 3 terminées</td><td></td><td></td><td class="num strong">32 h</td><td class="num strong">21 h 30</td></tr>
      </tbody></table>
      <button class="btn btn-ghost btn-sm" style="margin-top:8px">${ic('plus', 'i-sm')}Ajouter une tâche <span class="kbd-in">T</span></button>

      <div class="sec-h" style="margin-top:24px"><h2>Livrables</h2></div>
      <div class="docs sm">
        <div class="row">${ic('circle-check', 'pos')}<span>Maquette de la page d’accueil · PDF · validée par Claire Coste le 18/12</span></div>
        <div class="row">${ic('circle-dot', 'acc')}<span>Site en préproduction · lien de recette partagé le 22/12</span></div>
        <div class="row">${ic('circle', 'faint')}<span>Accès et identifiants · remis à la mise en ligne, jamais affichés en clair (trousseau)</span></div>
        <div class="row">${ic('circle', 'faint')}<span>Guide de prise en main · à rédiger</span></div>
      </div>
    </section>
    <aside class="stack-l">
      <section>
        <div class="sec-h"><h2>Temps</h2><span class="meta">minuteur optionnel</span></div>
        <div class="timer-box"><span class="num">00:00:00</span><span class="faint sm">arrêté</span><span class="sp"></span><button class="btn btn-secondary btn-sm">${ic('play', 'i-sm')}Démarrer</button></div>
        <div class="form-g one" style="margin-top:12px">
          <div class="row" style="gap:8px"><input class="input" value="28/12" style="width:76px"><input class="input num" value="1 h 30" style="width:80px"><select class="select" style="flex:1"><option>Intégration · commande en ligne</option></select></div>
          <button class="btn btn-ghost btn-sm" data-toast="1 h 30 ajoutées à « Intégration des pages »">${ic('plus', 'i-sm')}Ajouter la saisie</button>
        </div>
        <div class="kv" style="margin-top:12px"><dt>23/12</dt><dd>Intégration · produits · 3 h 15</dd><dt>22/12</dt><dd>Intégration · accueil · 4 h</dd><dt>18/12</dt><dd>Validation maquette · 0 h 45</dd></div>
      </section>
      <section>
        <div class="sec-h"><h2>Budget</h2></div>
        <div class="kv"><dt>Devis</dt><dd class="num">1 990,00 € ${prov('r')}</dd><dt>Facturé</dt><dd class="num">597,00 € <span class="faint">acompte F-2026-0018, payé</span></dd><dt>Reste à facturer</dt><dd class="num">1 393,00 € <span class="faint">solde à la mise en ligne</span></dd><dt>Dépenses</dt><dd class="num">71,00 € ${prov('s')} <span class="faint">domaine 12 €, module 59 €</span></dd></div>
        <div class="calc cap">Rentabilité estimée = (1 990 − 71) ÷ 32 h = <b class="num">59,97 €/h</b> ${prov('e')}<br><span class="faint">Réelle = (facturé HT − dépenses) ÷ heures réelles, calculée quand le solde est émis et le temps complet. Vide si le temps est inconnu.</span></div>
      </section>
      <section>
        <div class="sec-h"><h2>Après la mise en ligne</h2></div>
        <div class="kv"><dt>Maintenance</dt><dd>49 €/mois proposée · à confirmer par le client</dd><dt>Domaine</dt><dd>renouvellement le 03/12/2027</dd><dt>Facture de solde</dt><dd>brouillon proposé au jalon « Mise en ligne »</dd></div>
      </section>
    </aside>
  </div></div>`;
}

/* ------------------------------------------------------------------ Modèles de projets */
function projetsModeles() {
  const tpl = [['Création de site Internet', '8 tâches · 35 jours', 'existant', true], ['Audit SEO', '5 tâches · 8 jours', 'existant'], ['Optimisation Google Business Profile', '4 tâches · 6 jours', 'existant'], ['Maintenance mensuelle', '3 tâches récurrentes', 'proposé']];
  const steps = [['0', 'Réunion de lancement et recueil des besoins', 'Cadrage', '1 h 30'], ['+5', 'Collecte des contenus (textes, logo, photos)', 'Contenus', '1 h'], ['+10', 'Maquette de la page d’accueil', 'Maquette', '6 h'], ['+14', 'Validation de la maquette par le client', 'Validation', '0 h 30'], ['+24', 'Intégration des pages', 'Intégration', '14 h'], ['+28', 'Optimisation SEO de base', '', '3 h'], ['+32', 'Recette et corrections', 'Recette', '3 h'], ['+35', 'Mise en ligne', 'Mise en ligne', '2 h']];
  return `<div class="page">
  <div class="crumb"><a href="#/projets">Projets</a>${ic('chevron-right', 'i-sm')}<span>Modèles</span></div>
  <div class="ph"><div><h1>Modèles de projets</h1><div class="sub">Réutilisés à la signature d’un devis : client, montant et prestations sont repris, rien n’est ressaisi</div></div><div class="ph-act"><button class="btn btn-primary">${ic('plus')}Nouveau modèle</button></div></div>
  <div class="split-l">
    <div class="tpl-l">${tpl.map(([n, d, s, sel]) => `<a class="tpl ${sel ? 'sel' : ''}"><b>${n}</b><span class="cap faint">${d}</span>${s === 'proposé' ? '<span class="pill info">proposé V2</span>' : ''}</a>`).join('')}</div>
    <section>
      <div class="sec-h"><h2>Création de site Internet</h2><span class="meta">modèle existant · jalons et livrables ajoutés en V2</span><button class="act btn btn-secondary btn-sm">${ic('pencil', 'i-sm')}Modifier</button></div>
      <table class="tbl compact"><thead><tr><th class="num">Jour</th><th>Tâche</th><th>Jalon</th><th class="num">Temps estimé</th></tr></thead><tbody>
        ${steps.map(([d, t, j, h]) => `<tr><td class="num faint">${d}</td><td class="main-c">${t}</td><td>${j ? `<span class="pill">${j}</span>` : ''}</td><td class="num">${h}</td></tr>`).join('')}
        <tr class="tot"><td></td><td class="main-c">Total</td><td></td><td class="num strong">31 h</td></tr></tbody></table>
      <div class="banner info" style="margin-top:12px">${ic('info')}<span>Temps estimés proposés à partir de vos projets terminés (Domaine Morin : 30 h). À valider par vous ; ils servent au planning et à la rentabilité estimée.</span></div>
      <div class="sec-h" style="margin-top:16px"><h3>Livrables par défaut</h3></div>
      <div class="chips"><span class="chip">Maquette</span><span class="chip">Site en ligne</span><span class="chip">Accès et identifiants</span><span class="chip">Guide de prise en main</span></div>
    </section>
  </div></div>`;
}

/* ------------------------------------------------------------------ Facturation — vue générale */
function factHead(tab) {
  return `<div class="ph"><div><h1>Facturation</h1><div class="sub">Devis, factures et encaissements · un document émis n’est jamais modifié</div></div>
    <div class="ph-act"><button class="btn btn-secondary">${ic('file-plus', 'i-sm')}Nouveau devis</button><button class="btn btn-primary">${ic('plus')}Nouvelle facture</button></div></div>
  ${tabsNav([['vue', 'Vue générale', '', 'facturation'], ['dev', 'Devis et signatures', 6], ['fac', 'Factures et avoirs', 10, 'factures'], ['abo', 'Abonnements', 2], ['pai', 'Paiements'], ['rel', 'Relances', 1]], tab)}`;
}
function facturation() {
  return `<div class="page">${factHead('vue')}
  <div class="kpis kpis-t">
    <div class="kpi"><div class="kpi-l">À encaisser</div><div class="kpi-v num">1 170 €</div><div class="kpi-f">2 factures émises non réglées</div></div>
    <div class="kpi"><div class="kpi-l">En retard</div><div class="kpi-v num err-t">990 €</div><div class="kpi-f">F-2026-0014 · depuis 12 j</div></div>
    <div class="kpi"><div class="kpi-l">Devis en cours</div><div class="kpi-v num">7 188 €</div><div class="kpi-f">3 envoyés, dont 1 à 0 € · 1 relance due</div></div>
    <div class="kpi"><div class="kpi-l">Abonnements</div><div class="kpi-v num">103 €/mois</div><div class="kpi-f">2 actifs · factures de janvier préparées</div></div>
  </div>
  <div class="grid-2">
    <section>
      <div class="sec-h"><h2>À faire</h2><span class="meta">4 · rien n’est émis ni envoyé sans vous</span></div>
      <div class="acts reco">
        <a class="act-r" href="#/facture"><span class="act-ic">${ic('bell-ring', 'i-sm')}</span><span><span class="act-t">Relancer F-2026-0014 · Boulangerie Coste</span><span class="act-d">990,00 € · échue le 16/12 · relance 1 préparée, à relire puis envoyer</span></span><span class="btn btn-primary btn-sm">Relire</span></a>
        <div class="act-r"><span class="act-ic">${ic('repeat', 'i-sm')}</span><span><span class="act-t">Émettre 2 factures d’abonnement de janvier</span><span class="act-d">Domaine Morin 49 €, Hôtel des Remparts 54 € · brouillons préparés · émission possible à partir du 01/01</span></span><span class="btn btn-secondary btn-sm">Vérifier</span></div>
        <div class="act-r"><span class="act-ic">${ic('file-clock', 'i-sm')}</span><span><span class="act-t">Relancer le devis D-2026-0029 · Cabinet Roussel</span><span class="act-d">2 988 € · envoyé le 12/12 · relance prévue hier</span></span><span class="btn btn-secondary btn-sm">Préparer</span></div>
        <div class="act-r"><span class="act-ic">${ic('file-pen', 'i-sm')}</span><span><span class="act-t">Finaliser le devis de Garage Pernot</span><span class="act-d">Brouillon issu de Sales Studio · présentation à 17:30</span></span><span class="btn btn-ghost btn-sm">Ouvrir</span></div>
      </div>
      <div class="sec-h" style="margin-top:24px"><h2>Derniers documents</h2><a class="act btn btn-ghost btn-sm" href="#/factures">Toutes les factures${ic('chevron-right', 'i-sm')}</a></div>
      <table class="tbl compact"><tbody>
        <tr><td class="main-c">F-2026-0020<span class="sub">Hôtel des Remparts · page « Séminaires »</span></td><td>21/12</td><td class="num">180,00 €</td><td><span class="pill info">Émise</span></td></tr>
        <tr><td class="main-c">F-2026-0019<span class="sub">Menuiserie Arnaud · facture d’acompte 30 %</span></td><td>11/12</td><td class="num">447,00 €</td><td><span class="pill ok">Payée</span></td></tr>
        <tr><td class="main-c">D-2026-0027<span class="sub">Menuiserie Arnaud · accepté le 11/12 → projet et acompte</span></td><td>09/12</td><td class="num">1 490,00 €</td><td><span class="pill ok">Accepté</span></td></tr>
      </tbody></table>
    </section>
    <aside class="stack-l">
      <section>
        <div class="sec-h"><h2>Échéancier</h2><span class="meta">30 jours</span></div>
        <div class="tl">
          <div class="t">${ic('clock-alert', 'err-t')}<span><b>990,00 €</b> F-2026-0014 · Boulangerie Coste</span><span class="cap err-t">échue 16/12</span></div>
          <div class="t">${ic('repeat')}<span><b>103,00 €</b> 2 factures d’abonnement</span><span class="cap faint">01/01</span></div>
          <div class="t">${ic('rocket')}<span><b>1 393,00 €</b> solde Boulangerie Coste <span class="faint">à émettre à la mise en ligne</span></span><span class="cap faint">≈ 15/01</span></div>
          <div class="t">${ic('calendar')}<span><b>180,00 €</b> F-2026-0020 · Hôtel des Remparts</span><span class="cap faint">20/01</span></div>
        </div>
      </section>
      <section>
        <div class="sec-h"><h2>Avant la mise en production</h2><span class="meta">à vérifier</span></div>
        <div class="alerts sm muted">
          <div class="row">${ic('scale', 'wrn')}Facturation électronique : obligations de réception et d’émission, calendrier et plateforme agréée à vérifier</div>
          <div class="row">${ic('scale', 'wrn')}Mentions obligatoires, pénalités et indemnité de recouvrement : à relire avec un professionnel</div>
          <div class="row">${ic('scale', 'wrn')}Conservation des factures et du livre des recettes : durée et format à confirmer</div>
        </div>
        <div class="cap faint" style="margin-top:8px">Liste détaillée : PHASE32_RISKS.md. Signal Desk ne remplace pas un expert-comptable.</div>
      </section>
    </aside>
  </div></div>`;
}
function factures() {
  const rows = [
    ['', 'F-2026-0021', 'Domaine Morin', 'Abonnement · janvier', '—', '—', 49, 'Brouillon', ''],
    ['', 'F-2026-0022', 'Hôtel des Remparts', 'Abonnement · janvier', '—', '—', 54, 'Brouillon', ''],
    ['facture', 'F-2026-0020', 'Hôtel des Remparts', 'Facture', '21/12', '20/01', 180, 'Émise', 'info'],
    ['', 'F-2026-0019', 'Menuiserie Arnaud', 'Facture d’acompte', '11/12', '11/01', 447, 'Payée', 'ok'],
    ['', 'F-2026-0018', 'Boulangerie Coste', 'Facture d’acompte', '03/12', '02/01', 597, 'Payée', 'ok'],
    ['', 'F-2026-0017', 'Hôtel des Remparts', 'Abonnement · décembre', '01/12', '31/12', 54, 'Payée', 'ok'],
    ['', 'F-2026-0016', 'Domaine Morin', 'Abonnement · décembre', '01/12', '31/12', 49, 'Payée', 'ok'],
    ['', 'F-2026-0015', 'Domaine Morin', 'Facture de solde', '01/12', '31/12', 1043, 'Payée', 'ok'],
    ['sel', 'F-2026-0014', 'Boulangerie Coste', 'Facture', '16/11', '16/12', 990, 'En retard', 'err'],
    ['', 'A-2026-0001', 'Atelier Vernier (ancien client)', 'Avoir partiel · sur F-2026-0009', '20/10', '—', -90, 'Émis', ''],
  ];
  return `<div class="page">${factHead('fac')}
  <div class="filters"><input class="input fsearch" placeholder="Numéro, client, montant"><span class="fchip">Type : <b>Tous</b></span><span class="fchip">Statut : <b>Tous</b></span><span class="fchip">Période : <b>2026</b></span><span class="sp"></span><span class="faint sm">Brouillons sans valeur légale · numéro définitif à l’émission</span></div>
  <table class="tbl"><thead><tr><th>Numéro</th><th>Client</th><th>Type</th><th>Émise le</th><th>Échéance</th><th class="num">Montant</th><th>Statut</th></tr></thead><tbody>
  ${rows.map(([c, n, cl, t, d, e, m, s, tone]) => `<tr class="click ${c === 'sel' ? 'sel' : ''}" onclick="location.hash='#/facture'"><td class="main-c">${s === 'Brouillon' ? '<span class="faint">Brouillon</span>' : n}</td><td>${cl}</td><td>${t}</td><td>${d}</td><td class="${tone === 'err' ? 'err-t' : ''}">${e}</td><td class="num">${eur(m)}</td><td><span class="pill ${tone}">${s}</span></td></tr>`).join('')}</tbody></table>
  <div class="cap faint" style="margin-top:10px">Décembre : 6 factures émises, 2 370,00 € · encaissé 2 190,00 € · TVA non applicable, art. 293 B du CGI.</div></div>`;
}
/* Document : F-2026-0014, 390 + 600 = 990,00 € */
function facture() {
  return `<div class="page">
  <div class="crumb"><a href="#/facturation">Facturation</a>${ic('chevron-right', 'i-sm')}<a href="#/factures">Factures</a></div>
  <div class="ph"><div><h1>F-2026-0014</h1><div class="sub row"><span class="pill err">En retard · 12 j</span><span class="faint">·</span><a class="acc" href="#/client">Boulangerie Coste</a><span class="faint">·</span>émise le 16/11/2026 · échéance 16/12/2026</div></div>
    <div class="ph-act"><button class="btn btn-ghost" aria-label="Plus d’actions">${ic('ellipsis')}</button><button class="btn btn-secondary">${ic('download', 'i-sm')}PDF</button><button class="btn btn-secondary">${ic('wallet', 'i-sm')}Enregistrer un paiement</button></div></div>
  <div class="grid-2b">
    <section>
      <div class="doc" aria-label="Aperçu du document émis">
        <div class="doc-h"><div><b>Signal Digital</b><br>Giovani Zunino, entrepreneur individuel<br>Adresse et SIRET : depuis Paramètres › Entreprise</div><div class="right"><b class="doc-t">Facture F-2026-0014</b><br>Date : 16/11/2026<br>Échéance : 16/12/2026</div></div>
        <div class="doc-c"><span class="faint">Client</span><br><b>Boulangerie Coste</b><br>Claire Coste · adresse complète (fictive)</div>
        <table class="doc-tbl"><thead><tr><th>Désignation</th><th class="num">Qté</th><th class="num">Prix unitaire HT</th><th class="num">Total HT</th></tr></thead><tbody>
          <tr><td>Audit SEO du site boulangerie-coste.fr</td><td class="num">1</td><td class="num">390,00 €</td><td class="num">390,00 €</td></tr>
          <tr><td>Optimisation de la fiche Google Business Profile</td><td class="num">1</td><td class="num">600,00 €</td><td class="num">600,00 €</td></tr></tbody></table>
        <div class="doc-tot"><div class="row"><span>Total HT</span><span class="sp"></span><span class="num">990,00 €</span></div><div class="row faint"><span>TVA non applicable, art. 293 B du CGI</span></div><div class="row strong"><span>Net à payer</span><span class="sp"></span><span class="num">990,00 €</span></div></div>
        <div class="doc-f">Conditions de paiement, pénalités de retard et indemnité forfaitaire de recouvrement : mentions reprises de Paramètres › Documents, figées à l’émission.</div>
      </div>
      <div class="cap faint row" style="margin-top:8px">${ic('lock', 'i-sm')}Document émis : non modifiable. Une correction passe par un avoir.</div>
      <details class="adv"><summary>Détails techniques</summary><div class="kv"><dt>PDF</dt><dd>figé à l’émission · empreinte SHA-256 9c1e…a47b</dd><dt>Factur-X</dt><dd>joint · profil à vérifier avant la mise en production</dd></div></details>
    </section>
    <aside class="stack-l">
      <section>
        <div class="kv"><dt>Montant</dt><dd class="num">990,00 €</dd><dt>Payé</dt><dd class="num">0,00 €</dd><dt>Reste dû</dt><dd class="num strong err-t">990,00 €</dd></div>
      </section>
      <section>
        <div class="sec-h"><h2>Relances</h2><span class="meta">niveau suggéré : relance 1</span></div>
        <div class="tl"><div class="t">${ic('bell')}<span>Rappel avant échéance · copié dans votre messagerie, envoyé par vous</span><span class="cap faint">13/12</span></div></div>
        <div class="rel-draft">
          <div class="cap faint row">${ic('file-text', 'i-sm')}Relance 1 · modèle « Facture échue » · sans IA</div>
          <p class="sm">Bonjour Madame Coste, sauf erreur de ma part, la facture F-2026-0014 de 990,00 €, échue le 16/12, reste à régler. Vous la trouverez en pièce jointe…</p>
          <div class="row"><button class="btn btn-ghost btn-sm">Modifier</button><span class="sp"></span><button class="btn btn-primary btn-sm" data-toast="Relance envoyée (acceptée par le serveur) · journalisée sur la facture">${ic('send', 'i-sm')}Envoyer</button></div>
        </div>
        <div class="cap faint" style="margin-top:6px">Préparée automatiquement, jamais envoyée sans votre clic.</div>
      </section>
      <section>
        <div class="sec-h"><h2>Journal</h2></div>
        <div class="tl"><div class="t">${ic('bell')}<span>Rappel avant échéance</span><span class="cap faint">13/12</span></div><div class="t">${ic('file-lock')}<span>Émise · numéro attribué · PDF figé</span><span class="cap faint">16/11 10:02</span></div><div class="t">${ic('file-pen')}<span>Brouillon créé depuis D-2026-0021</span><span class="cap faint">14/11</span></div></div>
      </section>
    </aside>
  </div></div>`;
}
/* Devis accepté → projet + factures (Menuiserie Arnaud, 11/12) : 1 490 × 30 % = 447 ; solde 1 043 */
function transformerOverlay() {
  const it = [[true, 'Passer l’opportunité en « Gagnée »', 'Montant final 1 490 € HT, celui du devis accepté'], [true, 'Créer le projet depuis « Création de site Internet »', 'Début le 04/01 · 8 tâches · budget 1 490 € · client et prestations repris'], [true, 'Préparer la facture d’acompte : 447,00 €', '30 % du devis · brouillon à vérifier puis émettre'], [false, 'Facture de solde : 1 043,00 €', 'Proposée plus tard, au jalon « Mise en ligne »'], [false, 'Proposer l’abonnement de maintenance (49 €/mois)', 'Contrat récurrent existant, à faire accepter par le client']];
  return `<div class="overlay"><div class="dialog" role="dialog" aria-labelledby="tr-t">
    <div class="dlg-h"><h2 id="tr-t">Devis D-2026-0027 accepté</h2><span class="cap faint">Menuiserie Arnaud · 1 490,00 € HT · signé à l’écran le 11/12</span></div>
    <div class="dlg-b"><div class="cap muted row" style="gap:6px;margin-bottom:6px">${ic('circle-check', 'pos i-sm')}Menuiserie Arnaud passe automatiquement en client : même fiche entreprise, aucun doublon.</div><div class="check-l">${it.map(([on, t, d]) => `<div class="c"><span class="chk ${on ? 'on' : ''}">${on ? ic('check', 'i-sm') : ''}</span><span><b>${t}</b><br><span class="cap faint">${d}</span></span></div>`).join('')}</div>
      <div class="banner info" style="margin:12px 0 0">${ic('info')}<span>Rien n’est émis ni envoyé : les factures restent des brouillons. Calculs du moteur de facturation existant.</span></div></div>
    <div class="dlg-f"><button class="btn btn-ghost" onclick="history.back()">Plus tard</button><button class="btn btn-primary" data-toast="Projet créé · acompte préparé en brouillon · opportunité gagnée">Confirmer 3 actions</button></div>
  </div></div>`;
}
/* ------------------------------------------------------------------ Finances */
function finHead(tab) {
  return `<div class="ph"><div><h1>Finances</h1><div class="sub">Pilotage d’une micro-entreprise · aucune connexion bancaire · Signal Desk ne remplace pas un expert-comptable</div></div>
    <div class="ph-act"><button class="btn btn-secondary">${ic('download', 'i-sm')}Exports</button><button class="btn btn-primary">${ic('plus')}Dépense <span class="kbd-in">D</span></button></div></div>
  ${tabsNav([['syn', 'Synthèse', 'déc. 2026', 'finances'], ['tre', 'Trésorerie', '', 'finances-tresorerie'], ['mic', 'Micro-entreprise', '1 alerte', 'finances-micro']], tab)}`;
}
const DEP = [['02/12', 'Assurance responsabilité civile professionnelle', 'Assurances', '', 58.12], ['05/12', 'Hébergement mutualisé (2 sites)', '', '', 23.88], ['06/12', 'Nom de domaine boulangerie-coste.fr', 'Achats pour projets', 'Refonte Coste', 12], ['08/12', 'Module de commande en ligne', '', 'Refonte Coste', 59], ['15/12', 'Logiciel de maquettes (mensuel)', '', '', 15], ['17/12', 'Train Dijon–Beaune (RDV)', '', '', 18.4]];
function finances() {
  return `<div class="page">${finHead('syn')}
  <div class="row obj-period"><b>Décembre 2026</b><span class="faint">· au 28/12</span><span class="sp"></span>${provLegend()}</div>
  <div class="kpis kpis-t k5">
    <div class="kpi"><div class="kpi-l">CA signé ${prov('r')}</div><div class="kpi-v num">3 480 €</div><div class="kpi-f">devis acceptés</div></div>
    <div class="kpi"><div class="kpi-l">CA facturé ${prov('r')}</div><div class="kpi-v num">2 370 €</div><div class="kpi-f">6 factures émises</div></div>
    <div class="kpi"><div class="kpi-l">CA encaissé ${prov('r')}</div><div class="kpi-v num">2 190 €</div><div class="kpi-f">5 paiements enregistrés</div></div>
    <div class="kpi"><div class="kpi-l">Créances ${prov('r')}</div><div class="kpi-v num">1 170 €</div><div class="kpi-f"><span class="err-t">990 € en retard</span> · 180 € à échoir</div></div>
    <div class="kpi"><div class="kpi-l">Récurrent ${prov('r')}</div><div class="kpi-v num">103 €/mois</div><div class="kpi-f">2 abonnements actifs</div></div>
  </div>
  <div class="grid-2">
    <section>
      <div class="sec-h"><h2>Dépenses de décembre</h2><span class="meta">186,40 € ${prov('s')} · 4 à catégoriser</span><button class="act btn btn-secondary btn-sm">Catégoriser 4</button></div>
      <table class="tbl compact"><thead><tr><th>Date</th><th>Libellé</th><th>Catégorie</th><th>Projet</th><th class="num">Montant</th></tr></thead><tbody>
        ${DEP.map(([d, l, c, p, m]) => `<tr><td>${d}</td><td class="main-c">${l}</td><td>${c || '<span class="pill warn">À catégoriser</span>'}</td><td>${p || '<span class="faint">—</span>'}</td><td class="num">${eur(m)}</td></tr>`).join('')}
        <tr class="tot"><td></td><td class="main-c">Total</td><td></td><td></td><td class="num strong">186,40 €</td></tr></tbody></table>
      <div class="calc cap" style="margin-top:12px">Résultat indicatif de décembre = encaissé 2 190,00 € − dépenses 186,40 € = <b class="num">2 003,60 €</b> ${prov('e')}<br><span class="faint">Avant cotisations (non estimées : type d’activité non renseigné) et avant impôt. Pas un résultat comptable.</span></div>

      <div class="sec-h" style="margin-top:24px"><h2>Rentabilité par client</h2><span class="meta">2026 · indicatif</span></div>
      <table class="tbl compact"><thead><tr><th>Client</th><th class="num">Facturé HT</th><th class="num">Dépenses affectées</th><th class="num">Temps</th><th class="num">Taux horaire</th></tr></thead><tbody>
        <tr><td class="main-c">Boulangerie Coste</td><td class="num">1 587,00 €</td><td class="num">71,00 €</td><td class="num">27 h 30</td><td class="num">55,13 €/h ${prov('e')}</td></tr>
        <tr><td class="main-c">Domaine Morin</td><td class="num">1 588,00 €</td><td class="num">12,00 €</td><td class="num">30 h</td><td class="num">52,53 €/h ${prov('e')}</td></tr>
        <tr><td class="main-c">Hôtel des Remparts</td><td class="num">1 778,00 €</td><td class="num">0,00 €</td><td class="num">${unk('incomplet')}</td><td class="num faint" title="Temps du site non saisi : le taux n’est pas calculé">non calculé</td></tr>
        <tr><td class="main-c">Menuiserie Arnaud</td><td class="num">447,00 €</td><td class="num">0,00 €</td><td class="num">0 h</td><td class="num faint">projet non démarré</td></tr>
      </tbody></table>
      <div class="cap faint" style="margin-top:6px">Taux = (facturé HT − dépenses affectées) ÷ heures saisies. Vide si le temps est incomplet. Même calcul par projet dans chaque fiche projet.</div>
    </section>
    <aside class="stack-l">
      <section>
        <div class="sec-h"><h2>Trésorerie</h2><a class="act btn btn-ghost btn-sm" href="#/finances-tresorerie">Détail${ic('chevron-right', 'i-sm')}</a></div>
        <div class="kv"><dt>Solde saisi</dt><dd class="num">4 312,50 € ${prov('s')} <span class="faint">au 26/12</span></dd><dt>Fin janvier</dt><dd class="num">≈ 5 891,50 € ${prov('e')}</dd></div>
        <div class="cap faint" style="margin-top:6px">Projection hors cotisations et retraits personnels.</div>
      </section>
      <section>
        <div class="sec-h"><h2>Micro-entreprise</h2><a class="act btn btn-ghost btn-sm" href="#/finances-micro">Détail${ic('chevron-right', 'i-sm')}</a></div>
        <div class="alerts sm"><div class="row">${ic('calendar-clock', 'wrn')}Déclaration du 4ᵉ trimestre avant le 31/01/2027 · 9 920 € encaissés à date</div><div class="row">${ic('triangle-alert', 'wrn')}Cotisations non estimées : type d’activité (BNC/BIC) à renseigner</div></div>
      </section>
      <section>
        <div class="sec-h"><h2>Exports</h2></div>
        <div class="docs sm"><div class="row">${ic('file-spreadsheet', 'i-sm')}Livre des recettes 2026 · CSV, PDF</div><div class="row">${ic('file-spreadsheet', 'i-sm')}Factures et avoirs · CSV + PDF</div><div class="row">${ic('file-spreadsheet', 'i-sm')}Paiements · CSV</div><div class="row">${ic('file-spreadsheet', 'i-sm')}Dépenses et justificatifs · CSV + fichiers</div></div>
      </section>
    </aside>
  </div></div>`;
}
/* Trésorerie : 30/11 3 106,90 (saisi) ; 26/12 4 312,50 (saisi) ; fin janv. 4 312,50 + 180 + 103 + 1 393 − 97 = 5 891,50 ; fin févr. + 103 + 1 043 − 97 = 6 940,50 ; fin mars + 103 − 97 = 6 946,50 */
function tresoChart() {
  const pts = [['30/11', 3106.9, 'r'], ['26/12', 4312.5, 'r'], ['31/01', 5891.5, 'e'], ['28/02', 6940.5, 'e'], ['31/03', 6946.5, 'e']];
  const W = 640, H = 200, x0 = 48, y0 = 16, lo = 2000, hi = 8000;
  const X = (i) => x0 + (i * (W - x0 - 24)) / (pts.length - 1), Y = (v) => y0 + ((hi - v) * (H - y0 - 28)) / (hi - lo);
  const grid = [2000, 4000, 6000, 8000].map((g) => `<line x1="${x0}" x2="${W - 16}" y1="${Y(g)}" y2="${Y(g)}" class="gl"/><text x="${x0 - 8}" y="${Y(g) + 4}" class="ax" text-anchor="end">${g / 1000} k€</text>`).join('');
  const real = `M${X(0)},${Y(pts[0][1])} L${X(1)},${Y(pts[1][1])}`, proj = `M${X(1)},${Y(pts[1][1])} ` + pts.slice(2).map((p, i) => `L${X(i + 2)},${Y(p[1])}`).join(' ');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Trésorerie : soldes saisis le 30/11 (3 106,90 €) et le 26/12 (4 312,50 €), projection fin janvier 5 891,50 €, fin février 6 940,50 €, fin mars 6 946,50 €, hors cotisations et retraits">
    ${grid}<path d="${real}" class="ln-r"/><path d="${proj}" class="ln-e"/>
    ${pts.map(([l, v, t], i) => `<circle cx="${X(i)}" cy="${Y(v)}" r="3.5" class="pt-${t}"/><text x="${X(i)}" y="${H - 8}" class="ax" text-anchor="middle">${l}</text>`).join('')}</svg>`;
}
function financesTresorerie() {
  return `<div class="page">${finHead('tre')}
  <div class="grid-2b">
    <section>
      <div class="sec-h"><h2>Solde et projection</h2><span class="meta">trait plein : soldes saisis · pointillés : projection</span></div>
      ${tresoChart()}
      <div class="banner warn" style="margin-top:12px">${ic('triangle-alert')}<span><b>Projection incomplète.</b> Elle n’inclut ni les cotisations (type d’activité non renseigné) ni vos retraits personnels, ni la facture en retard F-2026-0014 (date de paiement inconnue).</span></div>
      <div class="sec-h" style="margin-top:20px"><h2>Mouvements prévus</h2><span class="meta">90 jours</span></div>
      <table class="tbl compact"><thead><tr><th>Date</th><th>Mouvement</th><th>Source</th><th class="num">Montant</th></tr></thead><tbody>
        <tr><td>01/01</td><td class="main-c">Abonnements Domaine Morin et Hôtel des Remparts</td><td>${prov('r')} contrats</td><td class="num pos-t">+103,00 €</td></tr>
        <tr><td>≈ 15/01</td><td class="main-c">Solde Boulangerie Coste</td><td>${prov('e')} jalon mise en ligne</td><td class="num pos-t">+1 393,00 €</td></tr>
        <tr><td>20/01</td><td class="main-c">F-2026-0020 · Hôtel des Remparts</td><td>${prov('r')} échéance</td><td class="num pos-t">+180,00 €</td></tr>
        <tr><td>mensuel</td><td class="main-c">Dépenses récurrentes (assurance, hébergement, logiciel)</td><td>${prov('s')} 97,00 €/mois</td><td class="num">−97,00 €</td></tr>
        <tr><td>≈ 08/02</td><td class="main-c">Solde Menuiserie Arnaud</td><td>${prov('e')} jalon mise en ligne</td><td class="num pos-t">+1 043,00 €</td></tr>
        <tr><td>—</td><td class="main-c">F-2026-0014 · Boulangerie Coste · en retard</td><td>non daté</td><td class="num faint">990,00 € exclus</td></tr>
      </tbody></table>
    </section>
    <aside class="stack-l">
      <section>
        <div class="sec-h"><h2>Solde suivi</h2></div>
        <div class="kv"><dt>26/12</dt><dd class="num">4 312,50 € ${prov('s')}</dd><dt>30/11</dt><dd class="num">3 106,90 € ${prov('s')}</dd></div>
        <button class="btn btn-secondary btn-sm" style="margin-top:10px">${ic('pencil', 'i-sm')}Saisir le solde du jour</button>
      </section>
      <section>
        <div class="sec-h"><h2>Rapprochement</h2><span class="meta">30/11 → 26/12</span></div>
        <div class="kv"><dt>Solde 30/11</dt><dd class="num">3 106,90 €</dd><dt>+ encaissé</dt><dd class="num">2 190,00 €</dd><dt>− dépenses saisies</dt><dd class="num">186,40 €</dd><dt>= attendu</dt><dd class="num">5 110,50 €</dd><dt>Solde saisi</dt><dd class="num">4 312,50 €</dd><dt>Écart</dt><dd class="num wrn-t">798,00 € non expliqué</dd></div>
        <div class="cap faint" style="margin-top:6px">Retraits personnels, cotisations payées, frais bancaires… À préciser par une saisie : Signal Desk ne devine pas.</div>
      </section>
    </aside>
  </div></div>`;
}
function financesMicro() {
  const led = [['05/12', 'Domaine Morin', 'F-2026-0015 · solde site', 1043, 'Virement'], ['05/12', 'Domaine Morin', 'F-2026-0016 · abonnement décembre', 49, 'Virement'], ['05/12', 'Hôtel des Remparts', 'F-2026-0017 · abonnement décembre', 54, 'Virement'], ['10/12', 'Boulangerie Coste', 'F-2026-0018 · acompte refonte', 597, 'Virement'], ['15/12', 'Menuiserie Arnaud', 'F-2026-0019 · acompte site', 447, 'Chèque']];
  return `<div class="page">${finHead('mic')}
  <div class="banner warn">${ic('triangle-alert')}<span><b>Type d’activité non renseigné.</b> Les cotisations ne sont pas estimées. Signal Desk ne choisit pas entre BNC et BIC à votre place : vérifiez auprès de l’URSSAF ou de votre expert-comptable.</span><a class="act btn btn-secondary btn-sm" href="#/parametres">Renseigner</a></div>
  <div class="grid-2">
    <section>
      <div class="sec-h"><h2>Déclaration du 4ᵉ trimestre 2026</h2><span class="meta">périodicité trimestrielle (paramètres)</span></div>
      <div class="kv"><dt>CA encaissé à déclarer</dt><dd class="num strong">9 920,00 € ${prov('r')} <span class="faint">à date · octobre 4 050 €, novembre 3 680 €, décembre 2 190 €</span></dd><dt>Échéance</dt><dd>31/01/2027 · déclaration sur le site de l’URSSAF, pas depuis Signal Desk</dd><dt>Cotisations estimées</dt><dd>${unk('non estimées')} <span class="faint">type d’activité requis</span></dd></div>
      <div class="sec-h" style="margin-top:24px"><h2>Livre des recettes · décembre</h2><span class="meta">généré depuis les paiements · non modifiable à la main</span></div>
      <table class="tbl compact"><thead><tr><th>Date</th><th>Client</th><th>Nature et référence</th><th>Mode</th><th class="num">Montant</th></tr></thead><tbody>
        ${led.map(([d, c, n, m, md]) => `<tr><td>${d}</td><td class="main-c">${c}</td><td>${n}</td><td>${md}</td><td class="num">${eur(m)}</td></tr>`).join('')}
        <tr class="tot"><td></td><td class="main-c">Total décembre</td><td></td><td></td><td class="num strong">2 190,00 €</td></tr></tbody></table>
      <div class="row" style="margin-top:10px;gap:8px"><button class="btn btn-secondary btn-sm">${ic('download', 'i-sm')}Livre 2026 · CSV</button><button class="btn btn-secondary btn-sm">${ic('download', 'i-sm')}Livre 2026 · PDF</button></div>
    </section>
    <aside class="stack-l">
      <section>
        <div class="sec-h"><h2>Seuils</h2><span class="meta">CA encaissé 2026 : 17 510 €</span></div>
        <div class="obj"><div class="row sm"><span>Plafond micro-entreprise (services)</span><span class="sp"></span><span class="num">77 700 €</span></div>${bar(22.5)}<div class="cap faint">22,5 % · valeur de référence enregistrée, à vérifier chaque année</div></div>
        <div class="obj"><div class="row sm"><span>Franchise en base de TVA (services)</span><span class="sp"></span><span class="num">37 500 €</span></div>${bar(46.7)}<div class="cap faint">46,7 % · valeur enregistrée, base de comparaison à confirmer</div></div>
      </section>
      <section>
        <div class="sec-h"><h2>Échéances administratives</h2></div>
        <div class="tl"><div class="t">${ic('calendar-clock', 'wrn')}<span>Déclaration de CA · 4ᵉ trimestre</span><span class="cap faint">31/01/2027</span></div><div class="t">${ic('calendar')}<span>Déclaration de CA · 1er trimestre 2027</span><span class="cap faint">30/04/2027</span></div><div class="t">${ic('plus')}<span class="faint">Autres échéances (CFE, impôt…) : à saisir, aucune date inventée</span><span></span></div></div>
      </section>
      <section><div class="cap muted">${ic('info', 'i-sm')} Les taux et seuils sont des valeurs de référence modifiables (Paramètres), à vérifier sur les sites officiels. Signal Desk ne remplace pas un expert-comptable.</div></section>
    </aside>
  </div></div>`;
}

/* ------------------------------------------------------------------ Paramètres */
const SET_NAV = [['entreprise', 'building-2', 'Entreprise', '1'], ['catalogue', 'tags', 'Catalogue et tarifs'], ['documents', 'file-text', 'Documents et modèles'], ['messagerie', 'mail', 'Messagerie et signatures', '1'], ['agent', 'radar', 'Agent de prospection'], ['ia', 'sparkles', 'Intelligence artificielle'], ['auto', 'zap', 'Automatisations'], ['integ', 'plug', 'Intégrations'], ['apparence', 'palette', 'Apparence et préférences'], ['donnees', 'hard-drive-download', 'Données et sauvegardes'], ['securite', 'shield-check', 'Sécurité']];
function setShell(cur, body) {
  return `<div class="page set-page"><div class="set">
    <nav class="set-nav" aria-label="Catégories de paramètres"><div class="set-s">${ic('search', 'i-sm')}<input class="input" placeholder="Rechercher un réglage"></div>
      ${SET_NAV.map(([id, i, l, n]) => `<a class="set-i" ${id === 'entreprise' ? 'href="#/parametres"' : id === 'ia' ? 'href="#/parametres-ia"' : ''} ${id === cur ? 'aria-current="page"' : ''}>${ic(i, 'i-sm')}<span>${l}</span>${n ? `<span class="cnt wrn-c">${n}</span>` : ''}</a>`).join('')}
      <div class="set-foot cap faint">Diagnostics et zone de danger : dans « Données et sauvegardes », isolés</div></nav>
    <section class="set-b">${body}</section></div></div>`;
}
function parametres() {
  return setShell('entreprise', `<div class="ph"><div><h1>Entreprise</h1><div class="sub">Repris sur les devis, factures, emails et présentations</div></div><div class="ph-act"><div class="seg"><button aria-pressed="true">Essentiel</button><button>Avancé</button></div></div></div>
    <div class="form-g">
      <div class="field"><label>Nom commercial</label><input class="input" value="Signal Digital"></div>
      <div class="field"><label>Entrepreneur</label><input class="input" value="Giovani Zunino · entrepreneur individuel"></div>
      <div class="field"><label>SIRET</label><input class="input" value="000 000 000 00000 (fictif)"></div>
      <div class="field"><label>Adresse</label><input class="input" value="Adresse fictive, 21000 Dijon"></div>
      <div class="field"><label>Email expéditeur</label><input class="input" value="contact@signal-digital.fr"><span class="help wrn-t">Vérification de l’adresse à faire (décision D-11)</span></div>
      <div class="field"><label>Régime de TVA</label><select class="select"><option>Franchise en base (art. 293 B du CGI)</option></select><span class="help">« TVA non applicable » ajouté sur les documents</span></div>
    </div>
    <div class="sec-h" style="margin-top:24px"><h2>Micro-entreprise</h2></div>
    <div class="form-g">
      <div class="field warn-f"><label>Type d’activité</label><select class="select"><option>Non renseigné</option><option>Prestations de services libérales (BNC)</option><option>Prestations de services commerciales ou artisanales (BIC)</option><option>Vente de marchandises (BIC)</option></select><span class="help">Nécessaire pour estimer les cotisations. À confirmer avec l’URSSAF ou votre expert-comptable.</span></div>
      <div class="field"><label>Périodicité de déclaration</label><select class="select"><option>Trimestrielle</option><option>Mensuelle</option></select></div>
      <div class="field"><label>Valeurs de référence</label><input class="input ro" value="Année 2026 · à vérifier" readonly><span class="help">Taux et seuils modifiables dans « Avancé »</span></div>
    </div>
    <div class="set-adv cap faint">${ic('chevron-right', 'i-sm')} Avancé : logo, coordonnées bancaires, assurance professionnelle, réalisations vérifiées, taux et seuils</div>
    <div class="row" style="margin-top:20px"><span class="cap faint">Modifications enregistrées localement à la validation</span><span class="sp"></span><button class="btn btn-primary" data-toast="Paramètres de l’entreprise enregistrés">Enregistrer</button></div>`);
}
const AI_RULES = [
  ['Recherche de prospects', 'auto', 'Automatique', 'Campagnes actives · recherche générale désactivée', 'Plafonds, horaires, liste d’opposition'],
  ['Analyse et enrichissement', 'auto', 'Automatique', 'Conforme', 'Aucune affirmation sans source ; vitesse non mesurée = inconnue'],
  ['Qualification et score', 'auto', 'Automatique', 'Conforme', 'Seuils Prioritaire ≥ 70 · blocages éliminatoires'],
  ['Premiers messages', 'cfg', 'Automatique · modèles ou IA', 'Campagnes : modèles ; hors campagne : IA si activée', 'Validateur d’affirmations · approbation de chaque message', ['Modèles de campagne', 'IA']],
  ['Classification des réponses', 'auto', 'Automatique', 'Conforme', 'Catégorie toujours corrigeable'],
  ['Préparation des réponses', 'cfg', 'Automatique ou sur demande', 'Automatique si l’IA est activée', 'Brouillon seulement, jamais envoyé', ['Automatique', 'Sur demande']],
  ['Envoi commercial', 'lock', 'Validation humaine', 'Conforme : envoi au clic uniquement', 'Suspension, plafonds, opposition, validateur'],
  ['Préparation des rendez-vous', 'dem', 'Sur demande', 'Nouveau (Sales Studio)', 'Sources affichées, inconnues signalées'],
  ['Présentations', 'dem', 'Sur demande', 'Nouveau (Sales Studio)', 'Suggestions acceptées une par une'],
  ['Analyse des performances', 'auto', 'Automatique', 'Conforme (rapports de l’agent)', 'Taux avec dénominateur, seuil de fiabilité'],
  ['Recommandations commerciales', 'auto', 'Automatique · proposées', 'Nouveau', 'Jamais appliquées seules'],
  ['Tarifs, engagements, documents', 'lock', 'Validation humaine', 'Conforme', 'Aucune modification sans votre confirmation'],
];
function parametresIa() {
  const m = { auto: ['ok', 'Automatique'], cfg: ['info', 'Configurable'], dem: ['acc', 'Sur demande'], lock: ['warn', 'Validation humaine'] };
  return setShell('ia', `<div class="ph"><div><h1>Intelligence artificielle et automatisation</h1><div class="sub">Règles décidées le 28/12/2026 · documentées sans modifier le moteur actuel</div></div></div>
    <div class="row cap" style="gap:12px;margin-bottom:12px"><span class="pill ok">Automatique</span><span class="pill info">Configurable</span><span class="pill acc">Sur demande</span><span class="pill warn">${ic('lock', 'i-sm')}Validation humaine, non désactivable</span></div>
    <table class="tbl ai-t"><colgroup><col style="width:26%"><col style="width:19%"><col style="width:27%"><col></colgroup><thead><tr><th>Fonction</th><th>Mode</th><th>Réglage</th><th>Garde-fous conservés</th></tr></thead><tbody>
      ${AI_RULES.map(([f, k2, mode, now, g, opts]) => `<tr><td class="main-c">${f}</td><td><span class="pill ${m[k2][0]}">${k2 === 'lock' ? ic('lock', 'i-sm') : ''}${m[k2][1]}</span></td><td>${opts ? `<div class="seg sm-seg">${opts.map((o, i) => `<button aria-pressed="${i === 0}">${o}</button>`).join('')}</div>` : '<span class="faint">—</span>'}</td><td class="wrap faint">${g}</td></tr>`).join('')}
    </tbody></table>
    <details class="adv set-adv-d"><summary>Avancé · correspondance avec le moteur actuel</summary><table class="tbl compact"><tbody>${AI_RULES.map(([f, , , now]) => `<tr><td class="main-c">${f}</td><td class="wrap">${now}</td></tr>`).join('')}</tbody></table></details>
    <div class="grid-2" style="margin-top:20px">
      <section><div class="sec-h"><h2>Protections de l’agent</h2><span class="meta">inchangées · non modifiables ici</span></div>
        <div class="alerts sm muted">
          <div class="row">${ic('shield-check', 'acc')}Validation de chaque piste et approbation de chaque premier message</div>
          <div class="row">${ic('shield-check', 'acc')}Validateur d’affirmations et liste d’opposition avant tout envoi</div>
          <div class="row">${ic('shield-check', 'acc')}20 nouveaux contacts et 40 envois par jour au total · semaine uniquement · envois espacés</div>
          <div class="row">${ic('shield-check', 'acc')}Suspension de la prospection : premiers emails et relances bloqués</div>
          <div class="row">${ic('shield-check', 'acc')}Arrêt des relances après réponse, opposition ou rebond</div>
        </div></section>
      <section><div class="sec-h"><h2>Usage</h2></div>
        <div class="kv"><dt>Clé</dt><dd>dans le trousseau du système, jamais affichée</dd><dt>Budget mensuel</dt><dd>budget existant de l’agent, inchangé</dd><dt>Sans clé ou budget atteint</dt><dd>modèles déterministes, mention « Rédigé sans IA »</dd></div></section>
    </div>`);
}

/* ------------------------------------------------------------------ Sales Studio : mode un écran sécurisé, devis, conclusion, historique */
function ssMonoSortie() {
  return `<div class="bare mono-wrap"><div class="win">
    <div class="win-bar"><span class="tl"><i></i><i></i><i></i></span><span class="ttl">Signal Desk — Présentation terminée</span><span class="cap faint">mode un écran sécurisé</span></div>
    <div class="public-wrap mono mono-end"><div class="end-c">
      <div class="end-ic">${ic('shield-check')}</div>
      <h2>Présentation terminée</h2>
      <p>Vos notes privées, le score et les informations internes restent masqués tant que vous n’avez pas confirmé que le partage d’écran est arrêté.</p>
      <div class="row" style="gap:8px;justify-content:center"><button class="btn btn-primary">${ic('eye-off', 'i-sm')}Partage arrêté · afficher Signal Desk</button><a class="btn btn-secondary" href="#/ss-mono">Reprendre la présentation</a></div>
      <div class="cap faint" style="margin-top:12px">Écran neutre affiché automatiquement à la sortie (Échap ou fin du support). Rien de ce qui précède la présentation n’est réaffiché.</div>
    </div></div>
  </div></div>`;
}
function ssMono() {
  return `<div class="bare mono-wrap"><div class="win">
    <div class="win-bar"><span class="tl"><i></i><i></i><i></i></span><span class="ttl">Signal Desk — Présentation · mode un écran sécurisé</span><span class="cap faint">activé automatiquement : un seul écran détecté</span></div>
    <div class="public-wrap mono">${slide(3)}
      <div class="mono-hud"><span class="pill">${ic('monitor', 'i-sm')}Un écran sécurisé</span><span>Aucune note affichée</span><span class="faint">4 / 9</span><span class="faint">${k('←')}${k('→')} naviguer · ${k('B')} écran noir · ${k('Échap')} quitter</span></div></div>
  </div></div>`;
}
function ssDevis() {
  const o = OFFER;
  return `<div class="page">${oppHeader('ss')}${ssBar('ss-devis')}
  <div class="grid-2b">
    <section>
      <div class="sec-h"><h2>Brouillon de devis</h2><span class="meta">pré-rempli depuis l’offre · numéro attribué à la finalisation</span></div>
      <table class="tbl"><thead><tr><th>Désignation</th><th class="num">Qté</th><th class="num">Prix HT</th><th class="num">Remise</th><th class="num">Total HT</th></tr></thead><tbody>
        <tr><td class="main-c">Site artisan — 5 pages<span class="sub">Accueil, prestations, réalisations, zone d’intervention, contact</span></td><td class="num">1</td><td class="num">1 490,00 €</td><td class="num faint">—</td><td class="num">1 490,00 €</td></tr>
        <tr><td class="main-c">Fiche Google Business<span class="sub">Création et optimisation</span></td><td class="num">1</td><td class="num">99,00 €</td><td class="num">15 % · confirmée</td><td class="num">84,15 €</td></tr>
        <tr class="tot"><td class="main-c">Total HT · TVA non applicable</td><td></td><td></td><td></td><td class="num strong">${eur(o.net)}</td></tr></tbody></table>
      <div class="kv" style="margin-top:14px"><dt>Acompte</dt><dd class="num">30 % à la signature · ${eur(o.dep)}</dd><dt>Solde</dt><dd class="num">à la mise en ligne · ${eur(o.bal)}</dd><dt>Validité</dt><dd>30 jours (paramètre)</dd></div>
      <div class="banner info" style="margin-top:14px">${ic('repeat')}<span>La maintenance (49 €/mois, 12 mois) n’est pas une ligne du devis : elle devient un abonnement existant, créé à la signature après confirmation.</span></div>
    </section>
    <aside class="stack-l">
      <section><div class="sec-h"><h2>Contrôles avant finalisation</h2></div>
        <div class="alerts sm"><div class="row">${ic('circle-check', 'pos')}Adresse complète du client</div><div class="row">${ic('circle-check', 'pos')}Lignes à 0 % (franchise en base)</div><div class="row">${ic('circle-check', 'pos')}Remise supérieure à 10 % confirmée le 31/12</div><div class="row">${ic('circle-check', 'pos')}Aucune note interne dans le document</div></div></section>
      <section><div class="cap muted">Finalisation, numéro définitif, PDF figé et envoi pour signature : dans Facturation, avec votre validation. Rien n’est envoyé depuis cet écran.</div>
        <div class="row" style="margin-top:12px;gap:8px"><a class="btn btn-secondary" href="#/factures">Ouvrir dans Facturation</a><a class="btn btn-primary" href="#/ss-conclusion">Conclusion${ic('chevron-right', 'i-sm')}</a></div></section>
    </aside>
  </div></div>`;
}
function ssConclusion() {
  const q = [[true, 'Besoin confirmé', 'Être trouvé à Beaune ; remplacer la page d’attente'], [true, 'Décideur présent', 'Julien Delorme, gérant'], [true, 'Budget confirmé par le prospect', 'Enveloppe annoncée par Julien Delorme : 1 500 à 2 000 € HT (déclaratif, RDV du 31/12)'], [true, 'Échéance', 'Mise en ligne souhaitée en mars']];
  return `<div class="page">${oppHeader('ss')}${ssBar('ss-conclusion')}
  <div class="grid-2b">
    <section>
      <div class="sec-h"><h2>Compte rendu du RDV</h2><span class="meta">31/12 · 11:02 → 11:34 · pré-rempli, sans IA</span><button class="act btn btn-ghost btn-sm">${ic('sparkles', 'i-sm')}Proposer un résumé avec l’IA</button></div>
      <textarea class="textarea" rows="5">Besoin : être trouvé quand on recommande l’entreprise ; 80 % des demandes par le bouche-à-oreille (déclaratif). Offre présentée : site artisan 5 pages, fiche Google, maintenance. Intérêt fort pour les réalisations en photos.</textarea>
      <div class="sec-h" style="margin-top:20px"><h2>Qualification</h2><span class="meta">4 critères sur 4</span></div>
      <div class="check-l">${q.map(([on, t, d]) => `<div class="c"><span class="chk ${on ? 'on' : ''}">${on ? ic('check', 'i-sm') : ''}</span><span><b>${t}</b> <span class="faint">· ${d}</span></span></div>`).join('')}</div>
      <div class="kv budget-kv" style="margin-top:12px"><dt>Budget présenté</dt><dd class="num">1 574,15 € HT + 49 €/mois ${prov('r')} <span class="faint">notre offre, présentée le 31/12</span></dd><dt>Budget confirmé</dt><dd class="num">1 500 à 2 000 € HT ${prov('s')} <span class="faint">annoncé par le prospect · déclaratif</span></dd></div>
      <div class="cap faint" style="margin-top:4px">Le critère « Budget » n’est coché que si le prospect confirme une enveloppe. Une offre seulement présentée ne qualifie pas le RDV.</div>
      <div class="valid ok-v row">${ic('badge-check', 'pos')}<span><b>RDV qualifié</b> · compté dans l’objectif « RDV qualifiés » à l’enregistrement</span></div>
      <div class="form-g two" style="margin-top:16px">
        <div class="field"><label>Objections</label><textarea class="textarea" rows="2">Prix de la maintenance → détail des mises à jour et sauvegardes incluses.</textarea></div>
        <div class="field"><label>Décisions</label><textarea class="textarea" rows="2">Démarrage en janvier si le devis est reçu avant le 08/01.</textarea></div>
      </div>
      <div class="sec-h" style="margin-top:16px"><h2>Prochaines étapes</h2></div>
      <div class="acts"><div class="act-r compact"><span class="act-ic">${ic('file-check', 'i-sm')}</span><span><span class="act-t">Envoyer le devis</span><span class="act-d"> · brouillon prêt · finalisation et envoi validés par vous</span></span><a class="btn btn-secondary btn-sm" href="#/ss-devis">Ouvrir</a></div>
        <div class="act-r compact"><span class="act-ic">${ic('calendar', 'i-sm')}</span><span><span class="act-t">Relance le 07/01</span><span class="act-d"> · tâche créée à l’enregistrement</span></span><span class="faint sm">07/01</span></div></div>
    </section>
    <aside class="stack-l">
      <section><div class="sec-h"><h2>Propositions</h2><span class="meta">à confirmer</span></div>
        <div class="prop"><div class="sm"><b>Étape</b> : RDV planifié → Besoin qualifié</div><div class="row"><button class="btn btn-ghost btn-sm">Ignorer</button><button class="btn btn-secondary btn-sm">Confirmer</button></div></div>
        <div class="prop"><div class="sm"><b>Montant</b> : 2 984 € estimé → 1 574,15 € HT présenté + abonnement 49 €/mois<br><span class="faint">Budget confirmé par le prospect : 1 500 à 2 000 € HT (déclaratif)</span></div><div class="row"><button class="btn btn-ghost btn-sm">Ignorer</button><button class="btn btn-secondary btn-sm">Confirmer</button></div></div>
        <div class="cap faint">« Offre envoyée » ne sera proposée qu’après l’envoi réel du devis.</div></section>
      <section><div class="sec-h"><h2>Présentation enregistrée</h2><a class="act btn btn-ghost btn-sm" href="#/ss-historique">Historique${ic('chevron-right', 'i-sm')}</a></div>
        <div class="kv"><dt>Support</dt><dd>Couvreurs — Site vitrine v3, personnalisé</dd><dt>Durée</dt><dd>32 min · 8 diapositives sur 9</dd><dt>Mode</dt><dd>deux écrans · 1 incident de synchronisation</dd><dt>Notes privées</dt><dd>jamais transmises</dd></div></section>
      <button class="btn btn-primary" style="width:100%" data-toast="Conclusion enregistrée · RDV qualifié · relance du 07/01 créée">Enregistrer la conclusion</button>
    </aside>
  </div></div>`;
}
function ssHistorique() {
  const rows = [['31/12/2026 · 11:02', 'Couverture Delorme', 'Couvreurs — Site vitrine v3 · personnalisé', 'Deux écrans', '32 min', '8 / 9', '1 incident', true], ['22/12/2026 · 15:00', 'Cabinet Roussel', 'Cabinets — SEO local v2', 'Un écran sécurisé', '24 min', '7 / 7', '—'], ['09/12/2026 · 10:30', 'Menuiserie Arnaud', 'Couvreurs — Site vitrine v3 · adapté', 'Deux écrans', '28 min', '9 / 9', '—'], ['02/12/2026 · 09:00', 'Boulangerie Coste', 'Commerces — Refonte v1', 'Deux écrans', '35 min', '8 / 8', '—']];
  const det = [['1', 'Couverture', '1 min'], ['2', 'Signal Digital', '2 min'], ['3', 'Votre entreprise', '3 min'], ['4', 'Diagnostic', '7 min'], ['5', 'Problématiques', '5 min'], ['6', 'Solution proposée', '6 min'], ['7', 'Méthode', 'masquée'], ['8', 'Offre', '6 min'], ['9', 'Prochaines étapes', '2 min']];
  return `<div class="page">${oppHeader('hist')}
  <div class="sec-h"><h2>Historique des présentations</h2><span class="meta">toutes les opportunités · version exacte du support conservée</span></div>
  <div class="grid-2b hist">
    <section><table class="tbl"><thead><tr><th>Date</th><th>Entreprise</th><th>Support et mode</th><th class="num">Durée</th><th class="num">Diapos</th><th>Incidents</th></tr></thead><tbody>
      ${rows.map(([d, e, s, m, du, n, inc, sel]) => `<tr class="click ${sel ? 'sel' : ''}"><td>${d}</td><td class="main-c">${e}</td><td>${s}<span class="sub">${m}</span></td><td class="num">${du}</td><td class="num">${n}</td><td>${inc === '—' ? '<span class="faint">—</span>' : `<span class="pill warn">${inc}</span>`}</td></tr>`).join('')}</tbody></table></section>
    <aside class="stack-l"><section><div class="sec-h"><h2>31/12 · Couverture Delorme</h2></div>
      <div class="kv"><dt>Incident</dt><dd>11:14 · fenêtre publique sans réponse 8 s · rétablie</dd><dt>Notes privées</dt><dd>3 · jamais transmises</dd></div>
      <table class="tbl compact" style="margin-top:12px"><tbody>${det.map(([n, t, du]) => `<tr><td class="num faint">${n}</td><td class="main-c">${t}</td><td class="num ${du === 'masquée' ? 'faint' : ''}">${du}</td></tr>`).join('')}</tbody></table>
      <details class="adv"><summary>Détails techniques</summary><div class="kv"><dt>Empreinte du support</dt><dd class="num">SHA-256 3fa9…c21e</dd><dt>Fenêtres</dt><dd>publique 1920 × 1080 · présentateur 1440 × 900</dd></div></details><button class="btn btn-secondary btn-sm" style="margin-top:10px">${ic('download', 'i-sm')}Relevé PDF (sans notes)</button></section></aside>
  </div></div>`;
}

/* ------------------------------------------------------------------ Parcours transversal */
const FLOW = [
  ['Prospect', 'prospect-msg', 'auto', 'Recherche, analyse, score et premier message préparés par l’agent', 'Validation de la piste et approbation du message : vous'],
  ['Conversation', 'messagerie', 'auto', 'Réponse classée automatiquement ; brouillon automatique ou sur demande (réglage)', 'Envoi : votre clic'],
  ['Rendez-vous', 'messagerie', 'conf', 'Créneau détecté dans la réponse, proposé', 'Création après confirmation'],
  ['Opportunité', 'opportunite', 'auto', 'Créée automatiquement à la confirmation du RDV, ou rattachée ; entreprise, contact, besoin repris', 'Aucune action : la confirmation du RDV suffit'],
  ['Sales Studio', 'ss-prep', 'man', 'Brief sourcé, découverte, présentation : préparés sur demande', 'Vous lancez la session'],
  ['Devis', 'ss-devis', 'conf', 'Brouillon pré-rempli depuis l’offre, calculs du moteur existant', 'Finalisation et envoi : vous'],
  ['Signature', 'facturation', 'man', 'Signature à l’écran ou acceptation manuelle, journalisée', 'Envoi pour signature : vous'],
  ['Client', 'client', 'auto', 'Même fiche entreprise, statut « client » dérivé du devis accepté', 'Aucune ressaisie, aucun doublon'],
  ['Projet', 'facturation-transformer', 'conf', 'Proposé depuis un modèle : client, montant, prestations repris', 'Une seule confirmation, regroupée avec l’acompte'],
  ['Facturation', 'facture', 'auto', 'Brouillons préparés automatiquement : acompte à la signature, solde au jalon « Mise en ligne », abonnements, relances', 'Émission et envoi : vous'],
  ['Encaissement', 'finances-micro', 'man', 'Paiement enregistré ; livre des recettes mis à jour automatiquement', 'Saisie du paiement : vous (pas de banque connectée)'],
  ['Fidélisation', 'client', 'auto', 'Maintenance, avis, renouvellements recommandés automatiquement', 'Toute proposition au client : vous'],
];
function parcours() {
  const T = { auto: ['ok', 'Automatique'], conf: ['info', 'Avec confirmation'], man: ['warn', 'Manuelle'] };
  return `<div class="page">
  <div class="ph"><div><h1>Parcours de référence</h1><div class="sub">De la piste au client fidèle, sans ressaisie · chaque étape ouvre l’écran correspondant du prototype</div></div></div>
  <div class="row cap" style="gap:12px;margin-bottom:16px"><span class="pill ok">Automatique</span><span class="pill info">Avec confirmation</span><span class="pill warn">Manuelle</span><span class="faint">· aucun envoi commercial, aucun tarif ni document modifié sans validation humaine</span></div>
  <ol class="flow-l">${FLOW.map(([s, r, t, auto, human], i) => `<li><a href="#/${r}"><span class="fl-n">${i + 1}</span><span class="fl-s"><b>${s}</b><span class="pill ${T[t][0]}">${T[t][1]}</span></span><span class="fl-a sm">${auto}</span><span class="fl-h cap faint">${ic('user', 'i-sm')}${human}</span>${ic('chevron-right', 'i-sm faint')}</a></li>`).join('')}</ol>
  <div class="cap faint" style="margin-top:12px">Exemple suivi dans les maquettes : Couverture Delorme (piste → RDV → Sales Studio → devis), Menuiserie Arnaud (devis accepté → projet → acompte), Boulangerie Coste (client, projet, facture en retard, fidélisation).</div></div>`;
}

/* ------------------------------------------------------------------ États (vide, chargement, erreur, succès) */
function etats() {
  return `<div class="page">
  <div class="ph"><div><h1>États des écrans</h1><div class="sub">Composants communs à tous les modules · même ton, une action utile, jamais de donnée inventée</div></div></div>
  <div class="states">
    <div class="st-c"><div class="cap faint">Vide · Projets</div><div class="empty">${ic('folder-kanban')}<b>Aucun projet pour l’instant</b><span class="sm muted">Un projet vous est proposé quand un devis est accepté.</span><button class="btn btn-secondary btn-sm">Créer depuis un modèle</button></div></div>
    <div class="st-c"><div class="cap faint">Chargement · Factures</div><div class="skel" aria-busy="true" aria-label="Chargement des factures">${'<div class="sk-r"><i></i><i></i><i></i></div>'.repeat(4)}</div><div class="cap faint">Squelette après 300 ms ; aucun chiffre provisoire affiché</div></div>
    <div class="st-c"><div class="cap faint">Erreur · Relevé des emails</div><div class="err-b">${ic('circle-alert', 'err-t')}<div><b>Le relevé des emails a échoué</b><div class="sm muted">Serveur IMAP injoignable (délai dépassé). Aucune donnée perdue ; dernier relevé réussi à 09:05.</div><div class="row" style="margin-top:8px;gap:8px"><button class="btn btn-secondary btn-sm">Réessayer</button><button class="btn btn-ghost btn-sm">Diagnostics</button></div></div></div></div>
    <div class="st-c"><div class="cap faint">Succès · Émission</div><div class="toast st-toast">${ic('circle-check', 'pos')}<span>Facture F-2026-0021 émise · PDF figé</span><button class="btn btn-ghost btn-sm">Ouvrir</button></div><div class="cap faint">Disparaît après 4 s ; annulable quand l’action l’est</div></div>
    <div class="st-c"><div class="cap faint">Données insuffisantes · Prévisions</div><div class="empty">${ic('chart-no-axes-combined')}<b>Prévision indisponible</b><span class="sm muted">Il faut au moins 3 mois de paiements. Signal Desk n’extrapole pas à partir de moins.</span></div></div>
    <div class="st-c"><div class="cap faint">Hors ligne</div><div class="banner warn" style="margin:0">${ic('wifi-off')}<span>Hors ligne : tout reste utilisable ; envois et relevés reprendront à la reconnexion.</span></div></div>
  </div></div>`;
}

const SCREENS = [
  ['Pilotage', [['accueil', 'Accueil', 'v1.1 validée'], ['objectifs', 'Objectifs — suivi', 'nouveau'], ['objectifs-plan', 'Objectifs — plan et effort', 'nouveau'], ['objectifs-plan-brut', 'Objectifs — effort sans déduction du pipeline', 'correction finale']]],
  ['Acquisition et ventes', [['prospection', 'Campagnes', ''], ['campagne', 'Fiche campagne', ''], ['prospects', 'Pistes', ''], ['prospect', 'Panneau piste', ''], ['prospect-msg', 'Premier message', ''], ['messagerie', 'Messagerie', ''], ['opportunites', 'Pipeline', ''], ['opportunite', 'Fiche opportunité', '']]],
  ['Sales Studio', [['ss-prep', 'Préparation', ''], ['ss-decouverte', 'Découverte', ''], ['ss-editeur', 'Éditeur', ''], ['ss-presentateur', 'Présentateur', ''], ['ss-public', 'Fenêtre publique', ''], ['ss-mono', 'Mode un écran sécurisé', 'nouveau'], ['ss-mono-sortie', 'Sortie du mode un écran', 'correction finale'], ['ss-offre', 'Offre', ''], ['ss-devis', 'Devis (brouillon)', 'nouveau'], ['ss-conclusion', 'Conclusion du RDV', 'nouveau'], ['ss-historique', 'Historique des présentations', 'nouveau']]],
  ['Gestion', [['clients', 'Clients — liste', 'nouveau'], ['client', 'Fiche client 360°', 'nouveau'], ['projets', 'Projets — Kanban', 'nouveau'], ['projets-liste', 'Projets — liste', 'nouveau'], ['projet', 'Fiche projet', 'nouveau'], ['projets-modeles', 'Modèles de projets', 'nouveau'], ['facturation', 'Facturation — vue générale', 'nouveau'], ['factures', 'Factures et avoirs', 'nouveau'], ['facture', 'Facture et relance', 'nouveau'], ['facturation-transformer', 'Devis accepté → projet et factures', 'nouveau'], ['finances', 'Finances — synthèse', 'nouveau'], ['finances-tresorerie', 'Trésorerie', 'nouveau'], ['finances-micro', 'Micro-entreprise', 'nouveau']]],
  ['Transverse', [['parametres', 'Paramètres — entreprise', 'nouveau'], ['parametres-ia', 'Paramètres — IA et automatisation', 'nouveau'], ['parcours', 'Parcours de référence', 'nouveau'], ['etats', 'États vide, chargement, erreur, succès', 'nouveau'], ['palette', 'Palette de commandes', '']]],
];
function index() {
  return `<div class="page"><div class="ph"><div><h1>Signal Desk 2.0 — maquettes, phase 3.2</h1><div class="sub">Prototype autonome, isolé du code de production · données fictives · aucune connexion réseau · thème : bouton ${ic('sun-moon', 'i-sm')} en haut à droite</div></div><div class="ph-act"><a class="btn btn-primary" href="#/parcours">${ic('route')}Parcours de référence</a></div></div>
  ${SCREENS.map(([g, it]) => `<div class="sec-h"><h2>${g}</h2></div><div class="idx">${it.map(([r, t, s]) => `<a href="#/${r}"><span><b>${t}</b><br><span class="faint sm">${s || 'validé'}</span></span></a>`).join('')}</div>`).join('')}</div>`;
}
const ROUTES = { index, accueil, palette: accueil, prospection: campagnes, campagne, prospects, prospect, 'prospect-msg': prospectMsg,
  messagerie: () => messagerie(false), 'messagerie-reporter': () => messagerie(true), opportunites: () => opportunites(false), 'opportunites-clavier': () => opportunites(true), opportunite,
  'ss-prep': ssPrep, 'ss-decouverte': ssDecouverte, 'ss-editeur': () => ssEditeur(''), 'ss-ressources': () => ssEditeur('res'), 'ss-apercu': () => ssEditeur(''), 'ss-offre': ssOffre, 'ss-offre-client': ssOffreClient,
  objectifs, 'objectifs-plan': () => objectifsPlan(), 'objectifs-plan-brut': () => objectifsPlan(true), clients, client, projets, 'projets-liste': projetsListe, projet, 'projets-modeles': projetsModeles,
  facturation, 'facturation-transformer': factures, factures, facture, finances, 'finances-tresorerie': financesTresorerie, 'finances-micro': financesMicro,
  parametres, 'parametres-ia': parametresIa, 'ss-devis': ssDevis, 'ss-conclusion': ssConclusion, 'ss-historique': ssHistorique, parcours, etats };
const BARE = { 'ss-presentateur': () => ssPresentateur(false), 'ss-presentateur-perte': () => ssPresentateur(true), 'ss-public': () => ssPublic(false), 'ss-public-attente': () => ssPublic(true), 'ss-mono': ssMono, 'ss-mono-sortie': ssMonoSortie };
const OVERLAY = { palette: paletteOverlay, 'ss-apercu': apercuOverlay, 'facturation-transformer': transformerOverlay };

const RZ = {};
/* Lignes de tableau : atteignables au clavier, pagination visible au-delà de 8 lignes. */
function a11yTables(root) {
  root.querySelectorAll('tr.click').forEach((tr) => { tr.tabIndex = 0; tr.setAttribute('aria-selected', tr.classList.contains('sel') ? 'true' : 'false'); });
  root.querySelectorAll('#main table.tbl:not(.compact)').forEach((t) => {
    const n = t.tBodies[0] ? [...t.tBodies[0].rows].filter((r) => !r.classList.contains('tot') && !r.classList.contains('sub-r')).length : 0;
    if (n < 8 || t.nextElementSibling?.classList.contains('pager')) return;
    t.insertAdjacentHTML('afterend', `<div class="pager" role="navigation" aria-label="Pagination"><span>1–${n} sur ${n} · toutes les lignes affichées</span><span class="sp"></span><span>25 par page</span><button class="btn btn-ghost btn-sm" disabled aria-label="Page précédente">${ic('chevron-left', 'i-sm')}</button><button class="btn btn-ghost btn-sm" disabled aria-label="Page suivante">${ic('chevron-right', 'i-sm')}</button></div>`);
  });
}
function render() {
  const p = new URLSearchParams(location.search);
  if (p.get('theme') && !render.done) document.documentElement.dataset.theme = p.get('theme');
  render.done = true;
  const r = (location.hash.replace(/^#\//, '') || 'index').split('?')[0];
  const root = document.getElementById('root');
  if (BARE[r]) { root.innerHTML = BARE[r](); return; }
  const fn = ROUTES[r] || index;
  root.innerHTML = shell(r, fn(), { overlay: OVERLAY[r] ? OVERLAY[r]() : '' });
  a11yTables(root);
  const m = document.getElementById('main'); if (m) m.scrollTop = 0;
}
function toast(msg) {
  const z = document.querySelector('.toast-zone'); if (!z) return;
  const undo = /Annuler$/.test(msg); const t = document.createElement('div'); t.className = 'toast';
  t.innerHTML = `${ic('circle-check', 'pos')}<span>${msg.replace(/ · Annuler$/, '')}</span>${undo ? '<button class="btn btn-ghost btn-sm">Annuler</button>' : ''}`;
  z.appendChild(t); setTimeout(() => t.classList.add('out'), 3600); setTimeout(() => t.remove(), 3800);
}
window.addEventListener('hashchange', render);
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-theme-toggle]')) { const d = document.documentElement; d.dataset.theme = d.dataset.theme === 'dark' ? 'light' : 'dark'; }
  const tg = e.target.closest('[data-toggle]'); if (tg) document.documentElement.classList.toggle(tg.dataset.toggle);
  const ts = e.target.closest('[data-toast]'); if (ts && !ts.disabled) toast(ts.dataset.toast);
  if (e.target.closest('[data-palette]')) location.hash = '#/palette';
  if (e.target.classList.contains('overlay')) history.back();
});
/* Redimensionnement : pointeur, clavier (flèches ±16 px), double-clic pour revenir à la largeur par défaut */
let drag = null;
document.addEventListener('pointerdown', (e) => {
  const h = e.target.closest('.rz'); if (!h) return;
  e.preventDefault(); const cs = getComputedStyle(document.documentElement);
  drag = { v: h.dataset.rz, x: e.clientX, dir: +h.dataset.dir, min: +h.dataset.min, max: +h.dataset.max, start: parseFloat(cs.getPropertyValue(h.dataset.rz)) };
  document.body.classList.add('rz-on'); h.setPointerCapture(e.pointerId);
});
document.addEventListener('pointermove', (e) => {
  if (!drag) return; const w = Math.max(drag.min, Math.min(drag.max, drag.start + (e.clientX - drag.x) * drag.dir));
  document.documentElement.style.setProperty(drag.v, w + 'px');
});
document.addEventListener('pointerup', () => { drag = null; document.body.classList.remove('rz-on'); });
document.addEventListener('dblclick', (e) => { const h = e.target.closest('.rz'); if (h) document.documentElement.style.removeProperty(h.dataset.rz); });
document.addEventListener('keydown', (e) => {
  const h = e.target.closest && e.target.closest('.rz');
  if (h && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    e.preventDefault(); const cur = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(h.dataset.rz));
    const w = Math.max(+h.dataset.min, Math.min(+h.dataset.max, cur + (e.key === 'ArrowRight' ? 16 : -16) * +h.dataset.dir));
    document.documentElement.style.setProperty(h.dataset.rz, w + 'px'); return;
  }
  const mod = MAC ? e.metaKey : e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); location.hash = '#/palette'; }
  if (mod && e.key === '\\') { e.preventDefault(); document.documentElement.classList.toggle('side-collapsed'); }
  if (e.key === 'Escape' && OVERLAY[location.hash.slice(2)]) history.back();
  if (mod && /^[1-5]$/.test(e.key)) { e.preventDefault(); location.hash = '#/' + ['accueil', 'accueil', 'prospection', 'messagerie', 'opportunites'][+e.key - 1]; }
});
render();

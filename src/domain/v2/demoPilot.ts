/**
 * Campagne pilote : 10 prospects FICTIFS « clients directs » (Bourgogne) et
 * 10 prospects FICTIFS « partenaires » (France). Noms, SIREN (9000000xx) et
 * domaines sont inventés et marqués « Exemple » : aucune entreprise réelle.
 * Rien n'est envoyé : les messages sont seulement préparés et vérifiés.
 */
import type { Db } from '@/lib/db';
import { finding, saveAudit, type Finding } from '@/domain/prospecting/audit';
import { addOptout } from '@/domain/prospecting/compliance';
import { createCampaign } from '@/domain/prospecting/campaigns';
import { refreshScoreV2, syncV2Status } from '@/domain/prospecting/candidates';
import { partnerSignals } from '@/domain/prospecting/partners';
import { getSetting, setSetting } from '@/domain/settings';

/** Date de référence du pilote (mercredi). */
export const PILOT_NOW = '2026-12-23T10:00:00';

interface PilotCase {
  key: string;
  name: string;
  naf: string;
  segment: string;
  city: string;
  dept: string;
  created_on: string;
  headcount: string | null;
  individual?: boolean;
  finances?: { year: string; ca: number | null; resultat_net: number | null };
  rge?: boolean;
  etab_created_on?: string;
  executive?: [string, string] | null;
  site?: { state: string; url?: string; confirmedByHuman?: boolean; noSiteConfirmed?: boolean; partial?: boolean; findings?: Finding[] };
  email?: { address: string; status: string; source: string } | null;
  phone?: string | null;
  partnerPages?: { url: string; title: string; text: string }[];
  optout?: boolean;
  contactedDaysAgo?: number;
  /** Ce que le cas illustre (pour le rapport). */
  note: string;
}

const conf = (code: string, url: string, evidence?: string): Finding => ({ ...finding(code, evidence), url, observed_at: '2026-12-22T09:00:00.000Z', confidence: 'confirme' });
const nonConf = (code: string, url: string, evidence?: string): Finding => ({ ...finding(code, evidence), url, observed_at: '2026-12-22T09:00:00.000Z', confidence: 'non_confirme' });

export const DIRECT_CASES: PilotCase[] = [
  { key: 'D1', name: 'Toitures Exemple Dijon', naf: '43.91B', segment: 'couvreur', city: 'Dijon', dept: '21', created_on: '2026-08-10', headcount: null, individual: true, executive: ['Julien', 'Exemple'], site: { state: 'parking', url: 'https://toitures-exemple-dijon.fr/' }, email: { address: 'contact@toitures-exemple-dijon.fr', status: 'manuelle', source: 'manuel' }, phone: '03 80 00 00 01', note: 'Couvreur créé il y a 4 mois, domaine réservé mais en page d’attente.' },
  { key: 'D2', name: 'Couverture Martin Exemple', naf: '43.91B', segment: 'couvreur', city: 'Beaune', dept: '21', created_on: '2012-03-01', headcount: '02', finances: { year: '2024', ca: 420000, resultat_net: 31000 }, rge: true, etab_created_on: '2026-07-01', executive: ['Pierre', 'Martin'], site: { state: 'confirme', url: 'https://couverture-martin-exemple.fr/', findings: [conf('no_viewport', 'https://couverture-martin-exemple.fr/'), conf('psi_perf_low', 'https://couverture-martin-exemple.fr/', '31/100 sur mobile (PageSpeed)')] }, email: { address: 'contact@couverture-martin-exemple.fr', status: 'confirmee', source: 'site' }, phone: '03 80 00 00 02', note: 'Couvreur établi, comptes publiés, RGE, nouvel établissement ouvert il y a 5 mois, site confirmé avec deux dysfonctionnements confirmés.' },
  { key: 'D3', name: 'Piscines Exemple Bourgogne', naf: '43.99D', segment: 'pisciniste', city: 'Chalon-sur-Saône', dept: '71', created_on: '2018-05-14', headcount: '03', finances: { year: '2024', ca: 910000, resultat_net: 64000 }, executive: ['Claire', 'Exemple'], site: { state: 'confirme', url: 'https://piscines-exemple-bourgogne.fr/', findings: [conf('no_meta_description', 'https://piscines-exemple-bourgogne.fr/')] }, email: { address: 'devis@piscines-exemple-bourgogne.fr', status: 'confirmee', source: 'site' }, phone: '03 85 00 00 03', note: 'Pisciniste solide mais site en bon état : besoin faible.' },
  { key: 'D4', name: 'Exemple Piscines et Spas', naf: '43.99D', segment: 'pisciniste', city: 'Auxerre', dept: '89', created_on: '2026-05-20', headcount: '01', executive: ['Marc', 'Exemple'], site: { state: 'non_trouve', noSiteConfirmed: true }, email: { address: 'exemple.piscines@orange.fr', status: 'manuelle', source: 'manuel' }, phone: '03 86 00 00 04', note: 'Pisciniste créé il y a 7 mois ; absence de site confirmée par vous.' },
  { key: 'D5', name: 'Rénovation Exemple Habitat', naf: '43.39Z', segment: 'renovation', city: 'Dijon', dept: '21', created_on: '2015-09-01', headcount: '11', finances: { year: '2024', ca: 1250000, resultat_net: 48000 }, executive: ['Sophie', 'Exemple'], site: { state: 'confirme', url: 'https://renovation-exemple-habitat.fr/', partial: true, findings: [nonConf('thin_content', 'https://renovation-exemple-habitat.fr/', '14 mots')] }, email: { address: 'contact@renovation-exemple-habitat.fr', status: 'confirmee', source: 'site' }, phone: '03 80 00 00 05', note: 'Grande entreprise de rénovation, site JavaScript (audit partiel) : besoin non vérifiable.' },
  { key: 'D6', name: 'Exemple Rénov 71', naf: '41.20B', segment: 'renovation', city: 'Mâcon', dept: '71', created_on: '2026-10-05', headcount: null, individual: true, executive: null, site: { state: 'non_trouve' }, email: null, phone: '03 85 00 00 06', note: 'Créée il y a 2 mois, aucun site trouvé (non confirmé), pas d’email.' },
  { key: 'D7', name: 'Maçonnerie Exemple', naf: '43.99C', segment: 'renovation', city: 'Nevers', dept: '58', created_on: '2009-02-01', headcount: '01', executive: ['Luc', 'Exemple'], site: { state: 'contradictoire', url: 'https://maconnerie-exemple.fr/' }, email: { address: 'contact@maconnerie-exemple.fr', status: 'incertaine', source: 'site' }, phone: '03 86 00 00 07', note: 'Homonyme dans un autre département : identité contradictoire.' },
  { key: 'D8', name: 'SAS Exemple Bâtiment', naf: '43.21A', segment: 'recente', city: 'Sens', dept: '89', created_on: '2026-06-15', headcount: null, executive: ['Nora', 'Exemple'], site: { state: 'probable', url: 'https://exemple-batiment-sens.fr/' }, email: { address: 'contact@exemple-batiment-sens.fr', status: 'incertaine', source: 'site' }, phone: '03 86 00 00 08', note: 'Entreprise créée il y a 6 mois, site probable, adresse à vérifier.' },
  { key: 'D9', name: 'Charpente Exemple', naf: '43.91A', segment: 'couvreur', city: 'Montbard', dept: '21', created_on: '2020-01-10', headcount: '02', finances: { year: '2024', ca: 260000, resultat_net: 12000 }, executive: ['Hugo', 'Exemple'], site: { state: 'confirme', url: 'https://charpente-exemple.fr/', findings: [conf('no_https', 'http://charpente-exemple.fr/'), conf('no_title', 'http://charpente-exemple.fr/')] }, email: { address: 'contact@charpente-exemple.fr', status: 'confirmee', source: 'site' }, phone: '03 80 00 00 09', contactedDaysAgo: 40, note: 'Bon profil, mais déjà contacté il y a 40 jours.' },
  { key: 'D10', name: 'Exemple Piscines Services', naf: '43.99D', segment: 'pisciniste', city: 'Le Creusot', dept: '71', created_on: '2016-04-01', headcount: '02', finances: { year: '2024', ca: 380000, resultat_net: 20000 }, executive: ['Anne', 'Exemple'], site: { state: 'confirme', url: 'https://exemple-piscines-services.fr/', findings: [conf('no_viewport', 'https://exemple-piscines-services.fr/')] }, email: { address: 'contact@exemple-piscines-services.fr', status: 'confirmee', source: 'site' }, phone: '03 85 00 00 10', optout: true, note: 'A demandé à ne plus être contacté (opposition).' },
];

const P = (host: string, path: string, title: string, text: string) => ({ url: `https://${host}${path}`, title, text });

export const PARTNER_CASES: PilotCase[] = [
  { key: 'P1', name: 'Agence Exemple Com', naf: '73.11Z', segment: 'agence_com', city: 'Lyon', dept: '69', created_on: '2016-02-01', headcount: '03', finances: { year: '2024', ca: 610000, resultat_net: 42000 }, executive: ['Léa', 'Exemple'], site: { state: 'confirme', url: 'https://agence-exemple-com.fr/' }, partnerPages: [P('agence-exemple-com.fr', '/', 'Agence Exemple Com', 'Agence de communication : identité visuelle, logo, print, réseaux sociaux et stratégie de marque.'), P('agence-exemple-com.fr', '/partenaires', 'Nos partenaires', 'Nous travaillons avec un réseau de partenaires indépendants.')], email: { address: 'bonjour@agence-exemple-com.fr', status: 'confirmee', source: 'site' }, phone: '04 72 00 00 11', note: 'Agence de communication sans développement affiché, travaille avec des partenaires.' },
  { key: 'P2', name: 'Studio Exemple Graphique', naf: '74.10Z', segment: 'studio', city: 'Nantes', dept: '44', created_on: '2026-04-12', headcount: '00', individual: true, executive: ['Tom', 'Exemple'], site: { state: 'confirme', url: 'https://studio-exemple-graphique.fr/' }, partnerPages: [P('studio-exemple-graphique.fr', '/', 'Studio Exemple', 'Studio de design graphique : logos, identité visuelle, illustrations.')], email: { address: 'tom@studio-exemple-graphique.fr', status: 'confirmee', source: 'site' }, phone: null, note: 'Studio créé il y a 8 mois, spécialité complémentaire (design).' },
  { key: 'P3', name: 'Exemple Web Agency', naf: '62.01Z', segment: 'agence_web', city: 'Lille', dept: '59', created_on: '2014-06-01', headcount: '11', finances: { year: '2024', ca: 1500000, resultat_net: 90000 }, executive: ['Karim', 'Exemple'], site: { state: 'confirme', url: 'https://exemple-web-agency.fr/' }, partnerPages: [P('exemple-web-agency.fr', '/', 'Exemple Web Agency', 'Création de sites WordPress et développement sur mesure.'), P('exemple-web-agency.fr', '/recrutement', 'Recrutement', 'Nous recrutons un développeur WordPress / PHP en CDI. Offre publiée le 02/12/2026.')], email: { address: 'contact@exemple-web-agency.fr', status: 'confirmee', source: 'site' }, phone: '03 20 00 00 13', note: 'Agence web qui recrute un développeur : besoin de renfort probable.' },
  { key: 'P4', name: 'Exemple Digital', naf: '63.12Z', segment: 'agence_web', city: 'Bordeaux', dept: '33', created_on: '2019-09-01', headcount: '02', executive: ['Inès', 'Exemple'], site: { state: 'probable', url: 'https://exemple-digital.fr/' }, partnerPages: [P('exemple-digital.fr', '/', 'Exemple Digital', 'Sites Shopify et WordPress. Nous travaillons aussi en marque blanche pour d’autres agences.')], email: { address: 'contact@exemple-digital.fr', status: 'incertaine', source: 'site' }, phone: '05 56 00 00 14', note: 'Mentionne la marque blanche, mais site seulement probable et adresse à vérifier.' },
  { key: 'P5', name: 'Exemple SEO Conseil', naf: '70.22Z', segment: 'consultant_seo', city: 'Toulouse', dept: '31', created_on: '2021-03-01', headcount: null, individual: true, executive: ['Paul', 'Exemple'], site: { state: 'confirme', url: 'https://exemple-seo-conseil.fr/' }, partnerPages: [P('exemple-seo-conseil.fr', '/', 'Exemple SEO Conseil', 'Consultant en référencement naturel (SEO) : audit, stratégie de contenu, netlinking.')], email: { address: 'paul@exemple-seo-conseil.fr', status: 'manuelle', source: 'manuel' }, phone: null, note: 'Consultant SEO seul, sans développement affiché.' },
  { key: 'P6', name: 'Agence Exemple Communication', naf: '73.11Z', segment: 'agence_com', city: 'Lyon', dept: '69', created_on: '2008-01-15', headcount: '12', finances: { year: '2024', ca: 2100000, resultat_net: 150000 }, executive: ['Marie', 'Exemple'], site: { state: 'non_trouve' }, email: null, phone: '04 72 00 00 16', note: 'Grosse agence, mais site non trouvé : aucun indice lu, pas d’email.' },
  { key: 'P7', name: 'Exemple Création Studio', naf: '74.10Z', segment: 'studio', city: 'Rennes', dept: '35', created_on: '2017-05-01', headcount: '01', finances: { year: '2024', ca: 95000, resultat_net: 8000 }, executive: ['Yann', 'Exemple'], site: { state: 'confirme', url: 'https://exemple-creation-studio.fr/' }, partnerPages: [P('exemple-creation-studio.fr', '/', 'Exemple Création', 'Studio de création : branding, vidéo et photo.'), P('exemple-creation-studio.fr', '/carrieres', 'Carrières', 'Rejoignez-nous : nous recherchons un(e) chargé(e) de communication.')], email: { address: 'hello@exemple-creation-studio.fr', status: 'confirmee', source: 'site' }, phone: '02 99 00 00 17', note: 'Studio qui recrute (profil non technique), spécialité complémentaire.' },
  { key: 'P8', name: 'Exemple Référencement', naf: '73.11Z', segment: 'consultant_seo', city: 'Marseille', dept: '13', created_on: '2026-09-01', headcount: '00', individual: true, executive: ['Sarah', 'Exemple'], site: { state: 'confirme', url: 'https://exemple-referencement.fr/' }, partnerPages: [P('exemple-referencement.fr', '/', 'Exemple Référencement', 'Référencement local et SEO. Je travaille avec des freelances pour la partie technique.')], email: { address: 'sarah@exemple-referencement.fr', status: 'confirmee', source: 'site' }, phone: null, note: 'Consultante SEO installée il y a 3 mois, travaille avec des freelances.' },
  { key: 'P9', name: 'Exemple Agence Web Nord', naf: '62.01Z', segment: 'agence_web', city: 'Amiens', dept: '80', created_on: '2013-11-01', headcount: '02', executive: ['Eric', 'Exemple'], site: { state: 'contradictoire', url: 'https://exemple-agence-web-nord.com/' }, email: { address: 'contact@exemple-agence-web-nord.com', status: 'incertaine', source: 'site' }, phone: '03 22 00 00 19', note: 'Site trouvé qui ne correspond pas clairement à l’entreprise (homonyme).' },
  { key: 'P10', name: 'Exemple Com et Print', naf: '73.11Z', segment: 'agence_com', city: 'Strasbourg', dept: '67', created_on: '2011-04-01', headcount: '02', finances: { year: '2024', ca: 300000, resultat_net: -15000 }, executive: ['Julie', 'Exemple'], site: { state: 'confirme', url: 'https://exemple-com-print.fr/' }, partnerPages: [P('exemple-com-print.fr', '/', 'Exemple Com & Print', 'Communication et impression : flyers, logos, signalétique.')], email: { address: 'contact@exemple-com-print.fr', status: 'confirmee', source: 'site' }, phone: '03 88 00 00 20', note: 'Agence de communication rentable ? Non : résultat net négatif publié.' },
];

/** Crée les deux campagnes pilotes et insère les 20 prospects fictifs (base de test uniquement). */
export async function seedPilot(db: Db): Promise<{ direct: number; partner: number; ids: Record<string, number> }> {
  // Offres d'exemple supposées relues et validées pour le pilote (sans prix : aucun prix n'est inventé).
  const com = await getSetting(db, 'commercial');
  await setSetting(db, 'commercial', { ...com, offers: com.offers.map((o) => ({ ...o, validated: true })) });
  const direct = await createCampaign(db, { name: 'Pilote — artisans Bourgogne', family: 'direct', segments: ['couvreur', 'pisciniste', 'renovation', 'recente'], objective: 'Comparer les approches avant toute campagne réelle', zone: { mode: 'region', region: 'bourgogne' }, daily_new_cap: 10, offer_key: 'site_artisan' });
  const partner = await createCampaign(db, { name: 'Pilote — partenaires France', family: 'partenaire', segments: ['agence_web', 'agence_com', 'studio', 'consultant_seo'], objective: 'Trouver deux agences partenaires en marque blanche', zone: { mode: 'france' }, daily_new_cap: 10, offer_key: 'marque_blanche' });
  const ids: Record<string, number> = {};
  let n = 0;
  for (const [cases, campId, family] of [[DIRECT_CASES, direct, 'direct'], [PARTNER_CASES, partner, 'partenaire']] as const) {
    for (const k of cases) {
      n++;
      const extra: Record<string, unknown> = { is_individual: !!k.individual, website_how: 'données fictives (pilote)' };
      if (k.finances) extra.finances = k.finances;
      if (k.rge) extra.rge = true;
      if (k.etab_created_on) extra.etab_created_on = k.etab_created_on;
      if (k.partnerPages) extra.partner = partnerSignals(k.partnerPages, '2026-12-22T09:00:00.000Z');
      const r = await db.run(
        `INSERT INTO prospect_candidates (siren, name, naf_code, naf_label, headcount_range, created_on, city, department, postal_code, executives, source, status, campaign_id, family, segment,
           website, website_status, site_state, site_source, site_confidence, site_confirmed_at, no_site_confirmed_at, email, email_status, email_source, phone, score, analysed_at, extra)
         VALUES (?, ?, ?, '', ?, ?, ?, ?, ?, ?, 'Pilote (fictif)', 'analyse', ?, ?, ?, ?, 'inconnu', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '2026-12-22T09:00:00.000Z', ?)`,
        [
          `9000000${String(n).padStart(2, '0')}`, k.name, k.naf, k.headcount, k.created_on, k.city, k.dept, `${k.dept}000`,
          JSON.stringify(k.executive ? [{ first_name: k.executive[0], last_name: k.executive[1], role: 'Gérant' }] : []),
          campId, family, k.segment, k.site?.url ?? null, k.site?.state ?? null, k.site?.url ? 'google' : 'aucune', k.site?.state === 'confirme' ? 'haute' : 'faible',
          k.site?.confirmedByHuman ? '2026-12-22T09:00:00.000Z' : null, k.site?.noSiteConfirmed ? '2026-12-22T09:00:00.000Z' : null,
          k.email?.address ?? null, k.email?.status ?? null, k.email?.source ?? null, k.phone ?? null, JSON.stringify(extra),
        ],
      );
      const id = r.lastInsertId;
      ids[k.key] = id;
      if (family === 'direct' && k.site) {
        const f = k.site.findings ?? (k.site.state === 'non_trouve' ? [{ ...finding('no_website'), confidence: k.site.noSiteConfirmed ? 'confirme' : 'non_confirme' } as Finding] : []);
        await saveAudit(db, id, { findings: f, data: k.site.url ? ({ url: k.site.url, final_url: k.site.url, partial: k.site.partial ? 'page construite par JavaScript (application) : contenu non lu par l’analyse' : null, emails: [], phones: [], social: {}, pages: [] } as any) : null }, k.site.url);
      }
      if (k.optout) await addOptout(db, 'siren', `9000000${String(n).padStart(2, '0')}`, 'Pilote : demande STOP fictive');
      if (k.contactedDaysAgo) {
        const at = new Date(new Date(PILOT_NOW).getTime() - k.contactedDaysAgo * 86400000).toISOString();
        await db.run("INSERT INTO outreach_drafts (candidate_id, channel, step, recipient, subject, body, status, sent_at) VALUES (?, 'email', 0, ?, 'Ancien message', 'Ancien message', 'envoye', ?)", [id, k.email?.address ?? null, at]);
      }
      if (k.optout) await db.run("UPDATE prospect_candidates SET status = 'oppose' WHERE id = ?", [id]);
      await refreshScoreV2(db, id);
      await syncV2Status(db, id);
    }
  }
  return { direct, partner, ids };
}

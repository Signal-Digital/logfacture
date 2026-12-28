/** Libellés NAF (sections et divisions), utilisés dans les fiches et les messages. */

export const NAF_SECTIONS: Record<string, string> = {
  A: 'Agriculture, sylviculture et pêche',
  B: 'Industries extractives',
  C: 'Industrie manufacturière',
  D: "Production et distribution d'énergie",
  E: "Eau, assainissement, déchets",
  F: 'Construction',
  G: 'Commerce ; réparation automobile',
  H: 'Transports et entreposage',
  I: 'Hébergement et restauration',
  J: 'Information et communication',
  K: 'Activités financières et d\'assurance',
  L: 'Activités immobilières',
  M: 'Activités spécialisées, scientifiques et techniques',
  N: 'Services administratifs et de soutien',
  O: 'Administration publique',
  P: 'Enseignement',
  Q: 'Santé humaine et action sociale',
  R: 'Arts, spectacles et activités récréatives',
  S: 'Autres activités de services',
  T: 'Activités des ménages',
  U: 'Activités extraterritoriales',
};

/** Libellé court de chaque division (2 premiers chiffres du code NAF), au singulier « métier ». */
export const NAF_DIVISIONS: Record<string, string> = {
  '01': 'agriculture', '02': 'sylviculture', '03': 'pêche et aquaculture', '05': 'extraction', '06': 'extraction', '07': 'extraction', '08': 'carrières', '09': 'services extractifs',
  '10': 'industrie alimentaire', '11': 'fabrication de boissons', '12': 'industrie du tabac', '13': 'textile', '14': 'habillement', '15': 'cuir et chaussure', '16': 'travail du bois',
  '17': 'industrie du papier', '18': 'imprimerie', '19': 'raffinage', '20': 'industrie chimique', '21': 'industrie pharmaceutique', '22': 'plasturgie', '23': 'matériaux de construction',
  '24': 'métallurgie', '25': 'travail des métaux', '26': 'électronique', '27': 'équipements électriques', '28': 'fabrication de machines', '29': 'industrie automobile', '30': 'matériels de transport',
  '31': 'fabrication de meubles', '32': 'fabrication artisanale', '33': 'réparation et installation de machines', '35': 'énergie', '36': 'distribution d\'eau', '37': 'assainissement', '38': 'gestion des déchets',
  '39': 'dépollution', '41': 'construction de bâtiments', '42': 'génie civil', '43': 'travaux du bâtiment', '45': 'commerce et réparation automobile', '46': 'commerce de gros', '47': 'commerce de détail',
  '49': 'transport terrestre', '50': 'transport par eau', '51': 'transport aérien', '52': 'logistique', '53': 'livraison et courrier', '55': 'hébergement', '56': 'restauration',
  '58': 'édition', '59': 'audiovisuel', '60': 'radio et télévision', '61': 'télécommunications', '62': 'informatique', '63': 'services d\'information', '64': 'services financiers',
  '65': 'assurance', '66': 'services financiers', '68': 'immobilier', '69': 'activités juridiques et comptables', '70': 'conseil de gestion', '71': 'architecture et ingénierie', '72': 'recherche',
  '73': 'publicité et études de marché', '74': 'activités spécialisées (design, photographie…)', '75': 'activités vétérinaires', '77': 'location', '78': 'emploi et recrutement', '79': 'agence de voyage et tourisme',
  '80': 'sécurité', '81': 'nettoyage et services aux bâtiments', '82': 'services aux entreprises', '84': 'administration publique', '85': 'enseignement et formation', '86': 'santé',
  '87': 'hébergement médico-social', '88': 'action sociale', '90': 'arts et spectacles', '91': 'culture et patrimoine', '92': 'jeux', '93': 'sport et loisirs', '94': 'associations',
  '95': 'réparation', '96': 'services à la personne (coiffure, beauté…)', '97': 'emploi à domicile', '98': 'ménages', '99': 'organisations internationales',
};

export function nafDivisionLabel(code: string | null | undefined): string {
  if (!code) return '';
  return NAF_DIVISIONS[code.slice(0, 2)] ?? '';
}

/** Section NAF (lettre) d'un code (ex. 56.10A → I). */
export function nafSection(code: string | null | undefined): string {
  if (!code) return '';
  const d = Number(code.slice(0, 2));
  const ranges: [number, number, string][] = [
    [1, 3, 'A'], [5, 9, 'B'], [10, 33, 'C'], [35, 35, 'D'], [36, 39, 'E'], [41, 43, 'F'], [45, 47, 'G'], [49, 53, 'H'], [55, 56, 'I'], [58, 63, 'J'],
    [64, 66, 'K'], [68, 68, 'L'], [69, 75, 'M'], [77, 82, 'N'], [84, 84, 'O'], [85, 85, 'P'], [86, 88, 'Q'], [90, 93, 'R'], [94, 96, 'S'], [97, 98, 'T'], [99, 99, 'U'],
  ];
  return ranges.find(([a, b]) => d >= a && d <= b)?.[2] ?? '';
}

/** Activités qui sont vos concurrents directs (agences web, édition de logiciels, publicité) : jamais proposées. */
export const COMPETITOR_NAF = ['62.01Z', '62.02A', '62.09Z', '63.11Z', '63.12Z', '73.11Z', '58.29C'];

/** Tous les départements (métropole, Corse, outre-mer). */
export const ALL_DEPARTMENTS: string[] = [
  ...Array.from({ length: 95 }, (_, i) => String(i + 1).padStart(2, '0')).filter((d) => d !== '20'),
  '2A', '2B', '971', '972', '973', '974', '976',
];

/** Noms des départements (codes officiels INSEE), pour les listes de choix. */
export const DEPARTMENT_NAMES: Record<string, string> = {
  '01': "Ain",
  '02': "Aisne",
  '03': "Allier",
  '04': "Alpes-de-Haute-Provence",
  '05': "Hautes-Alpes",
  '06': "Alpes-Maritimes",
  '07': "Ardèche",
  '08': "Ardennes",
  '09': "Ariège",
  '10': "Aube",
  '11': "Aude",
  '12': "Aveyron",
  '13': "Bouches-du-Rhône",
  '14': "Calvados",
  '15': "Cantal",
  '16': "Charente",
  '17': "Charente-Maritime",
  '18': "Cher",
  '19': "Corrèze",
  '2A': "Corse-du-Sud",
  '2B': "Haute-Corse",
  '21': "Côte-d'Or",
  '22': "Côtes-d'Armor",
  '23': "Creuse",
  '24': "Dordogne",
  '25': "Doubs",
  '26': "Drôme",
  '27': "Eure",
  '28': "Eure-et-Loir",
  '29': "Finistère",
  '30': "Gard",
  '31': "Haute-Garonne",
  '32': "Gers",
  '33': "Gironde",
  '34': "Hérault",
  '35': "Ille-et-Vilaine",
  '36': "Indre",
  '37': "Indre-et-Loire",
  '38': "Isère",
  '39': "Jura",
  '40': "Landes",
  '41': "Loir-et-Cher",
  '42': "Loire",
  '43': "Haute-Loire",
  '44': "Loire-Atlantique",
  '45': "Loiret",
  '46': "Lot",
  '47': "Lot-et-Garonne",
  '48': "Lozère",
  '49': "Maine-et-Loire",
  '50': "Manche",
  '51': "Marne",
  '52': "Haute-Marne",
  '53': "Mayenne",
  '54': "Meurthe-et-Moselle",
  '55': "Meuse",
  '56': "Morbihan",
  '57': "Moselle",
  '58': "Nièvre",
  '59': "Nord",
  '60': "Oise",
  '61': "Orne",
  '62': "Pas-de-Calais",
  '63': "Puy-de-Dôme",
  '64': "Pyrénées-Atlantiques",
  '65': "Hautes-Pyrénées",
  '66': "Pyrénées-Orientales",
  '67': "Bas-Rhin",
  '68': "Haut-Rhin",
  '69': "Rhône",
  '70': "Haute-Saône",
  '71': "Saône-et-Loire",
  '72': "Sarthe",
  '73': "Savoie",
  '74': "Haute-Savoie",
  '75': "Paris",
  '76': "Seine-Maritime",
  '77': "Seine-et-Marne",
  '78': "Yvelines",
  '79': "Deux-Sèvres",
  '80': "Somme",
  '81': "Tarn",
  '82': "Tarn-et-Garonne",
  '83': "Var",
  '84': "Vaucluse",
  '85': "Vendée",
  '86': "Vienne",
  '87': "Haute-Vienne",
  '88': "Vosges",
  '89': "Yonne",
  '90': "Territoire de Belfort",
  '91': "Essonne",
  '92': "Hauts-de-Seine",
  '93': "Seine-Saint-Denis",
  '94': "Val-de-Marne",
  '95': "Val-d'Oise",
  '971': "Guadeloupe",
  '972': "Martinique",
  '973': "Guyane",
  '974': "La Réunion",
  '976': "Mayotte",
};

/** Sections parcourues, dans l'ordre (les plus demandeuses de sites en premier). */
export const SECTION_ROTATION = ['F', 'G', 'I', 'S', 'M', 'Q', 'C', 'N', 'R', 'H', 'P', 'L', 'J', 'A', 'E'];

export const LEGAL_FORMS: Record<string, string> = {
  '1000': 'Entrepreneur individuel',
  '5499': 'SARL', '5498': 'EURL', '5710': 'SAS', '5720': 'SASU', '5599': 'SA', '5202': 'SNC', '6540': 'SCI', '6585': 'SCI', '5485': 'SELARL', '5785': 'SELAS', '6589': 'SCM', '5306': 'SCS',
};

export function legalFormLabel(code: string | null | undefined): string {
  if (!code) return '';
  return LEGAL_FORMS[code] ?? (code.startsWith('54') ? 'SARL' : code.startsWith('57') ? 'SAS' : code.startsWith('55') || code.startsWith('56') ? 'SA' : '');
}

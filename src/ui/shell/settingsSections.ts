/** Paramètres V2 : 11 sections (FUNCTIONAL_ARCHITECTURE, AC-PAR-01). Mots-clés pour la recherche. */
export interface SettingsSectionDef { id: string; label: string; keywords: string[] }

export const SETTINGS_SECTIONS: SettingsSectionDef[] = [
  { id: 'general', label: 'Général', keywords: ['pipeline', 'étapes', 'projets', 'automatisations', 'relances', 'aide', 'raccourcis', 'langue'] },
  { id: 'entreprise', label: 'Entreprise', keywords: ['raison sociale', 'siret', 'siren', 'adresse', 'logo', 'mentions légales', 'iban', 'coordonnées'] },
  { id: 'catalogue', label: 'Catalogue et tarifs', keywords: ['prestations', 'tarifs', 'prix', 'forfaits', 'services'] },
  { id: 'documents', label: 'Documents et modèles', keywords: ['modèles', 'gabarits', 'pdf', 'docx', 'documents', 'fichiers'] },
  { id: 'email', label: 'Email et agenda', keywords: ['smtp', 'imap', 'messagerie', 'signature email', 'agenda', 'calendrier', 'domaine'] },
  { id: 'prospection', label: 'Prospection et IA', keywords: ['agent', 'campagnes', 'plafond', 'envois', 'quota', 'ia', 'intelligence artificielle', 'pagespeed', 'services', 'rgpd', 'opposition'] },
  { id: 'facturation', label: 'Facturation', keywords: ['tva', 'numérotation', 'devis', 'factures', 'paiement', 'pénalités', 'acompte', 'conditions'] },
  { id: 'apparence', label: 'Apparence', keywords: ['thème', 'sombre', 'clair', 'densité', 'menu'] },
  { id: 'securite', label: 'Sécurité', keywords: ['mot de passe', 'verrouillage', 'trousseau', 'identifiants'] },
  { id: 'sauvegardes', label: 'Sauvegardes', keywords: ['sauvegarde', 'restauration', 'export', 'copie'] },
  { id: 'diagnostics', label: 'Diagnostics et maintenance', keywords: ['journal', 'réseau', 'diagnostic', 'zone de danger', 'réinitialiser', 'version', 'données de démonstration'] },
];

export function searchSettings(q: string): SettingsSectionDef[] {
  const n = norm(q);
  if (n.length < 2) return [];
  return SETTINGS_SECTIONS.filter((s) => norm(s.label).includes(n) || s.keywords.some((k) => norm(k).includes(n)));
}

export function norm(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

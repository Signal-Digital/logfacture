/**
 * Lot 0 (AC-NR-07) — registre des protections : chaque automatisme protégé de
 * la 0.13 est couvert par au moins un test NOMMÉ. Ce test échoue si l'un de
 * ces tests est renommé ou supprimé : toute évolution doit mettre le registre
 * (et docs/v2/LOT0_VALIDATION.md) à jour explicitement.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type Ref = { file: string; name: string };
const T = (file: string, name: string): Ref => ({ file: `tests/${file}`, name });
const E2E = (name: string): Ref => ({ file: 'e2e/journeys.spec.ts', name });
const RS = (file: string, name: string): Ref => ({ file: `src-tauri/src/${file}`, name });

export const PROTECTIONS: Record<string, Ref[]> = {
  'Suspension globale (sending_paused)': [
    T('phase1-reliability.test.ts', 'suspension par défaut : aucun envoi, ni relance dans la file'),
    T('phase2-acquisition.test.ts', 'suspension globale maintenue par défaut'),
    E2E('suspension globale ⇒ aucun envoi'),
  ],
  'Plafonds 20 / 40, week-end, espacement (sendGuard)': [
    T('lot0-protections.test.ts', '21e premier contact refusé, puis 41e envoi du jour refusé (relances comprises)'),
    T('phase1-reliability.test.ts', 'dépassement du plafond : nouveaux contacts puis total quotidien ; week-end'),
    T('phase1-reliability.test.ts', 'espacement des envois'),
    T('phase2-acquisition.test.ts', 'plafond global commun à toutes les campagnes'),
    T('phase2-acquisition.test.ts', 'relances dues prioritaires : la capacité restante leur est réservée'),
  ],
  'Validation humaine (pilotReviewBlock, approveFirstEmail)': [
    T('phase3-conversion.test.ts', 'validation manuelle : ni prospect non validé, ni premier email non approuvé ne partent'),
    T('connected-services.test.ts', 'envoi SMTP : prêt seulement si configuré, prospect validé exigé, opposition respectée, relances planifiées'),
    E2E('validation d’un prospect et de son premier email (pilote), puis envoi simulé'),
  ],
  "Validateur d'affirmations (messageGuard)": [
    T('phase1-reliability.test.ts', 'affirmations non étayées, chiffres inventés, promesses, alarmisme, faux « Re: », lien, mention RGPD'),
    T('phase1-reliability.test.ts', 'message modifié à la main : nouvelle vérification ; envoi bloqué avec la raison'),
    T('phase2-acquisition.test.ts', 'référence citée sans validation : refusée ; référence validée : acceptée'),
  ],
  'Dédoublonnage (findDuplicates)': [
    T('phase1-reliability.test.ts', 'doublons sur 90 jours : même adresse, même domaine professionnel ; messageries grand public distinguées'),
    T('prospecting-agent.test.ts', 'opposition, doublon au moment de la validation et rattachement sans modification'),
  ],
  'Vérification IMAP avant relance': [
    T('phase1-reliability.test.ts', 'réponse reçue avant la relance : boîte lue juste avant, relance bloquée et annulée'),
    T('phase1-reliability.test.ts', 'échec de la synchronisation IMAP (ou boîte non configurée) : relance bloquée'),
  ],
  'Arrêt des relances sur réponse': [
    T('phase3-conversion.test.ts', 'toute réponse interrompt les relances ; une réponse est préparée mais jamais envoyée ; notification visible'),
    T('inbox.test.ts', 'synchronisation : STOP appliqué, relances suspendues (absence comprise), rebond signalé, messages sans rapport non conservés'),
    E2E('réponse → rendez-vous'),
  ],
  'Registre des oppositions (compliance)': [
    T('phase1-reliability.test.ts', 'listes d’opposition préservées : STOP reçu → opposition, relances annulées, aucun envoi'),
    T('phase2-acquisition.test.ts', "une opposition n'est jamais levée automatiquement (réponse, réanalyse, restauration)"),
    T('prospecting-foundation.test.ts', 'opposition RGPD : normalisation, annulation des messages, CRM signalé sans modification'),
  ],
  'Journal réseau (agent_http_log)': [
    T('prospecting-foundation.test.ts', 'aucune requête réseau tant que l’agent est désactivé ; chaque requête est journalisée'),
  ],
  'Budget IA (usage)': [
    T('connected-services.test.ts', 'IA : requête conforme (modèle, format JSON, effort, repli), coût, plafond'),
  ],
  'Secrets (trousseau, services.rs)': [
    RS('services.rs', 'secrets_limites_a_une_liste'),
    RS('services.rs', 'requetes_vers_hotes_fixes_uniquement'),
    RS('channel.rs', 'trousseau_distinct_de_la_production'),
  ],
  'Facture émise immuable': [
    T('billing.test.ts', 'une facture émise ne peut être ni supprimée, ni renumérotée, ni modifiée'),
    T('billing.test.ts', 'facture depuis un devis accepté, numérotation chronologique sans doublon'),
    E2E('devis → facture → paiement'),
  ],
  'Sauvegarde → restauration': [
    RS('backup.rs', 'backup_verify_restore_full_cycle'),
    RS('backup.rs', 'encrypted_backup_requires_passphrase_and_detects_tampering'),
    T('phase1-reliability.test.ts', 'base en version 11 avec données : sauvegarde demandée avant, rien de perdu, historique inconnu = NULL, envois suspendus'),
  ],
  'Isolation de la version de développement (lot 0)': [
    RS('channel.rs', 'canal_developpement_par_defaut'),
    RS('channel.rs', 'identifiant_de_production_refuse_en_developpement'),
    RS('channel.rs', 'envoi_et_lecture_refuses_en_developpement'),
    RS('services.rs', 'envoi_refuse_en_developpement_sans_connexion'),
    RS('mailbox.rs', 'imap_refuse_en_developpement_sans_connexion'),
    T('lot0-channel.test.ts', 'aucune tâche automatique dans la version de développement'),
  ],
};

const quoted = (name: string) => [`'${name}'`, `"${name}"`, `\`${name}\``];

describe('registre des protections (AC-NR-07)', () => {
  for (const [protection, refs] of Object.entries(PROTECTIONS)) {
    it(`${protection} : couverte par des tests nommés existants`, () => {
      expect(refs.length).toBeGreaterThan(0);
      for (const r of refs) {
        const src = readFileSync(r.file, 'utf8');
        const found = r.file.endsWith('.rs') ? new RegExp(`#\\[test\\][^]*?fn ${r.name}\\(`).test(src) : quoted(r.name).some((q) => src.includes(`(${q}`));
        expect(found, `${r.file} : « ${r.name} »`).toBe(true);
      }
    });
  }
});

/**
 * Paramètres V2 : 11 sections avec recherche (AC-PAR-01), réglages essentiels
 * visibles et réglages avancés repliés (AC-PAR-02). Les contenus existants
 * de la 0.13 sont intégrés tels quels : aucune règle de facturation, de
 * sauvegarde ou de l'agent n'est modifiée.
 */
import { ReferencesCard } from './present/ReferencesCard';
import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useApp } from '../../core/app';
import { Breadcrumb, Skeleton, Tabs } from '../../ds/components';
import { SETTINGS_SECTIONS, norm } from '../../shell/settingsSections';
import { MODULES, MOD_LABEL } from '../../shell/modules';
import {
  AppearanceSection, AutomationSection, BackupSection, CompanySection, EmailSection, HelpSection, NumberingSection, PaymentSection,
  PipelineSection, ProjectsSection, QuoteSection, SecuritySection, VatSection,
} from '../Settings';
import { JournalTab, ResetAgentCard, RgpdTab, SettingsTab } from '../prospecting/AgentPage';
import { CommercialSettingsCard } from '../prospecting/CommercialSettings';
import { DeliverabilityReportCard } from '../prospecting/ConversionUi';
import { ServicesTab } from '../prospecting/ServicesTab';
import { DemoDataCard } from './DemoData';
import { DeliverabilityCard } from './prospection/DeliverabilityCard';
import { PageSpeedKeyCard, ProspectionEssentialsCard, ReanalysisCard } from './prospection/ProspectionSettings';

const CatalogPage = lazy(async () => ({ default: (await import('../Catalog')).CatalogPage }));
const TemplatesPage = lazy(async () => ({ default: (await import('../Templates')).TemplatesPage }));
const DocumentsPage = lazy(async () => ({ default: (await import('../Documents')).DocumentsPage }));

function Advanced({ children, open, label = 'Réglages avancés' }: { children: ReactNode; open?: boolean; label?: string }) {
  return (
    <details className="v-adv-block" open={open}>
      <summary>{label}</summary>
      <div className="v-adv-body">{children}</div>
    </details>
  );
}

function Shortcuts() {
  const rows: [string, string][] = [
    [`${MOD_LABEL}K`, 'Palette : rechercher, aller à, créer'],
    [`${MOD_LABEL}N`, 'Menu Créer'],
    ...MODULES.map((m) => [`${MOD_LABEL}${m.key}`, m.label] as [string, string]),
    [`${MOD_LABEL}\\`, 'Replier / déplier la barre latérale'],
    ['Ctrl+Alt+P / D / F / A', 'Nouveau prospect / devis / facture / activité'],
    [`${MOD_LABEL}L`, 'Verrouiller (si un mot de passe est défini)'],
  ];
  return (
    <section className="card" aria-labelledby="sc-h" style={{ marginBottom: 16 }}>
      <h2 id="sc-h" className="v-h-card">Raccourcis clavier de la version 2</h2>
      <table className="v-tbl compact"><tbody>
        {rows.map(([k, l]) => <tr key={k}><td style={{ width: 220 }}><kbd>{k}</kbd></td><td>{l}</td></tr>)}
      </tbody></table>
    </section>
  );
}

function SectionBody({ id }: { id: string }) {
  const [params, setParams] = useSearchParams();
  switch (id) {
    case 'general':
      return (
        <>
          <Shortcuts />
          <PipelineSection />
          <Advanced open={params.get('vue') === 'aide'} label="Avancé : projets, automatisations, aide et réglementation">
            <ProjectsSection />
            <AutomationSection />
            <HelpSection />
          </Advanced>
        </>
      );
    case 'entreprise': return <><CompanySection /><ReferencesCard /></>;
    case 'catalogue': return <CatalogPage />;
    case 'documents': {
      const vue = params.get('vue') === 'documents' ? 'documents' : 'modeles';
      return (
        <>
          <div style={{ marginBottom: 16 }}>
            <Tabs label="Documents et modèles" value={vue} onChange={(k) => setParams(k === 'modeles' ? {} : { vue: k }, { replace: true })}
              tabs={[{ key: 'modeles', label: 'Modèles' }, { key: 'documents', label: 'Documents' }]} />
          </div>
          {vue === 'modeles' ? <TemplatesPage /> : <DocumentsPage />}
        </>
      );
    }
    case 'email':
      return (
        <>
          <EmailSection />
          <p className="v-muted v-sm">Les comptes d’envoi et de réception de l’agent (SMTP, IMAP) se règlent dans <Link to="/parametres/prospection">Prospection et IA</Link>, avec l’avertissement de domaine d’envoi.</p>
        </>
      );
    case 'prospection':
      return (
        <>
          <ProspectionEssentialsCard />
          <DeliverabilityCard />
          <PageSpeedKeyCard />
          <CommercialSettingsCard />
          <Advanced label="Avancé : tous les réglages de l’agent, services connectés (IA, Google, email), délivrabilité, opposition et RGPD">
            <SettingsTab />
            <ServicesTab />
            <DeliverabilityReportCard />
            <RgpdTab />
          </Advanced>
        </>
      );
    case 'facturation':
      return (
        <>
          <VatSection />
          <PaymentSection />
          <Advanced label="Avancé : numérotation, devis et signature">
            <NumberingSection />
            <QuoteSection />
          </Advanced>
        </>
      );
    case 'apparence': return <AppearanceSection />;
    case 'securite': return <SecuritySection />;
    case 'sauvegardes': return <BackupSection />;
    case 'diagnostics':
      return (
        <>
          <VersionCard />
          <DemoDataCard />
          <ReanalysisCard />
          <Advanced label="Avancé : journal réseau de l’agent">
            <JournalTab />
          </Advanced>
          <section className="v-danger-zone" aria-labelledby="dz-h">
            <h2 id="dz-h">Zone de danger</h2>
            <p className="v-sm v-muted">Actions irréversibles : une confirmation saisie et une sauvegarde préalable sont exigées.</p>
            <ResetAgentCard />
          </section>
        </>
      );
    default:
      return null;
  }
}

function VersionCard() {
  const { platform } = useApp();
  const i = platform.info;
  return (
    <section className="card" aria-labelledby="ver-h" style={{ marginBottom: 16 }}>
      <h2 id="ver-h" className="v-h-card">Version et environnement</h2>
      <dl className="v-kv">
        <dt>Version</dt><dd>{i.version}</dd>
        <dt>Canal</dt><dd>{i.channel === 'developpement' ? 'Développement (données, trousseau et sauvegardes isolés ; aucun email réel)' : i.channel ?? (platform.kind === 'browser' ? 'Démonstration navigateur' : 'Production')}</dd>
        {i.commit && <><dt>Révision</dt><dd>{i.commit}</dd></>}
        {i.identifier && <><dt>Identifiant</dt><dd>{i.identifier}</dd></>}
      </dl>
    </section>
  );
}

export function SettingsV2() {
  const section = useParams().section ?? 'general';
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    const n = norm(q);
    return n.length < 2 ? SETTINGS_SECTIONS : SETTINGS_SECTIONS.filter((s) => norm(s.label).includes(n) || s.keywords.some((k) => norm(k).includes(n)));
  }, [q]);
  const current = SETTINGS_SECTIONS.find((s) => s.id === section);
  if (!current) return <div className="v-mod-b">Section inconnue. <Link to="/parametres/general">Revenir aux paramètres</Link></div>;
  return (
    <div className="v-set">
      <nav className="v-set-nav" aria-label="Sections des paramètres">
        <div className="v-set-search">
          <Search size={14} aria-hidden="true" />
          <input type="search" className="v-input" placeholder="Rechercher un réglage" aria-label="Rechercher un réglage" value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && shown[0]) nav(`/parametres/${shown[0].id}`); }} />
        </div>
        {shown.map((s) => (
          <Link key={s.id} to={`/parametres/${s.id}`} className="v-nav-i" aria-current={s.id === section ? 'page' : undefined}>
            <span>{s.label}</span>
          </Link>
        ))}
        {shown.length === 0 && <p className="v-sm v-muted" style={{ padding: 8 }}>Aucune section ne correspond.</p>}
      </nav>
      <div className="v-set-body" data-section={section}>
        <Breadcrumb items={[{ label: 'Paramètres', to: '/parametres/general' }, { label: current.label }]} />
        <h1 className="v-set-h1">{current.label}</h1>
        <Suspense fallback={<Skeleton />}>
          <SectionBody id={section} />
        </Suspense>
      </div>
    </div>
  );
}

/**
 * Routes de la V2. Chaque écran est chargé à la demande (React.lazy) : le
 * démarrage ne charge que la coquille et le module affiché.
 */
import { lazy, type ComponentType } from 'react';
import { Navigate, useLocation, useParams, useSearchParams, type RouteObject } from 'react-router-dom';
import { ModuleFrame } from './ModuleFrame';
import { legacySettingsSection, legacyTarget } from './modules';
import { Tabs } from '../ds/components';

function lz<M extends Record<string, unknown>>(load: () => Promise<M>, name: keyof M) {
  return lazy(async () => ({ default: (await load())[name] as ComponentType<any> }));
}

const TodayPage = lz(() => import('../pages/Today'), 'TodayPage');
const Dashboard = lz(() => import('../pages/Dashboard'), 'Dashboard');
const ObjectivesPage = lz(() => import('../pages/v2/Objectives'), 'ObjectivesPage');
const AgentPage = lz(() => import('../pages/prospecting/AgentPage'), 'AgentPage');
const CandidateDetailPage = lz(() => import('../pages/prospecting/CandidateDetail'), 'CandidateDetailPage');
const MessagesTab = lz(() => import('../pages/prospecting/AgentTabs'), 'MessagesTab');
const CallsTab = lz(() => import('../pages/prospecting/CallsTab'), 'CallsTab');
const ActivitiesPage = lz(() => import('../pages/Activities'), 'ActivitiesPage');
const PipelinePage = lz(() => import('../pages/Pipeline'), 'PipelinePage');
const CompaniesPage = lz(() => import('../pages/Companies'), 'CompaniesPage');
const CompanyDetail = lz(() => import('../pages/CompanyDetail'), 'CompanyDetail');
const ProjectsPage = lz(() => import('../pages/Projects'), 'ProjectsPage');
const ProjectDetail = lz(() => import('../pages/Projects'), 'ProjectDetail');
const QuotesPage = lz(() => import('../pages/Quotes'), 'QuotesPage');
const QuoteNew = lz(() => import('../pages/Quotes'), 'QuoteNew');
const QuoteDetail = lz(() => import('../pages/Quotes'), 'QuoteDetail');
const InvoicesPage = lz(() => import('../pages/Invoices'), 'InvoicesPage');
const InvoiceNew = lz(() => import('../pages/Invoices'), 'InvoiceNew');
const InvoiceDetail = lz(() => import('../pages/Invoices'), 'InvoiceDetail');
const SignaturesPage = lz(() => import('../pages/Signatures'), 'SignaturesPage');
const ContractBuilderPage = lz(() => import('../pages/ContractBuilder'), 'ContractBuilderPage');
const ContractsPage = lz(() => import('../pages/Contracts'), 'ContractsPage');
const PaymentsPage = lz(() => import('../pages/Payments'), 'PaymentsPage');
const ReportsPage = lz(() => import('../pages/Reports'), 'ReportsPage');
const MicroPage = lz(() => import('../pages/MicroPage'), 'MicroPage');
const QuotesListPage = lz(() => import('../pages/v2/facturation/QuotesList'), 'QuotesListPage');
const QuoteRecordPage = lz(() => import('../pages/v2/facturation/QuoteRecord'), 'QuoteRecordPage');
const InvoicesListPage = lz(() => import('../pages/v2/facturation/InvoicesList'), 'InvoicesListPage');
const InvoiceRecordPage = lz(() => import('../pages/v2/facturation/InvoiceRecord'), 'InvoiceRecordPage');
const FinancesSynthesePage = lz(() => import('../pages/v2/finances/Synthese'), 'FinancesSynthesePage');
const TresoreriePage = lz(() => import('../pages/v2/finances/Tresorerie'), 'TresoreriePage');
const MicroV2Page = lz(() => import('../pages/v2/finances/Micro'), 'MicroV2Page');
const SettingsV2 = lz(() => import('../pages/v2/SettingsV2'), 'SettingsV2');
const TemplateDesigner = lz(() => import('../pages/TemplateDesigner'), 'TemplateDesigner');

const F = (el: JSX.Element, opts: { crumb?: string; legacy?: boolean } = {}) => <ModuleFrame {...opts}>{el}</ModuleFrame>;

/** Ancienne adresse → nouvelle, en conservant identifiants et paramètres. */
export function LegacyRedirect() {
  const { pathname, search } = useLocation();
  return <Navigate to={legacyTarget(pathname, search) ?? '/accueil'} replace />;
}

function SettingsRoute() {
  const { section } = useParams();
  const { search } = useLocation();
  const target = section ? legacySettingsSection(section) : null;
  if (target) return <Navigate to={`/parametres/${target}${search}`} replace />;
  return <SettingsV2 />;
}

function ContractsHub() {
  const [params, setParams] = useSearchParams();
  const vue = params.get('vue') === 'abonnements' ? 'abonnements' : 'signatures';
  return (
    <>
      <div style={{ marginBottom: 16 }}>
        <Tabs label="Contrats" value={vue} onChange={(k) => setParams(k === 'signatures' ? {} : { vue: k }, { replace: true })}
          tabs={[{ key: 'signatures', label: 'Contrats et signatures' }, { key: 'abonnements', label: 'Abonnements récurrents' }]} />
      </div>
      {vue === 'signatures' ? <SignaturesPage /> : <ContractsPage />}
    </>
  );
}

const LEGACY_PATHS = [
  'tableau-de-bord', 'micro-entreprise', 'signatures', 'signatures/nouveau', 'prospects', 'entreprises', 'entreprises/:id', 'contacts',
  'pipeline', 'agent', 'agent/prospects/:id', 'activites', 'devis', 'devis/nouveau', 'devis/:id', 'factures', 'factures/nouvelle', 'factures/:id',
  'paiements', 'catalogue', 'contrats', 'documents', 'modeles', 'modeles/:id', 'rapports',
];

export function moduleRoutes(): RouteObject[] {
  return [
    { index: true, element: <Navigate to="/accueil" replace /> },
    { path: 'accueil', element: F(<TodayPage />) },
    { path: 'accueil/tableau-de-bord', element: F(<Dashboard />) },
    { path: 'objectifs', element: F(<ObjectivesPage />, { legacy: false }) },
    { path: 'prospection', element: F(<AgentPage />) },
    { path: 'prospection/pistes/:id', element: F(<CandidateDetailPage />, { crumb: 'Fiche piste' }) },
    { path: 'messagerie', element: F(<MessagesTab />) },
    { path: 'messagerie/appels', element: F(<CallsTab />) },
    { path: 'messagerie/activites', element: F(<ActivitiesPage />) },
    { path: 'opportunites', element: F(<PipelinePage />) },
    { path: 'clients', element: F(<CompaniesPage />) },
    { path: 'clients/clients', element: F(<CompaniesPage kind="client" />) },
    { path: 'clients/prospects', element: F(<CompaniesPage kind="prospect" />) },
    { path: 'clients/:id', element: F(<CompanyDetail />, { crumb: 'Fiche entreprise' }) },
    { path: 'projets', element: F(<ProjectsPage />) },
    { path: 'projets/:id', element: F(<ProjectDetail />, { crumb: 'Fiche projet' }) },
    { path: 'facturation', element: <Navigate to="/facturation/devis" replace /> },
    { path: 'facturation/devis', element: F(<QuotesListPage />, { legacy: false }) },
    { path: 'facturation/devis/ancienne', element: F(<QuotesPage />, { crumb: 'Ancienne liste des devis' }) },
    { path: 'facturation/devis/nouveau', element: F(<QuoteNew />, { crumb: 'Nouveau devis' }) },
    { path: 'facturation/devis/:id', element: F(<QuoteRecordPage />, { crumb: 'Devis', legacy: false }) },
    { path: 'facturation/devis/:id/modifier', element: F(<QuoteDetail />, { crumb: 'Devis' }) },
    { path: 'facturation/factures', element: F(<InvoicesListPage />, { legacy: false }) },
    { path: 'facturation/factures/ancienne', element: F(<InvoicesPage />, { crumb: 'Ancienne liste des factures' }) },
    { path: 'facturation/factures/nouvelle', element: F(<InvoiceNew />, { crumb: 'Nouvelle facture' }) },
    { path: 'facturation/factures/:id', element: F(<InvoiceRecordPage />, { crumb: 'Facture', legacy: false }) },
    { path: 'facturation/factures/:id/modifier', element: F(<InvoiceDetail />, { crumb: 'Facture' }) },
    { path: 'facturation/contrats', element: F(<ContractsHub />) },
    { path: 'facturation/contrats/nouveau', element: F(<ContractBuilderPage />, { crumb: 'Nouveau contrat' }) },
    { path: 'finances', element: F(<FinancesSynthesePage />, { legacy: false }) },
    { path: 'finances/tresorerie', element: F(<TresoreriePage />, { legacy: false }) },
    { path: 'finances/micro-entreprise', element: F(<MicroV2Page />, { legacy: false }) },
    { path: 'finances/micro-entreprise/ancienne', element: F(<MicroPage />, { crumb: 'Réglages et livre des recettes' }) },
    { path: 'finances/paiements', element: F(<PaymentsPage />, { crumb: 'Encaissements' }) },
    { path: 'finances/rapports', element: F(<ReportsPage />, { crumb: 'Rapports' }) },
    { path: 'parametres', element: <Navigate to="/parametres/general" replace /> },
    { path: 'parametres/modeles/:id', element: F(<TemplateDesigner />, { crumb: 'Modèle' }) },
    { path: 'parametres/:section', element: <SettingsRoute /> },
    ...LEGACY_PATHS.map((path) => ({ path, element: <LegacyRedirect /> })),
    { path: '*', element: <Navigate to="/accueil" replace /> },
  ];
}

/**
 * Routes de la V2. Chaque écran est chargé à la demande (React.lazy) : le
 * démarrage ne charge que la coquille et le module affiché.
 */
import { lazy, type ComponentType, Suspense } from 'react';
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
const CampaignsPage = lz(() => import('../pages/v2/prospection/Campaigns'), 'CampaignsPage');
const CampaignWizardPage = lz(() => import('../pages/v2/prospection/CampaignWizard'), 'CampaignWizardPage');
const CampaignDetailPage = lz(() => import('../pages/v2/prospection/CampaignDetail'), 'CampaignDetailPage');
const PistesPage = lz(() => import('../pages/v2/prospection/Pistes'), 'PistesPage');
const PerformancesPage = lz(() => import('../pages/v2/prospection/Performances'), 'PerformancesPage');
const LinkedInPage = lz(() => import('../pages/v2/prospection/LinkedIn'), 'LinkedInPage');
const MessagesTab = lz(() => import('../pages/prospecting/AgentTabs'), 'MessagesTab');
const CallsTab = lz(() => import('../pages/prospecting/CallsTab'), 'CallsTab');
const ActivitiesPage = lz(() => import('../pages/Activities'), 'ActivitiesPage');
const PipelinePage = lz(() => import('../pages/Pipeline'), 'PipelinePage');
const CompaniesPage = lz(() => import('../pages/Companies'), 'CompaniesPage');
const CompanyDetail = lz(() => import('../pages/CompanyDetail'), 'CompanyDetail');
const OpportunitiesPipeline = lz(() => import('../pages/v2/opportunites/Pipeline'), 'OpportunitiesPipeline');
const OpportunitiesList = lz(() => import('../pages/v2/opportunites/ListAndForecast'), 'OpportunitiesList');
const OpportunitiesForecast = lz(() => import('../pages/v2/opportunites/ListAndForecast'), 'OpportunitiesForecast');
const OpportunityRecord = lz(() => import('../pages/v2/opportunites/OpportunityRecord'), 'OpportunityRecord');
const ClientsPage = lz(() => import('../pages/v2/clients/Clients'), 'ClientsPage');
const ContactsPage = lz(() => import('../pages/v2/clients/Clients'), 'ContactsPage');
const RelationRecord = lz(() => import('../pages/v2/clients/RelationRecord'), 'RelationRecord');
const ProjectsPage = lz(() => import('../pages/Projects'), 'ProjectsPage');
const ProjectDetail = lz(() => import('../pages/Projects'), 'ProjectDetail');
const ProjectsV2 = lz(() => import('../pages/v2/projets/ProjectsPage'), 'ProjectsPage');
const ProjectRecordV2 = lz(() => import('../pages/v2/projets/ProjectRecord'), 'ProjectRecordPage');
const ProjectTemplatesV2 = lz(() => import('../pages/v2/projets/TemplatesPage'), 'ProjectTemplatesPage');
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
const AccueilPage = lz(() => import('../pages/v2/accueil/Accueil'), 'AccueilPage');
const MessageriePage = lz(() => import('../pages/v2/messagerie/Messagerie'), 'MessageriePage');
const LegacyMessagerieHub = lz(() => import('../pages/v2/messagerie/Messagerie'), 'LegacyMessagerieHub');
const StudioPage = lz(() => import('../pages/v2/studio/StudioPage'), 'StudioPage');
const QuotesListPage = lz(() => import('../pages/v2/facturation/QuotesList'), 'QuotesListPage');
const QuoteRecordPage = lz(() => import('../pages/v2/facturation/QuoteRecord'), 'QuoteRecordPage');
const InvoicesListPage = lz(() => import('../pages/v2/facturation/InvoicesList'), 'InvoicesListPage');
const InvoiceRecordPage = lz(() => import('../pages/v2/facturation/InvoiceRecord'), 'InvoiceRecordPage');
const FinancesSynthesePage = lz(() => import('../pages/v2/finances/Synthese'), 'FinancesSynthesePage');
const TresoreriePage = lz(() => import('../pages/v2/finances/Tresorerie'), 'TresoreriePage');
const MicroV2Page = lz(() => import('../pages/v2/finances/Micro'), 'MicroV2Page');
const SettingsV2 = lz(() => import('../pages/v2/SettingsV2'), 'SettingsV2');
const DecksPage = lz(() => import('../pages/v2/present/DecksPage'), 'DecksPage');
const DeckPage = lz(() => import('../pages/v2/present/DecksPage'), 'DeckPage');
const PresenterPage = lz(() => import('../pages/v2/present/Presenter'), 'PresenterPage');
const TemplateDesigner = lz(() => import('../pages/TemplateDesigner'), 'TemplateDesigner');

const F = (el: JSX.Element, opts: { crumb?: string; legacy?: boolean; flush?: boolean } = {}) => <ModuleFrame {...opts}>{el}</ModuleFrame>;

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
    { path: 'accueil', element: F(<AccueilPage />, { legacy: false }) },
    { path: 'accueil/ancienne', element: F(<TodayPage />) },
    { path: 'accueil/tableau-de-bord', element: F(<Dashboard />) },
    { path: 'objectifs', element: F(<ObjectivesPage />, { legacy: false }) },
    { path: 'prospection', element: F(<CampaignsPage />, { legacy: false }) },
    { path: 'prospection/campagnes/nouvelle', element: F(<CampaignWizardPage />, { legacy: false, crumb: 'Nouvelle campagne' }) },
    { path: 'prospection/campagnes/:id', element: F(<CampaignDetailPage />, { legacy: false, crumb: 'Fiche campagne' }) },
    { path: 'prospection/campagnes/:id/modifier', element: F(<CampaignWizardPage />, { legacy: false, crumb: 'Modifier la campagne' }) },
    { path: 'prospection/pistes', element: F(<PistesPage />, { legacy: false }) },
    { path: 'prospection/pistes/:id', element: F(<PistesPage />, { legacy: false }) },
    { path: 'prospection/linkedin', element: F(<LinkedInPage />, { legacy: false }) },
    { path: 'prospection/performances', element: F(<PerformancesPage />, { legacy: false }) },
    // Ancienne interface de l'agent (0.13), conservée pendant la transition.
    { path: 'prospection/ancienne', element: F(<AgentPage />, { crumb: 'Ancienne interface' }) },
    { path: 'prospection/ancienne/pistes/:id', element: F(<CandidateDetailPage />, { crumb: 'Fiche piste (ancienne interface)' }) },
    { path: 'messagerie', element: F(<MessageriePage />, { legacy: false, flush: true }) },
    { path: 'messagerie/appels', element: F(<MessageriePage defaultQueue="appels" />, { legacy: false, flush: true }) },
    { path: 'messagerie/activites', element: F(<MessageriePage defaultQueue="relances" />, { legacy: false, flush: true }) },
    { path: 'messagerie/ancienne', element: F(<LegacyMessagerieHub current="/messagerie/ancienne"><MessagesTab /></LegacyMessagerieHub>) },
    { path: 'messagerie/ancienne/appels', element: F(<LegacyMessagerieHub current="/messagerie/ancienne/appels"><CallsTab /></LegacyMessagerieHub>) },
    { path: 'messagerie/ancienne/activites', element: F(<LegacyMessagerieHub current="/messagerie/ancienne/activites"><ActivitiesPage /></LegacyMessagerieHub>) },
    // Opportunités (V2, lot 3b) ; l'ancien pipeline reste joignable à /opportunites/ancienne.
    { path: 'opportunites', element: F(<OpportunitiesPipeline />, { legacy: false }) },
    { path: 'opportunites/liste', element: F(<OpportunitiesList />, { legacy: false }) },
    { path: 'opportunites/previsions', element: F(<OpportunitiesForecast />, { legacy: false }) },
    { path: 'opportunites/ancienne', element: F(<PipelinePage />, { crumb: 'Ancienne interface' }) },
    { path: 'opportunites/:id', element: F(<OpportunityRecord />, { legacy: false, crumb: 'Fiche opportunité' }) },
    // Clients (V2, lot 3b) ; anciennes listes et fiche à /clients/ancienne et /clients/:id/ancienne.
    { path: 'clients', element: F(<ClientsPage />, { legacy: false }) },
    { path: 'clients/contacts', element: F(<ContactsPage />, { legacy: false }) },
    { path: 'clients/clients', element: <Navigate to="/clients?vue=clients" replace /> },
    { path: 'clients/prospects', element: <Navigate to="/clients?vue=prospects" replace /> },
    { path: 'clients/ancienne', element: F(<CompaniesPage />, { crumb: 'Ancienne interface' }) },
    { path: 'clients/:id', element: F(<RelationRecord />, { legacy: false, crumb: 'Fiche relation' }) },
    { path: 'clients/:id/ancienne', element: F(<CompanyDetail />, { crumb: 'Ancienne fiche entreprise' }) },
    { path: 'opportunites/:id/studio', element: F(<StudioPage />, { legacy: false, crumb: 'Sales Studio' }) },
    { path: 'opportunites/:id/studio/:etape', element: F(<StudioPage />, { legacy: false, crumb: 'Sales Studio' }) },
    { path: 'projets', element: F(<ProjectsV2 view="tableau" />, { legacy: false }) },
    { path: 'projets/liste', element: F(<ProjectsV2 view="liste" />, { legacy: false }) },
    { path: 'projets/modeles', element: F(<ProjectTemplatesV2 />, { legacy: false }) },
    { path: 'projets/ancienne', element: F(<ProjectsPage />, { crumb: 'Ancienne interface' }) },
    { path: 'projets/ancienne/:id', element: F(<ProjectDetail />, { crumb: 'Fiche projet (ancienne interface)' }) },
    { path: 'projets/:id', element: F(<ProjectRecordV2 />, { legacy: false, crumb: 'Fiche projet' }) },
    { path: 'opportunites/presentations', element: F(<DecksPage />, { legacy: false, crumb: 'Supports de présentation' }) },
    { path: 'opportunites/presentations/:id', element: F(<DeckPage />, { legacy: false, crumb: 'Éditeur de support' }) },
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

/** Projection plein écran : hors coquille (aucune navigation ni information interne autour). */
export function bareRoutes(): RouteObject[] {
  return [{ path: '/projeter/:deckId', element: <Suspense fallback={null}><PresenterPage /></Suspense> }];
}

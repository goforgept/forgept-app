import { useState, useEffect } from 'react'
import { Capacitor } from '@capacitor/core'
import { App as CapApp } from '@capacitor/app'
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { supabase } from './supabase'
import { useProfile } from './context/ProfileContext'
import { usePermissions } from './hooks/usePermissions'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import ProposalDetail from './pages/ProposalDetail'
import NewProposal from './pages/NewProposal'
import Leads from './pages/Leads'
import AdminDashboard from './pages/AdminDashboard'
import ManageReps from './pages/ManageReps'
import Proposals from './pages/Proposals'
import Vendors from './pages/Vendors'
import VendorDetail from './pages/VendorDetail'
import Settings from './pages/Settings'
import SquareCallback from './pages/SquareCallback'
import GoogleCallback from './pages/GoogleCallback'
import MicrosoftCallback from './pages/MicrosoftCallback'
import ResetPassword from './pages/ResetPassword'
import Clients from './pages/Clients'
import SuperAdmin from './pages/SuperAdmin'
import ClientDetail from './pages/ClientDetail'
import PurchaseOrders from './pages/PurchaseOrders'
import FAQ from './pages/FAQ'
import Tasks from './pages/Tasks'
import Pipeline from './pages/Pipeline'
import Forecast from './pages/Forecast'
import SalesKPI from './pages/SalesKPI'
import Catalog from './pages/Catalog'
import Templates from './pages/Templates'
import Invoices from './pages/Invoices'
import ManufacturerOrders from './pages/ManufacturerOrders'
import InvoiceDetail from './pages/InvoiceDetail'
import NewInvoice from './pages/NewInvoice'
import Jobs from './pages/Jobs'
import TechLog from './pages/TechLog'
import TechJobView from './pages/TechJobView'
import SignProposal from './pages/SignProposal'
import FollowupReview from './pages/FollowupReview'
import RFQResponse from './pages/RFQResponse'
import JobDetail from './pages/JobDetail'
import ServiceTickets from './pages/ServiceTickets'
import ServiceTicketDetail from './pages/ServiceTicketDetail'
import Dispatch from './pages/Dispatch'
import Contracts from './pages/Contracts'
import ProductLibrary from './pages/ProductLibrary'
import Reports from './pages/Reports'
import Designer from './pages/Designer'
import DesignerProjects from './pages/DesignerProjects'
import SLDProjects from './pages/SLDProjects'
import SLD from './pages/SLD'
import DrawingReview from './pages/DrawingReview'
import EmbedDesigner from './pages/EmbedDesigner'
import OAuthAuthorize from './pages/OAuthAuthorize'
import Roadmap from './pages/Roadmap'
import Inventory from './pages/Inventory'
import AIAgent from './components/AIAgent'

// Redirects to / if the user's permissions don't allow this area
function PermRoute({ area, children }) {
  const { can } = usePermissions()
  return can(area) ? children : <Navigate to="/" replace />
}

function App() {
  const { session, profile, features, loading } = useProfile()
  const location = useLocation()
  const navigate  = useNavigate()
  const [isOnline, setIsOnline] = useState(navigator.onLine)
  const isSuperAdmin = profile?.is_superadmin === true

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    const cleanup = CapApp.addListener('backButton', ({ canGoBack }) => {
      if (canGoBack) window.history.back()
      else CapApp.exitApp()
    })
    return () => { cleanup.then(l => l.remove()) }
  }, [])

  useEffect(() => {
    const goOffline = () => { setIsOnline(false); navigate('/designer') }
    const goOnline  = () => setIsOnline(true)
    window.addEventListener('offline', goOffline)
    window.addEventListener('online',  goOnline)
    return () => {
      window.removeEventListener('offline', goOffline)
      window.removeEventListener('online',  goOnline)
    }
  }, [navigate])

  // Superadmin accounts have no org context — redirect them to /superadmin
  // from anywhere so they never land on a broken page.
  useEffect(() => {
    if (isSuperAdmin && location.pathname !== '/superadmin') {
      navigate('/superadmin', { replace: true })
    }
  }, [isSuperAdmin, location.pathname, navigate])

  if (loading) return (
    <div className="min-h-screen bg-fp-inset flex items-center justify-center">
      <div className="text-center">
        <h1 className="text-fp-text text-2xl font-bold mb-2">ForgePt<span className="text-[#C8622A]">.</span></h1>
        <p className="text-fp-muted text-sm">Loading...</p>
      </div>
    </div>
  )

  const isAdmin      = profile?.org_role === 'admin' || profile?.role === 'admin'
  const isPending    = profile?.organizations?.status === 'pending'
  // If the user has a custom role with a specific nav template, use it
  const customBaseRole = profile?.org_roles?.base_role

  sessionStorage.setItem('featureDesignerOnly', features.designerOnly)
  sessionStorage.setItem('featureSla', features.sla)
  sessionStorage.setItem('featureMonitoring', features.monitoring)
  sessionStorage.setItem('featureDrawingTool', features.drawingTool)
  sessionStorage.setItem('featureInventory', features.inventory)
  sessionStorage.setItem('featureAiAgent', features.aiAgent)

  if (session && isPending) return (
    <div className="min-h-screen bg-fp-inset flex items-center justify-center px-4">
      <div className="text-center max-w-md">
        <h1 className="text-fp-text text-4xl font-bold mb-2">
          ForgePt<span className="text-[#C8622A]">.</span>
        </h1>
        <div className="bg-fp-card rounded-2xl p-8 mt-6">
          <p className="text-yellow-400 text-lg font-semibold mb-3">⏳ Account Pending Approval</p>
          <p className="text-fp-muted text-sm">Your account is being reviewed. You will receive an email once approved.</p>
          <button
            onClick={() => supabase.auth.signOut()}
            className="mt-6 text-fp-muted hover:text-fp-text text-sm transition-colors"
          >
            Sign Out
          </button>
        </div>
      </div>
    </div>
  )

  const role              = profile?.org_role || profile?.role || 'rep'
  // Custom role's base_role overrides the system role for nav template selection
  const effectiveRole     = customBaseRole || role
  const isSalesManager    = effectiveRole === 'sales_manager'
  const isPM              = effectiveRole === 'project_manager'
  const isProductManager  = effectiveRole === 'product_manager'
  const isTechnician      = effectiveRole === 'technician'
  const isDevTeam         = effectiveRole === 'dev'


  const sharedProps = {
    isAdmin, role, isSalesManager, isPM, isProductManager, isTechnician, isDevTeam,
    featureProposals:      features.proposals,
    featureCRM:            features.crm,
    featureSendProposal:   features.sendProposal,
    featureAiEmail:        features.aiEmail,
    featurePurchaseOrders: features.purchaseOrders,
    featureInvoices:       features.invoices,
    featureAiBom:          features.aiBom,
    featureSitePhotos:     features.sitePhotos,
    featureSla:            features.sla,
    featureMonitoring:     features.monitoring,
    featureDrawingTool:    features.drawingTool,
    featureDesignerOnly:   features.designerOnly,
    featureApi:            features.api,
    featureRegions:        features.regions,
    featureInventory:      features.inventory,
    featureAiAgent:        features.aiAgent,
  }

  return (
    <>
      {!isOnline && (
        <div className="fixed top-0 left-0 right-0 z-[10000] bg-amber-600 text-white text-xs flex items-center justify-center gap-2 px-4 py-2">
          <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18.364 5.636a9 9 0 010 12.728M15.536 8.464a5 5 0 010 7.072M6.343 6.343a9 9 0 000 12.728m2.829-2.829a5 5 0 000-7.072M12 12h.01"/></svg>
          <span>You're offline — uploads and saves are unavailable until you reconnect.</span>
        </div>
      )}
      {session?.user?.app_metadata?.must_change_password && (
        <TempPasswordBanner />
      )}
      {(() => {
        const org = profile?.organizations
        const isTrialExpired = org?.billing_status === 'trial' && org?.trial_ends_at && new Date(org.trial_ends_at) < new Date()
        const isPastDue = org?.billing_status === 'past_due'
        const isPendingPayment = org?.billing_status === 'pending'
        if (isPastDue) return (
          <div className="fixed top-0 left-0 right-0 z-[9998] bg-red-600 text-white text-xs flex items-center justify-center gap-3 px-4 py-2">
            <span>⚠ Your account has an outstanding invoice. Please pay to avoid service interruption.</span>
            <a href="mailto:hello@goforgept.com" className="underline font-semibold hover:no-underline whitespace-nowrap">Contact us →</a>
          </div>
        )
        if (isPendingPayment) return (
          <div className="fixed top-0 left-0 right-0 z-[9998] bg-blue-600 text-white text-xs flex items-center justify-center gap-3 px-4 py-2">
            <span>Your ForgePt invoice has been sent — pay to activate your subscription.</span>
            <a href="mailto:hello@goforgept.com" className="underline font-semibold hover:no-underline whitespace-nowrap">Questions? Contact us →</a>
          </div>
        )
        if (!isTrialExpired) return null
        return (
          <div className="fixed top-0 left-0 right-0 z-[9998] bg-amber-600 text-white text-xs flex items-center justify-center gap-3 px-4 py-2">
            <span>⚠ Your free trial has ended. Contact us to continue using ForgePt.</span>
            <a href="mailto:support@goforgept.com" className="underline font-semibold hover:no-underline whitespace-nowrap">Get in touch →</a>
          </div>
        )
      })()}
      <Routes location={location} key={location.key}>
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/sign/:token" element={<SignProposal />} />
        <Route path="/followup/:token" element={<FollowupReview />} />
        <Route path="/rfq-response/:token" element={<RFQResponse />} />
        <Route path="/embed" element={<EmbedDesigner />} />
        <Route path="/designer/review/:token" element={<DrawingReview />} />
        <Route path="/oauth/authorize" element={<OAuthAuthorize />} />
        {!session ? (
          <Route path="*" element={<Login />} />
        ) : features.designerOnly && !isSuperAdmin ? (
          // Designer-only companies: only these pages exist. Everything else (proposals, quoting, pipeline,
          // invoices…) redirects to the Designer, so typing a URL can't reach a full-suite page.
          <>
            <Route path="/designer" element={<DesignerProjects {...sharedProps} />} />
            <Route path="/designer/:proposalId" element={<Designer {...sharedProps} />} />
            {features.drawingTool && <Route path="/sld" element={<SLDProjects {...sharedProps} />} />}
            {features.drawingTool && <Route path="/sld/:id" element={<SLD {...sharedProps} />} />}
            <Route path="/clients" element={<PermRoute area="clients"><Clients {...sharedProps} /></PermRoute>} />
            <Route path="/client/:id" element={<PermRoute area="clients"><ClientDetail {...sharedProps} /></PermRoute>} />
            <Route path="/settings" element={<Settings {...sharedProps} />} />
            <Route path="/faq" element={<FAQ {...sharedProps} />} />
            <Route path="/integrations/google/callback" element={<GoogleCallback />} />
            <Route path="/integrations/microsoft/callback" element={<MicrosoftCallback />} />
            <Route path="*" element={<Navigate to="/designer" replace />} />
          </>
        ) : (
          <>
            <Route path="/" element={
              isSuperAdmin
                ? <Navigate to="/superadmin" replace />
                : features.designerOnly
                ? <Navigate to="/designer" replace />
                : isDevTeam || isProductManager
                ? <Navigate to="/roadmap" replace />
                : isAdmin || isSalesManager
                ? <AdminDashboard {...sharedProps} />
                : isPM
                ? <AdminDashboard {...sharedProps} defaultMode="pm" />
                : isTechnician
                ? <TechLog {...sharedProps} />
                : <Dashboard {...sharedProps} />
            } />
            <Route path="/admin" element={isTechnician ? <Navigate to="/tech-log" replace /> : <AdminDashboard {...sharedProps} />} />
            <Route path="/rep" element={isTechnician ? <Navigate to="/tech-log" replace /> : <Dashboard {...sharedProps} />} />
            <Route path="/new" element={<PermRoute area="proposals"><NewProposal /></PermRoute>} />
            <Route path="/proposal/:id" element={<PermRoute area="proposals"><ProposalDetail {...sharedProps} /></PermRoute>} />
            <Route path="/reps" element={<Navigate to="/settings" replace />} />
            <Route path="/proposals" element={<PermRoute area="proposals"><Proposals {...sharedProps} /></PermRoute>} />
            <Route path="/vendors" element={<PermRoute area="vendors"><Vendors {...sharedProps} /></PermRoute>} />
            <Route path="/vendor" element={<PermRoute area="vendors"><VendorDetail {...sharedProps} /></PermRoute>} />
            <Route path="/settings" element={<Settings {...sharedProps} />} />
            <Route path="/clients" element={<PermRoute area="clients"><Clients {...sharedProps} /></PermRoute>} />
            {profile?.is_superadmin && <Route path="/superadmin" element={<SuperAdmin />} />}
            <Route path="/client/:id" element={<PermRoute area="clients"><ClientDetail {...sharedProps} /></PermRoute>} />
            <Route path="/purchase-orders" element={<PermRoute area="purchaseOrders"><PurchaseOrders {...sharedProps} /></PermRoute>} />
            <Route path="/faq" element={<FAQ {...sharedProps} />} />
            <Route path="/tasks" element={<Tasks {...sharedProps} />} />
            {features.crm && <Route path="/leads" element={<PermRoute area="clients"><Leads {...sharedProps} /></PermRoute>} />}
            <Route path="/pipeline" element={<PermRoute area="pipeline"><Pipeline {...sharedProps} /></PermRoute>} />
            <Route path="/forecast" element={<PermRoute area="pipeline"><Forecast {...sharedProps} /></PermRoute>} />
            <Route path="/sales-kpi" element={<PermRoute area="pipeline"><SalesKPI {...sharedProps} /></PermRoute>} />
            <Route path="/catalog" element={<Catalog {...sharedProps} />} />
            <Route path="/templates" element={<PermRoute area="proposals"><Templates isAdmin={isAdmin} /></PermRoute>} />
            <Route path="/invoices" element={<PermRoute area="invoices"><Invoices {...sharedProps} /></PermRoute>} />
            <Route path="/invoices/new" element={<PermRoute area="invoices"><NewInvoice {...sharedProps} /></PermRoute>} />
            <Route path="/invoices/:id" element={<PermRoute area="invoices"><InvoiceDetail {...sharedProps} /></PermRoute>} />
            <Route path="/orders" element={<ManufacturerOrders {...sharedProps} />} />
            <Route path="/jobs" element={<Jobs {...sharedProps} />} />
            <Route path="/jobs/:id" element={<JobDetail {...sharedProps} />} />
            <Route path="/tech/job/:id" element={<TechJobView {...sharedProps} />} />
            <Route path="/tech-log" element={<TechLog {...sharedProps} />} />
            <Route path="/service-tickets" element={<ServiceTickets {...sharedProps} />} />
            <Route path="/service-tickets/:id" element={<ServiceTicketDetail {...sharedProps} />} />
            <Route path="/dispatch" element={<Dispatch {...sharedProps} />} />
            <Route path="/integrations/square/callback" element={<SquareCallback />} />
            <Route path="/integrations/google/callback" element={<GoogleCallback />} />
            <Route path="/integrations/microsoft/callback" element={<MicrosoftCallback />} />
            <Route path="/reports" element={<PermRoute area="reports"><Reports {...sharedProps} /></PermRoute>} />
            <Route path="/product-library" element={<PermRoute area="productLibrary"><ProductLibrary {...sharedProps} /></PermRoute>} />
            {(features.sla || features.monitoring || profile?.organizations?.org_type === 'manufacturer') && <Route path="/contracts" element={<Contracts {...sharedProps} />} />}
            <Route path="/designer" element={<DesignerProjects {...sharedProps} />} />
            <Route path="/designer/:proposalId" element={<Designer {...sharedProps} />} />
            {features.drawingTool && <Route path="/sld" element={<SLDProjects {...sharedProps} />} />}
            {features.drawingTool && <Route path="/sld/:id" element={<SLD {...sharedProps} />} />}
            {features.inventory && <Route path="/inventory" element={<PermRoute area="inventory"><Inventory {...sharedProps} /></PermRoute>} />}
            {features.designerOnly && <Route path="*" element={<Navigate to="/designer" replace />} />}
            <Route path="/roadmap" element={<Roadmap {...sharedProps} />} />
          </>
        )}
      </Routes>
      {session && features.aiAgent && !isTechnician && !features.designerOnly && <AIAgent />}
    </>
  )
}

function TempPasswordBanner() {
  const navigate  = useNavigate()
  const [hidden, setHidden] = useState(false)
  if (hidden) return null
  return (
    <div className="fixed top-0 left-0 right-0 z-[9998] bg-fp-brand text-white text-xs flex items-center justify-between px-4 py-2 shadow-lg">
      <span className="font-medium">
        You're using a temporary password — please change it to secure your account.
      </span>
      <div className="flex items-center gap-3 ml-4 flex-shrink-0">
        <button
          onClick={() => { navigate('/settings'); setHidden(true) }}
          className="bg-white text-[#C8622A] font-semibold px-3 py-1 rounded text-xs hover:bg-orange-50 transition-colors">
          Change Password
        </button>
        <button onClick={() => setHidden(true)} className="text-fp-text/70 hover:text-fp-text transition-colors text-sm leading-none">✕</button>
      </div>
    </div>
  )
}

export default App

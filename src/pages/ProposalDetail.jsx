import { useEffect, useRef, useState } from 'react'
import { DEFAULT_MFR_SOW } from '../lib/defaultSow'
import { fetchSpecSheetMap, specUrlFor, pdfPartCell, pdfLinkHook, PDF_LINK_RGB, fetchDescriptionMap, descriptionFor } from '../lib/specSheet'
import { ensureOrderForWon } from '../lib/wonOrder'
import { savePdf, nativeDownload } from '../nativeDownload'
import { useParams, useNavigate } from 'react-router-dom'
import { supabase } from '../supabase'
import { useProfile } from '../context/ProfileContext'
import { usePermissions } from '../hooks/usePermissions'
import Sidebar from '../components/Sidebar'
import POList from '../components/POList'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import * as XLSX from 'xlsx'
import { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, BorderStyle, ShadingType, AlignmentType } from 'docx'
import DrawingToolSummary from '../components/drawing/DrawingToolSummary'
import ActivityTimeline from '../components/ActivityTimeline'
import SiteNotes from '../components/SiteNotes'
import DeleteProposalModal from '../components/proposal/DeleteProposalModal'
import DuplicateProposalModal from '../components/proposal/DuplicateProposalModal'
import DealTeamModal from '../components/proposal/DealTeamModal'
import { loadDealRoles, teamOf } from '../lib/dealTeam'
import SaveTemplateModal from '../components/proposal/SaveTemplateModal'
import SendProposalModal from '../components/proposal/SendProposalModal'
import PricingOptionsModal from '../components/proposal/PricingOptionsModal'
import SentPromptModal from '../components/proposal/SentPromptModal'
import EditClientModal from '../components/proposal/EditClientModal'
import ContractStartDateModal from '../components/proposal/ContractStartDateModal'
import RenewalDateModal from '../components/proposal/RenewalDateModal'
import MoveLineModal from '../components/proposal/MoveLineModal'
import AIBOMModal from '../components/proposal/AIBOMModal'
import ProductWizardModal from '../components/proposal/ProductWizardModal'
import DealSummaryModal from '../components/proposal/DealSummaryModal'
import PhotosModal from '../components/proposal/PhotosModal'
import ConvertToOrderModal from '../components/proposal/ConvertToOrderModal'
import RFQModal from '../components/proposal/RFQModal'
import POModal from '../components/proposal/POModal'
import SpecReaderModal from '../components/proposal/SpecReaderModal'
import DrawingReaderModal from '../components/proposal/DrawingReaderModal'
import SLAModal from '../components/proposal/SLAModal'
import MonitoringModal from '../components/proposal/MonitoringModal'
import ProposalHeader from '../components/proposal/ProposalHeader'
import ScopeSection from '../components/proposal/ScopeSection'
import RecurringSection from '../components/proposal/RecurringSection'
import ServiceAgreementSection from '../components/proposal/ServiceAgreementSection'
import MonitoringSection from '../components/proposal/MonitoringSection'
import BomSection from '../components/proposal/BomSection'
import WarrantySection from '../components/proposal/WarrantySection'
import TermsSection from '../components/proposal/TermsSection'
import { htmlToPlain, renderHtmlToPdf } from '../components/proposal/RichTextEditor'
import CatalogSearch from '../components/CatalogSearch'
import PartnerPricingBar from '../components/proposal/PartnerPricingBar'
import { fetchTiers, priceCatalogProduct, lineDiscount, discountFor, subscriptionLineFields, subscriptionTerm, termLabel, addMonths } from '../lib/pricingTiers'
import { APP_BASE_URL } from '../config'
import { copyTags } from '../components/tags/tags'
import FollowupsPanel from '../components/proposal/FollowupsPanel'
import { statusForStage } from '../lib/pipeline'

export default function ProposalDetail({ isAdmin }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const { profile, features } = useProfile()
  const { canWrite: canWritePermission } = usePermissions()
  const pdfFont = profile?.organizations?.doc_font || 'helvetica'
  const pdfStriped = (profile?.organizations?.pdf_table_style || 'striped') === 'striped'
  const [proposal, setProposal] = useState(null)
  const [drawingSheets, setDrawingSheets] = useState([])
  const [lineItems, setLineItems] = useState([])
  const [laborItems, setLaborItems] = useState([
    { role: '', quantity: '', unit: 'hr', your_cost: '', markup: 35, customer_price: 0 }
  ])
  const [orgLaborRates, setOrgLaborRates] = useState([])
  const [resolvedLogoUrl, setResolvedLogoUrl] = useState(null)
  const [linkedOrder, setLinkedOrder] = useState(null)
  // Manufacturers: the fulfillment order made from this deal (shown at the top once Won)
  useEffect(() => {
    if (profile?.organizations?.org_type !== 'manufacturer' || proposal?.status !== 'Won' || !id) return
    let alive = true
    supabase.from('manufacturer_orders').select('id, order_number').eq('proposal_id', id)
      .order('created_at', { ascending: true }).limit(1)
      .then(({ data }) => { if (alive && data?.[0]) setLinkedOrder(data[0]) })
    return () => { alive = false }
  }, [profile?.organizations?.org_type, proposal?.status, id])
  const [loading, setLoading] = useState(true)
  const [editingBOM, setEditingBOM] = useState(false)
  const [editLines, setEditLines] = useState([])
  const [saving, setSaving] = useState(false)
  const [generatingSOW, setGeneratingSOW] = useState(false)
  const [showPOModal, setShowPOModal] = useState(false)
  const [selectedForPO, setSelectedForPO] = useState(new Set())
  const [poVendor, setPOVendor] = useState(null)
  const [poNumber, setPONumber] = useState('')
  const [poAutoNumber, setPOAutoNumber] = useState(true)
  const [generatingPO, setGeneratingPO] = useState(false)
  const [aiNotes, setAiNotes] = useState('')
  const [showSentPrompt, setShowSentPrompt] = useState(false)
  const [showSaveTemplateModal, setShowSaveTemplateModal] = useState(false)
  const [templateName, setTemplateName] = useState('')
  const [savingTemplate, setSavingTemplate] = useState(false)
  const orgType = profile?.organizations?.org_type || 'integrator'
  // Manufacturers: list value of the quote (MSRP × qty; lines without an MSRP count at their price)
  const msrpTotalOf = (lines) => Math.round(lines.reduce((sum, l) => {
    const qty = parseFloat(l.quantity) || 0
    const msrp = parseFloat(l.msrp_unit)
    return sum + (msrp > 0 ? msrp * qty : (parseFloat(l.customer_price_unit) || 0) * qty)
  }, 0) * 100) / 100
  const [canEdit, setCanEdit] = useState(true) // computed after proposal loads
  const [showSendModal, setShowSendModal] = useState(false)
  const [sendingProposal, setSendingProposal] = useState(false)
  const [sendForm, setSendForm] = useState({ subject: '', message: '' })
  const [collaborators, setCollaborators] = useState([])
  const [showShareModal, setShowShareModal] = useState(false)
  const [orgProfiles, setOrgProfiles] = useState([])
  const [dealRoles, setDealRoles] = useState([])
  const [clientAddress, setClientAddress] = useState('')
  const [locationName, setLocationName] = useState('')
  const [showOrderModal, setShowOrderModal] = useState(false)
  const [orderVendor, setOrderVendor] = useState('')
  const [orderAutoNumber, setOrderAutoNumber] = useState(true)
  const [orderNumber, setOrderNumber] = useState('')
  const [orderExpectedShip, setOrderExpectedShip] = useState('')
  const [creatingOrder, setCreatingOrder] = useState(false)
  const [renewalDates, setRenewalDates] = useState({})
  const renewalSaves = useRef({})                 // newest date typed per item
  const renewalChain = useRef(Promise.resolve())  // renewal date saves run in order
  // Manufacturer partner pricing: the org's tiers, this proposal's tier + registered deal, and the client's current tier
  const [tiers, setTiers] = useState([])
  const [partnerPricing, setPartnerPricing] = useState({ pricing_tier_id: null, deal_reg_number: '', deal_reg_points: '' })
  const [requestedShipping, setRequestedShipping] = useState(null)
  const [clientTierId, setClientTierId] = useState(null)
  // Manufacturers can switch labor off in Settings: labor is then hidden and never added
  const [offersLabor, setOffersLabor] = useState(true)
  const [savingRenewal, setSavingRenewal] = useState(false)
  const [showRenewalModal, setShowRenewalModal] = useState(false)
  const [pendingRenewalItems, setPendingRenewalItems] = useState([])
  const [pendingRenewalDates, setPendingRenewalDates] = useState({})
  const [showRFQModal, setShowRFQModal] = useState(false)
  const [showCatalogSearch, setShowCatalogSearch] = useState(false)
  const [showLibrarySearch, setShowLibrarySearch] = useState(false)
  const [librarySearch, setLibrarySearch] = useState('')
  const [libraryResults, setLibraryResults] = useState([])
  const [libraryLoading, setLibraryLoading] = useState(false)
  const [librarySelectedVendor, setLibrarySelectedVendor] = useState({})
  const [librarySelectedItems, setLibrarySelectedItems] = useState(new Set())
  const [enabledCatalogSlugs, setEnabledCatalogSlugs] = useState([])
  const [rfqVendorData, setRfqVendorData] = useState({})
  const [rfqItems, setRfqItems] = useState([])
  const [sendingRFQs, setSendingRFQs] = useState(false)
  const [showAIBOMModal, setShowAIBOMModal] = useState(false)
  const [showProductWizard, setShowProductWizard] = useState(false)
  const [aiBOMPrompt, setAIBOMPrompt] = useState('')
  const [generatingBOM, setGeneratingBOM] = useState(false)
  const [aiBOMPreview, setAIBOMPreview] = useState([])
  const [showDrawingModal, setShowDrawingModal] = useState(false)
  const [drawingFile, setDrawingFile] = useState(null)
  const [drawingInstructions, setDrawingInstructions] = useState('')
  const [drawingPreview, setDrawingPreview] = useState([])
  const [analyzingDrawing, setAnalyzingDrawing] = useState(false)
  const [showSpecModal, setShowSpecModal] = useState(false)
  const [specFile, setSpecFile] = useState(null)
  const [specPageFrom, setSpecPageFrom] = useState('')
  const [specPageTo, setSpecPageTo] = useState('')
  const [analyzingSpec, setAnalyzingSpec] = useState(false)
  const [specSummary, setSpecSummary] = useState(null)
  const [showDealSummaryModal, setShowDealSummaryModal] = useState(false)
  const [dealSummary, setDealSummary] = useState(null)
  const [generatingDealSummary, setGeneratingDealSummary] = useState(false)
  const [photos, setPhotos] = useState([])
  const [uploadingPhoto, setUploadingPhoto] = useState(false)
  const [showPhotosModal, setShowPhotosModal] = useState(false)
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [showDuplicateModal, setShowDuplicateModal] = useState(false)
  const [duplicating, setDuplicating] = useState(false)
  const [revisions, setRevisions] = useState([])
  const [showEditClientModal, setShowEditClientModal] = useState(false)
  const [editClientForm, setEditClientForm] = useState({ client_name: '', company: '', client_email: '' })
  const [savingClient, setSavingClient] = useState(false)
  const [allClients, setAllClients] = useState([])
  const [deleteConfirmText, setDeleteConfirmText] = useState('')
  const [deletingProposal, setDeletingProposal] = useState(false)
  const [showTemplatePicker, setShowTemplatePicker] = useState(false)
  const [templatePickerSearch, setTemplatePickerSearch] = useState('')
  const [templatePickerList, setTemplatePickerList] = useState([])
  const [templatePickerLoading, setTemplatePickerLoading] = useState(false)
  const [templatePickerSelected, setTemplatePickerSelected] = useState(null)
  const [qboConnected, setQboConnected] = useState(false)
  const [sendingToQBO, setSendingToQBO] = useState(false)
  const [qboInvoiceId, setQboInvoiceId] = useState(null)
  const [vendors, setVendors] = useState([])
  const [poVendorEmail, setPOVendorEmail] = useState('')
  const [bulkField, setBulkField] = useState('')
  const [bulkValue, setBulkValue] = useState('')
  const [bulkSelectedLines, setBulkSelectedLines] = useState(new Set())
  const [rfqRequests, setRfqRequests] = useState([])
  // E-signing
  const [requestingSignature, setRequestingSignature] = useState(false)
  const [editingProposalName, setEditingProposalName] = useState(false)
  const [proposalNameDraft, setProposalNameDraft] = useState('')
  const [editingQuoteNumber, setEditingQuoteNumber] = useState(false)
  const [quoteNumberDraft, setQuoteNumberDraft] = useState('')
  const [quoteNumberError, setQuoteNumberError] = useState('')
  const [editingContractNumber, setEditingContractNumber] = useState(false)
  const [contractNumberDraft, setContractNumberDraft] = useState('')
  const [editingSOW, setEditingSOW] = useState(false)
  const [sowDraft, setSowDraft] = useState('')
  const [uploadingSignedPDF, setUploadingSignedPDF] = useState(false)
  const [sections, setSections] = useState([])
  const [showPricingModal, setShowPricingModal] = useState(false)
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState(null)
  const [pdfPreviewGenerating, setPdfPreviewGenerating] = useState(false)
  const [editSections, setEditSections] = useState([])
  const [proposalLocations, setProposalLocations] = useState([])
  const [showMoveModal, setShowMoveModal] = useState(false)
  const [moveLineIndex, setMoveLineIndex] = useState(null)
  const [moveType, setMoveType] = useState('move') // 'move' or 'copy'
  const [slaContracts, setSlaContracts] = useState([])
  const [monitoringContracts, setMonitoringContracts] = useState([])
  const [orgSLASettings, setOrgSLASettings] = useState(null)
  const [contractNotification, setContractNotification] = useState(null)
  const [showSLAModal, setShowSLAModal] = useState(false)
  const [showMonitoringModal, setShowMonitoringModal] = useState(false)
  const [editSLAForm, setEditSLAForm] = useState({})
  const [editMonitoringForm, setEditMonitoringForm] = useState({})
  const [editingAgreementIdx, setEditingAgreementIdx] = useState(null)
  const [savingContract, setSavingContract] = useState(false)
  const [showContractStartModal, setShowContractStartModal] = useState(false)
  const [pendingContractItems, setPendingContractItems] = useState([])
  const [pendingContractDates, setPendingContractDates] = useState({})
  const [savingContractDates, setSavingContractDates] = useState(false)
  const [activityRefreshKey, setActivityRefreshKey] = useState(0)
  const [pipelineStages, setPipelineStages] = useState([])
  const [linkedJob, setLinkedJob] = useState(null)
  const [emailOpenData, setEmailOpenData] = useState(null)
  const [proposalContacts, setProposalContacts] = useState([])

  useEffect(() => {
    if (!id) return
    supabase.from('client_emails')
      .select('opened_at, open_count, sent_at')
      .eq('proposal_id', id)
      .not('postmark_message_id', 'is', null)
      .order('sent_at', { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => setEmailOpenData(data))
  }, [id])

  useEffect(() => {
    if (!proposal?.client_id) return
    supabase.from('client_contacts')
      .select('id, full_name, title, email')
      .eq('client_id', proposal.client_id)
      .order('full_name')
      .then(({ data }) => setProposalContacts(data || []))
  }, [proposal?.client_id])

  useEffect(() => {
    fetchProposal()
    fetchLineItems()
    fetchSections()
    fetchProposalLocations()
    fetchDrawingSheets()
    fetchRFQRequests()
    fetchPhotos()
    fetchVendors()
  }, [id])

  // Partner tiers (manufacturers only). Separate tolerant queries: these columns only exist once the tiers SQL has run.
  useEffect(() => {
    if (orgType !== 'manufacturer' || !profile?.org_id || !id) return
    fetchTiers(profile.org_id).then(setTiers)
    supabase.from('organizations').select('offers_labor').eq('id', profile.org_id).maybeSingle()
      .then(({ data, error }) => { if (!error && data) setOffersLabor(data.offers_labor !== false) })
    supabase.from('proposals').select('pricing_tier_id, deal_reg_number, deal_reg_points').eq('id', id).maybeSingle()
      .then(({ data, error }) => { if (!error && data) setPartnerPricing({ pricing_tier_id: data.pricing_tier_id, deal_reg_number: data.deal_reg_number || '', deal_reg_points: data.deal_reg_points ?? '' }) })
    // Requested shipping (null until the column exists → field stays hidden)
    supabase.from('proposals').select('shipping_method').eq('id', id).maybeSingle()
      .then(({ data, error }) => { if (!error && data) setRequestedShipping(data.shipping_method || '') })
  }, [orgType, profile?.org_id, id])
  const updateRequestedShipping = async (value) => {
    const { error } = await supabase.from('proposals').update({ shipping_method: value || null }).eq('id', id)
    if (error) { alert('Could not save requested shipping: ' + error.message); return }
    setRequestedShipping(value || '')
    logActivity(value ? `Requested shipping set to ${value}` : 'Requested shipping cleared')
  }
  useEffect(() => {
    if (orgType !== 'manufacturer' || !proposal?.client_id) { setClientTierId(null); return }
    supabase.from('clients').select('pricing_tier_id').eq('id', proposal.client_id).maybeSingle()
      .then(({ data, error }) => { if (!error) setClientTierId(data?.pricing_tier_id || null) })
  }, [orgType, proposal?.client_id])
  // The proposal's own tier wins; a proposal that has never been tier-priced follows the client's tier
  const activeTier = tiers.length ? tiers.find(t => t.id === (partnerPricing.pricing_tier_id || clientTierId)) || null : null
  const dealRegPoints = parseFloat(partnerPricing.deal_reg_points) || 0

  useEffect(() => {
    if (!profile?.org_id) return
    supabase.from('organizations').select('qbo_connected').eq('id', profile.org_id).single()
      .then(({ data }) => setQboConnected(data?.qbo_connected || false))
    supabase.from('profiles').select('id, full_name, email, deactivated_at').eq('org_id', profile.org_id)
      .then(({ data }) => setOrgProfiles(data || []))
    loadDealRoles(profile.org_id).then(setDealRoles)
    supabase.from('pipeline_stages').select('id, name, color, position, probability').eq('org_id', profile.org_id).order('position')
      .then(({ data }) => setPipelineStages(data || []))
  }, [profile?.org_id])

  useEffect(() => {
    if (!profile?.logo_url) return
    if (profile.logo_url.startsWith('http')) { setResolvedLogoUrl(profile.logo_url); return }
    import('../r2').then(({ getR2Url, BUCKETS }) =>
      getR2Url(profile.logo_url, 60 * 60 * 24, BUCKETS.ASSETS).then(setResolvedLogoUrl)
    )
  }, [profile?.logo_url])

  const fetchProposal = async () => {
    const { data } = await supabase
      .from('proposals')
      .select('id,proposal_name,company,client_name,client_email,client_id,contact_id,rep_name,rep_email,rep_phone,rep_title,industry,status,pipeline_stage_id,close_date,proposal_value,subtotal_value,total_customer_value,total_your_cost,total_gross_margin_dollars,total_gross_margin_percent,labor_items,created_at,sent_at,org_id,user_id,collaborator_ids,team_roles,has_recurring,scope_of_work,job_description,submission_type,quote_number,contract_number,lump_sum_pricing,hide_material_prices,hide_labor_breakdown,lump_sum_labor,show_msrp,show_compliance,show_warranty,warranty_text,warranty_template_id,show_terms,terms_text,tc_font_size,tax_rate,tax_exempt,qbo_invoice_id,location_id,signing_token,signature_name,signature_at,signed_pdf_url,sla_contracts,monitoring_contracts,sla_contract,monitoring_contract,revision_number,original_proposal_id,is_current_revision,archived_at,show_cover_page,disable_auto_updates,disable_followup_emails,quote_expires_at,shipping_fee,shipping_your_cost,shipping_description,msrp_total')
      .eq('id', id)
      .single()

    setProposal(data)
    if (!data) return

    // Load linked job (if any) so the header can show View/Create Job
    if (data.status === 'Won') {
      const { data: jobRow } = await supabase
        .from('jobs').select('id, job_number, status').eq('proposal_id', data.id).maybeSingle()
      setLinkedJob(jobRow || null)
    }

    // Load revision history — always check so rev 1 can see newer revisions
    const originalId = data.original_proposal_id || data.id
    const { data: allRevisions } = await supabase
      .from('proposals')
      .select('id, proposal_name, revision_number, status, created_at, is_current_revision')
      .or(`id.eq.${originalId},original_proposal_id.eq.${originalId}`)
      .order('revision_number', { ascending: true })
    setRevisions(allRevisions?.length > 1 ? allRevisions : [])
    setCollaborators(data?.collaborator_ids || [])
    setQboInvoiceId(data?.qbo_invoice_id || null)

    // Compute edit permission
    // Admins always can edit. Owner can edit. Collaborators can edit.
    // Regional managers can edit all quotes owned by someone in their region.
    const currentUserId  = profile?.id
    const isOwner        = data?.user_id === currentUserId
    const isCollaborator = (data?.collaborator_ids || []).includes(currentUserId)
    const isAdminUser    = profile?.role === 'admin' || profile?.org_role === 'admin'
    const regionsFeature = profile?.organizations?.feature_regions

    let isRegionalManagerOfDeal = false
    if (regionsFeature && profile?.is_regional_vp && profile?.region_id && data?.user_id) {
      const { data: ownerProfile } = await supabase
        .from('profiles').select('region_id').eq('id', data.user_id).single()
      isRegionalManagerOfDeal = ownerProfile?.region_id === profile.region_id
    }

    setCanEdit((isAdminUser || isOwner || isCollaborator || isRegionalManagerOfDeal) && canWritePermission('proposals'))

    // Backward-compat: fall back to old singular columns only when the array column is absent (null/undefined), not when it's an intentional empty array
    let slaArr = (data?.sla_contracts != null) ? data.sla_contracts : (data?.sla_contract ? [data.sla_contract] : [])
    let monArr = (data?.monitoring_contracts != null) ? data.monitoring_contracts : (data?.monitoring_contract ? [data.monitoring_contract] : [])
    setSlaContracts(slaArr)
    setMonitoringContracts(monArr)

    // If proposal is Won and has contracts but no contract rows yet, create them now.
    // Handles the case where Won was set via eSign (bypasses the ProposalDetail modal flow).
    if (data?.status === 'Won' && (slaArr.length > 0 || monArr.length > 0)) {
      const { data: existingContracts } = await supabase
        .from('contracts').select('id').eq('proposal_id', data.id).limit(1)
      if (!existingContracts?.length) {
        const rows = [
          ...slaArr.map(c => ({
            org_id: data.org_id, proposal_id: data.id, client_id: data.client_id || null,
            user_id: profile?.id, type: 'sla', name: c.name || 'Service Level Agreement',
            status: 'Active', start_date: c.start_date || null, end_date: c.end_date || null,
            auto_renew: c.auto_renew || false,
            recurring_fee: c.recurring_fee || null, billing_frequency: c.billing_frequency || null,
          })),
          ...monArr.map(c => ({
            org_id: data.org_id, proposal_id: data.id, client_id: data.client_id || null,
            user_id: profile?.id, type: 'monitoring', name: c.name || 'Monitoring Contract',
            status: 'Active', start_date: c.start_date || null, end_date: c.end_date || null,
            auto_renew: c.auto_renew || false,
            recurring_fee: c.recurring_fee || null, billing_frequency: c.billing_frequency || null,
          })),
        ]
        await supabase.from('contracts').insert(rows)
      }
    }

    // Load org SLA settings and auto-attach if applicable
    if (data?.org_id) {
      const [{ data: orgSLA }, { data: ratesData }] = await Promise.all([
        supabase.from('organizations').select('feature_sla, sla_auto_attach, sla_templates, feature_monitoring, monitoring_auto_attach, monitoring_templates, enabled_catalogs').eq('id', data.org_id).single(),
        supabase.from('labor_rates').select('role, cost_per_hour, bill_rate_per_hour, unit').eq('org_id', data.org_id).order('sort_order'),
      ])
      setOrgLaborRates(ratesData || [])
      setOrgSLASettings(orgSLA)
      setEnabledCatalogSlugs(orgSLA?.enabled_catalogs || [])
      const notifications = []
      const updates = {}
      // Only auto-attach when the column is null (never set) — not when it's [] (user explicitly removed)
      if (orgSLA?.feature_sla && orgSLA?.sla_auto_attach && data?.sla_contracts == null && slaArr.length === 0) {
        const tmpl = orgSLA.sla_templates?.[data.industry]
        if (tmpl?.enabled) {
          const newArr = [{ ...tmpl }]
          updates.sla_contracts = newArr; setSlaContracts(newArr); slaArr = newArr; notifications.push('SLA contract')
        }
      }
      if (orgSLA?.feature_monitoring && orgSLA?.monitoring_auto_attach && data?.monitoring_contracts == null && monArr.length === 0) {
        const tmpl = orgSLA.monitoring_templates?.[data.industry]
        if (tmpl?.enabled) {
          const newArr = [{ ...tmpl }]
          updates.monitoring_contracts = newArr; setMonitoringContracts(newArr); monArr = newArr; notifications.push('Monitoring contract')
        }
      }
      if (Object.keys(updates).length > 0) {
        await supabase.from('proposals').update(updates).eq('id', data.id)
        setContractNotification(`${notifications.join(' and ')} auto-attached based on industry (${data.industry}).`)
        setTimeout(() => setContractNotification(null), 8000)
      }
    }

    if (data?.labor_items && data.labor_items.length > 0) {
      setLaborItems(data.labor_items)
    }

    if (data?.client_id) {
      const { data: clientData } = await supabase
        .from('clients')
        .select('address, city, state, zip')
        .eq('id', data.client_id)
        .single()
      if (clientData) {
        const addr = [clientData.address, clientData.city, clientData.state, clientData.zip].filter(Boolean).join(', ')
        setClientAddress(addr)
      }
    }
    if (data?.location_id) {
      const { data: locData } = await supabase
        .from('client_locations')
        .select('site_name, address, city, state, zip')
        .eq('id', data.location_id)
        .single()
      if (locData) {
        setLocationName(locData.site_name)
        const locAddr = [locData.address, locData.city, locData.state, locData.zip].filter(Boolean).join(', ')
        if (locAddr) setClientAddress(locAddr)
      }
    }

    setLoading(false)
  }

  const fetchLineItems = async () => {
    const { data } = await supabase
      .from('bom_line_items')
      .select('*')
      .eq('proposal_id', id)
      .order('sort_order', { ascending: true })

    // Auto-apply margin to confirmed lines missing customer price
    const confirmedNeedingMargin = (data || []).filter(l =>
      l.pricing_status === 'Confirmed' &&
      parseFloat(l.your_cost_unit) > 0 &&
      (!l.customer_price_unit || parseFloat(l.customer_price_unit) === 0)
    )

    if (confirmedNeedingMargin.length > 0) {
      for (const line of confirmedNeedingMargin) {
        const cost = parseFloat(line.your_cost_unit) || 0
        const markup = parseFloat(line.markup_percent) || 35
        const customerPriceUnit = parseFloat((cost * (1 + markup / 100)).toFixed(2))
        const customerPriceTotal = parseFloat((customerPriceUnit * (parseFloat(line.quantity) || 1)).toFixed(2))
        await supabase.from('bom_line_items').update({
          customer_price_unit: customerPriceUnit,
          customer_price_total: customerPriceTotal,
        }).eq('id', line.id)
        // Update local data too
        line.customer_price_unit = customerPriceUnit
        line.customer_price_total = customerPriceTotal
      }
    }

    setLineItems(data || [])
    setEditLines(data || [])
    const dates = {}
    ;(data || []).forEach(l => { if (l.renewal_date) dates[l.id] = l.renewal_date })
    setRenewalDates(dates)
  }

  const fetchSections = async () => {
    const { data } = await supabase
      .from('proposal_sections')
      .select('*')
      .eq('proposal_id', id)
      .order('sort_order', { ascending: true })
    setSections(data || [])
  }

  const fetchProposalLocations = async () => {
    const { data } = await supabase
      .from('proposal_locations')
      .select('*')
      .eq('proposal_id', id)
      .order('sort_order', { ascending: true })
    setProposalLocations(data || [])
  }

  const fetchDrawingSheets = async () => {
    const { data } = await supabase.from('drawing_sheets').select('id, name, storage_path, sort_order').eq('proposal_id', id).neq('storage_path', 'blank').neq('storage_path', 'pending').order('sort_order', { ascending: true })
    setDrawingSheets(data || [])
  }

  const fetchVendors = async () => {
    const { data: { user } } = await supabase.auth.getUser()
    const { data: prof } = await supabase.from('profiles').select('org_id').eq('id', user.id).single()
    if (!prof?.org_id) return
    const { data } = await supabase.from('vendors').select('id, vendor_name, contact_name, contact_email').eq('org_id', prof.org_id).eq('active', true).order('vendor_name')
    setVendors(data || [])
  }

  const contractAnnualValue = (initialFee, recurringFee, billingFreq) => {
    const initial = parseFloat(initialFee) || 0
    const recurring = parseFloat(recurringFee) || 0
    const multiplier = billingFreq === 'Monthly' ? 12 : billingFreq === 'Quarterly' ? 4 : 1
    return initial + recurring * multiplier
  }

  const recalcProposalValue = async (newSlaArr, newMonArr) => {
    const slaArr = newSlaArr ?? slaContracts
    const monArr = newMonArr ?? monitoringContracts
    const bomRevenue = lineItems.reduce((sum, l) => sum + (parseFloat(l.customer_price_total) || 0), 0)
    const bomCostTotal = lineItems.reduce((sum, l) => sum + ((parseFloat(l.your_cost_unit) || 0) * (parseFloat(l.quantity) || 1)), 0)
    const laborRevenue = (proposal?.labor_items || []).reduce((sum, l) => sum + (parseFloat(l.customer_price) || 0), 0)
    const laborCostTotal = (proposal?.labor_items || []).reduce((sum, l) => sum + ((parseFloat(l.your_cost) || 0) * (parseFloat(l.quantity) || 0)), 0)
    const slaRevenue = slaArr.reduce((sum, c) => sum + contractAnnualValue(c.initial_fee, c.recurring_fee, c.billing_frequency), 0)
    const slaCostTotal = slaArr.reduce((sum, c) => sum + contractAnnualValue(c.initial_cost, c.recurring_cost, c.billing_frequency), 0)
    const monRevenue = monArr.reduce((sum, c) => sum + (parseFloat(c.monthly_fee) || 0) * 12, 0)
    const monCostTotal = monArr.reduce((sum, c) => sum + (parseFloat(c.monthly_cost) || 0) * 12, 0)
    const taxRateVal = (!proposal?.tax_exempt && proposal?.tax_rate) ? parseFloat(proposal.tax_rate) : 0
    const taxAmt = Math.round(bomRevenue * (taxRateVal / 100) * 100) / 100
    const preTaxValue = bomRevenue + laborRevenue + slaRevenue + monRevenue
    const newValue = preTaxValue + taxAmt
    const newCost = bomCostTotal + laborCostTotal + slaCostTotal + monCostTotal
    const newMarginDollars = newValue - newCost
    const newMarginPct = newValue > 0 ? (newMarginDollars / newValue) * 100 : 0
    // Only overwrite proposal_value when there are actual calculated items — otherwise
    // preserve a manually entered deal amount (no BOM, no labor, no contracts).
    const hasItems = lineItems.length > 0 ||
      (proposal?.labor_items || []).some(l => l.role) ||
      slaArr.length > 0 || monArr.length > 0
    const updatePayload = {
      total_customer_value: newValue,
      total_your_cost: newCost,
      total_gross_margin_dollars: newMarginDollars,
      total_gross_margin_percent: newMarginPct,
    }
    if (hasItems) { updatePayload.proposal_value = newValue; updatePayload.subtotal_value = preTaxValue }
    if (orgType === 'manufacturer') updatePayload.msrp_total = msrpTotalOf(lineItems)
    await supabase.from('proposals').update(updatePayload).eq('id', id)
  }

  const logActivity = async (event, type = 'note') => {
    const { data: { user } } = await supabase.auth.getUser()
    await supabase.from('activities').insert({
      proposal_id: id,
      client_id: proposal?.client_id || null,
      org_id: proposal?.org_id,
      user_id: user.id,
      type,
      title: event,
      source: 'system',
    })
    setActivityRefreshKey(k => k + 1)
  }

  const updateStatus = async (newStatus, stageId = null) => {
    const stageUpdate = stageId !== null ? { pipeline_stage_id: stageId } : {}
    const stageStateUpdate = stageId !== null ? { pipeline_stage_id: stageId } : {}
    if (newStatus === 'Won' && orgType === 'manufacturer') {
      // Manufacturers ship product: a Won deal becomes an order on the Orders page, not a job
      const res = await ensureOrderForWon(id)
      if (res.error) alert(res.error)
      if (res.created) logActivity(`Fulfillment order ${res.order.order_number} created on Won`)
      if (res.order) setLinkedOrder(res.order)
    } else if (newStatus === 'Won') {
      // Check if a job already exists for this proposal
      const { data: existingJob } = await supabase
        .from('jobs')
        .select('id, status')
        .eq('proposal_id', id)
        .maybeSingle()

      if (existingJob) {
        // Job already exists — if it's stuck on a non-visible status, reset to Pending
        if (existingJob.status === 'Active') {
          await supabase.from('jobs').update({ status: 'Pending' }).eq('id', existingJob.id)
        }
      } else {
        // No job found — create one (handles first-time wins and recovery from failed creation)
        const { data: orgData } = await supabase.from('organizations').select('job_counter').eq('id', proposal.org_id).single()
        const jobNumber = `JOB-${orgData?.job_counter || 1000}`
        await supabase.from('organizations').update({ job_counter: (orgData?.job_counter || 1000) + 1 }).eq('id', proposal.org_id)
        const { error: jobErr } = await supabase.from('jobs').insert({
          org_id: proposal.org_id,
          proposal_id: id,
          client_id: proposal.client_id || null,
          job_number: jobNumber,
          name: proposal.proposal_name,
          status: 'Pending',
        })
        if (jobErr) console.error('Job creation failed:', jobErr.message, jobErr.details, jobErr.hint)
      }
    }
    if (newStatus === 'Won') {
      const recurringMissingDate = lineItems.filter(l => l.recurring && !l.renewal_date && !(renewalDates[l.id]))
      if (recurringMissingDate.length > 0) {
        const initialDates = {}
        const today = new Date().toISOString().split('T')[0]
        recurringMissingDate.forEach(l => { initialDates[l.id] = l.term_months ? addMonths(today, l.term_months) : '' })
        setPendingRenewalItems(recurringMissingDate)
        setPendingRenewalDates(initialDates)
        setShowRenewalModal(true)
        await supabase.from('proposals').update({ status: newStatus, ...stageUpdate }).eq('id', id)
        setProposal(prev => ({ ...prev, status: newStatus, ...stageStateUpdate }))
        return
      }
      // Check agreements missing a start date
      const allAgreements = [
        ...slaContracts.map((c, i) => ({ ...c, _type: 'sla', _idx: i })),
        ...monitoringContracts.map((c, i) => ({ ...c, _type: 'monitoring', _idx: i })),
      ]
      const agreementsMissingDate = allAgreements.filter(c => !c.start_date)
      if (agreementsMissingDate.length > 0) {
        const initialDates = {}
        agreementsMissingDate.forEach(c => { initialDates[`${c._type}_${c._idx}`] = '' })
        setPendingContractItems(agreementsMissingDate)
        setPendingContractDates(initialDates)
        await supabase.from('proposals').update({ status: newStatus, ...stageUpdate }).eq('id', id)
        setProposal(prev => ({ ...prev, status: newStatus, ...stageStateUpdate }))
        setShowContractStartModal(true)
        return
      }
      // All agreements have dates — create contract rows now
      await createContractRows(slaContracts, monitoringContracts)
    }
    // Marking Sent stamps today's date (kept if it already has one, e.g. sent by email earlier)
    const sentUpdate = newStatus === 'Sent' && !proposal?.sent_at ? { sent_at: new Date().toISOString() } : {}
    await supabase.from('proposals').update({ status: newStatus, ...stageUpdate, ...sentUpdate }).eq('id', id)
    setProposal(prev => ({ ...prev, status: newStatus, ...stageStateUpdate, ...sentUpdate }))
    logActivity(`Status changed to ${newStatus}`)

    // Sync stage change to Zoho Deal (fire-and-forget)
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!session?.access_token) return
      fetch('https://qxypaepvmtmkhbssedki.supabase.co/functions/v1/zoho-push-client', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ proposalId: id }),
      }).catch(() => {})
    })
  }

  const updateStage = async (stageId) => {
    const stage = pipelineStages.find(s => s.id === stageId)
    if (!stage) return
    const newStatus = statusForStage(stage, proposal)
    if (newStatus !== proposal?.status) { await updateStatus(newStatus, stageId); return }
    // Same status — just a stage label change
    await supabase.from('proposals').update({ pipeline_stage_id: stageId }).eq('id', id)
    setProposal(prev => ({ ...prev, pipeline_stage_id: stageId }))
    logActivity(`Stage changed to ${stage.name}`)
  }

  const createLinkedJob = async () => {
    if (!proposal) return
    const { data: existing } = await supabase.from('jobs').select('id, job_number, status').eq('proposal_id', id).maybeSingle()
    if (existing) { setLinkedJob(existing); return }
    const { data: orgData } = await supabase.from('organizations').select('job_counter').eq('id', proposal.org_id).single()
    const jobNumber = `JOB-${orgData?.job_counter || 1000}`
    await supabase.from('organizations').update({ job_counter: (orgData?.job_counter || 1000) + 1 }).eq('id', proposal.org_id)
    const { data: newJob, error: jobErr } = await supabase.from('jobs').insert({
      org_id: proposal.org_id,
      proposal_id: id,
      client_id: proposal.client_id || null,
      job_number: jobNumber,
      name: proposal.proposal_name,
      status: 'Pending',
    }).select('id, job_number, status').single()
    if (jobErr) { console.error('Job creation failed:', jobErr.message); return }
    setLinkedJob(newJob)
    navigate(`/jobs/${newJob.id}`)
  }

  const saveRenewalModalDates = async ({ frequencies = {}, autoInvoice = {} } = {}) => {
    setSavingRenewal(true)
    const failed = []
    for (const item of pendingRenewalItems) {
      const date = pendingRenewalDates[item.id]
      if (date) {
        const { data: saved, error } = await supabase.from('bom_line_items').update({
          renewal_date: date,
          billing_frequency: item.term_months ? `${termLabel(item.term_months)} term` : (frequencies[item.id] || 'Annual'),
          auto_invoice: autoInvoice[item.id] || false,
          next_invoice_date: autoInvoice[item.id] ? date : null,
        }).eq('id', item.id).select('id')
        if (error || !saved?.length) failed.push(`${item.item_name}: ${error?.message || 'no permission'}`)
      }
    }
    if (failed.length) alert(`These renewal dates were not saved:\n${failed.join('\n')}`)
    setRenewalDates(prev => ({ ...prev, ...pendingRenewalDates }))
    setLineItems(prev => prev.map(l => {
      if (pendingRenewalDates[l.id]) return {
        ...l,
        renewal_date: pendingRenewalDates[l.id],
        billing_frequency: l.term_months ? `${termLabel(l.term_months)} term` : (frequencies[l.id] || 'Annual'),
        auto_invoice: autoInvoice[l.id] || false,
      }
      return l
    }))
    setShowRenewalModal(false)
    setPendingRenewalItems([])
    setPendingRenewalDates({})
    setSavingRenewal(false)

    // Continue the Won flow: check if SLA/monitoring contracts still need start dates
    const allAgreements = [
      ...slaContracts.map((c, i) => ({ ...c, _type: 'sla', _idx: i })),
      ...monitoringContracts.map((c, i) => ({ ...c, _type: 'monitoring', _idx: i })),
    ]
    const agreementsMissingDate = allAgreements.filter(c => !c.start_date)
    if (agreementsMissingDate.length > 0) {
      const initialDates = {}
      agreementsMissingDate.forEach(c => { initialDates[`${c._type}_${c._idx}`] = '' })
      setPendingContractItems(agreementsMissingDate)
      setPendingContractDates(initialDates)
      setShowContractStartModal(true)
    } else if (slaContracts.length > 0 || monitoringContracts.length > 0) {
      await createContractRows(slaContracts, monitoringContracts)
    }
  }

  const updateCloseDate = async (newDate) => {
    await supabase.from('proposals').update({ close_date: newDate }).eq('id', id)
    setProposal(prev => ({ ...prev, close_date: newDate }))
    logActivity(`Close date updated to ${newDate}`)
  }

  const updateQuoteExpiry = async (newDate) => {
    await supabase.from('proposals').update({ quote_expires_at: newDate || null }).eq('id', id)
    setProposal(prev => ({ ...prev, quote_expires_at: newDate || null }))
  }

  const updateSentAt = async (newDate) => {
    const iso = newDate ? new Date(newDate + 'T12:00:00').toISOString() : null
    const { data: saved, error } = await supabase.from('proposals').update({ sent_at: iso }).eq('id', id).select('id')
    if (error || !saved?.length) { alert(`Sent date was not saved: ${error?.message || "you don't have permission to edit this proposal."}`); return }
    setProposal(prev => ({ ...prev, sent_at: iso }))
  }

  const updateRep = async (repProfile) => {
    await supabase.from('proposals').update({
      user_id:   repProfile.id,
      rep_name:  repProfile.full_name,
      rep_email: repProfile.email,
      rep_phone: repProfile.phone || null,
      rep_title: repProfile.job_title || null,
    }).eq('id', id)
    setProposal(prev => ({ ...prev, user_id: repProfile.id, rep_name: repProfile.full_name, rep_email: repProfile.email, rep_phone: repProfile.phone || null, rep_title: repProfile.job_title || null }))
    logActivity(`Rep changed to ${repProfile.full_name}`)
  }

  const toggleLumpSum = async () => {
    const newVal = !proposal?.lump_sum_pricing
    await supabase.from('proposals').update({ lump_sum_pricing: newVal }).eq('id', id)
    setProposal(prev => ({ ...prev, lump_sum_pricing: newVal }))
  }

  const toggleHideMaterialPrices = async () => {
    const newVal = !proposal?.hide_material_prices
    await supabase.from('proposals').update({ hide_material_prices: newVal, lump_sum_pricing: newVal }).eq('id', id)
    setProposal(prev => ({ ...prev, hide_material_prices: newVal, lump_sum_pricing: newVal }))
  }

  const toggleHideLaborBreakdown = async () => {
    const newVal = !proposal?.hide_labor_breakdown
    await supabase.from('proposals').update({ hide_labor_breakdown: newVal }).eq('id', id)
    setProposal(prev => ({ ...prev, hide_labor_breakdown: newVal }))
  }

  const toggleLumpSumLabor = async () => {
    const newVal = !proposal?.lump_sum_labor
    await supabase.from('proposals').update({ lump_sum_labor: newVal }).eq('id', id)
    setProposal(prev => ({ ...prev, lump_sum_labor: newVal }))
  }

  const toggleCoverPage = async () => {
    const newVal = !proposal?.show_cover_page
    await supabase.from('proposals').update({ show_cover_page: newVal }).eq('id', id)
    setProposal(prev => ({ ...prev, show_cover_page: newVal }))
  }

  const toggleShowMsrp = async () => {
    const newVal = !proposal?.show_msrp
    await supabase.from('proposals').update({ show_msrp: newVal }).eq('id', id)
    setProposal(prev => ({ ...prev, show_msrp: newVal }))
  }

  const toggleShowCompliance = async () => {
    const newVal = !proposal?.show_compliance
    await supabase.from('proposals').update({ show_compliance: newVal }).eq('id', id)
    setProposal(prev => ({ ...prev, show_compliance: newVal }))
  }

  const toggleShowWarranty = async () => {
    const newVal = !(proposal?.show_warranty !== false)
    await supabase.from('proposals').update({ show_warranty: newVal }).eq('id', id)
    setProposal(prev => ({ ...prev, show_warranty: newVal }))
  }

  const toggleDisableAutoUpdates = async () => {
    const newVal = !proposal?.disable_auto_updates
    await supabase.from('proposals').update({ disable_auto_updates: newVal }).eq('id', id)
    setProposal(prev => ({ ...prev, disable_auto_updates: newVal }))
  }

  const toggleDisableFollowupEmails = async () => {
    const newVal = !proposal?.disable_followup_emails
    await supabase.from('proposals').update({ disable_followup_emails: newVal }).eq('id', id)
    setProposal(prev => ({ ...prev, disable_followup_emails: newVal }))
  }

  const toggleShowTerms = async () => {
    const newVal = !(proposal?.show_terms !== false)
    await supabase.from('proposals').update({ show_terms: newVal }).eq('id', id)
    setProposal(prev => ({ ...prev, show_terms: newVal }))
  }

  const saveWarrantyText = async (text) => {
    await supabase.from('proposals').update({ warranty_text: text || null }).eq('id', id)
    setProposal(prev => ({ ...prev, warranty_text: text || null }))
  }

  const saveWarrantyTemplateId = async (templateId) => {
    await supabase.from('proposals').update({ warranty_template_id: templateId || null, warranty_text: null }).eq('id', id)
    setProposal(prev => ({ ...prev, warranty_template_id: templateId || null, warranty_text: null }))
  }

  const saveTermsText = async (text) => {
    await supabase.from('proposals').update({ terms_text: text || null }).eq('id', id)
    setProposal(prev => ({ ...prev, terms_text: text || null }))
  }

  const saveTcFontSize = async (size) => {
    await supabase.from('proposals').update({ tc_font_size: size }).eq('id', id)
    setProposal(prev => ({ ...prev, tc_font_size: size }))
  }

  const saveProposalName = async () => {
    const trimmed = proposalNameDraft.trim()
    if (!trimmed || trimmed === proposal?.proposal_name) { setEditingProposalName(false); return }
    await supabase.from('proposals').update({ proposal_name: trimmed }).eq('id', id)
    setProposal(prev => ({ ...prev, proposal_name: trimmed }))
    setEditingProposalName(false)
  }

  const updateTaxRate = async (val) => {
    const num = parseFloat(val) || null
    await supabase.from('proposals').update({ tax_rate: num }).eq('id', id)
    setProposal(prev => ({ ...prev, tax_rate: num }))
  }

  const updateTaxExempt = async (val) => {
    await supabase.from('proposals').update({ tax_exempt: val, tax_rate: val ? null : proposal?.tax_rate }).eq('id', id)
    setProposal(prev => ({ ...prev, tax_exempt: val, tax_rate: val ? null : prev?.tax_rate }))
  }

  const updateShipping = async (fields) => {
    await supabase.from('proposals').update(fields).eq('id', id)
    setProposal(prev => ({ ...prev, ...fields }))
  }

  const updateIndustry = async (val) => {
    await supabase.from('proposals').update({ industry: val || null }).eq('id', id)
    setProposal(prev => ({ ...prev, industry: val || null }))
  }

  const applyBulkEdit = () => {
    if (!bulkField || !bulkValue || bulkSelectedLines.size === 0) return
    setEditLines(prev => prev.map(l => {
      if (!bulkSelectedLines.has(l.id || l.item_name + l.quantity)) return l
      if (bulkField === 'section') {
        return { ...l, section_id: bulkValue === 'general' ? null : bulkValue }
      }
      const updated = { ...l, [bulkField]: bulkValue }
      if (bulkField === 'markup_percent' && l.your_cost_unit) {
        updated.customer_price_unit = (parseFloat(l.your_cost_unit) * (1 + parseFloat(bulkValue) / 100)).toFixed(2)
        updated.customer_price_total = (parseFloat(updated.customer_price_unit) * parseFloat(l.quantity || 0)).toFixed(2)
      }
      return updated
    }))
    setBulkField('')
    setBulkValue('')
    setBulkSelectedLines(new Set())
  }

  const saveQuoteNumber = async (valueOverride) => {
    const trimmed = (valueOverride !== undefined ? valueOverride : quoteNumberDraft).trim()
    if (!trimmed) { setQuoteNumberError('Quote number cannot be empty'); return }
    const { data: existing } = await supabase
      .from('proposals')
      .select('id')
      .eq('org_id', proposal.org_id)
      .eq('quote_number', trimmed)
      .neq('id', id)
    if (existing && existing.length > 0) {
      setQuoteNumberError(`Quote number "${trimmed}" is already in use`)
      return
    }
    await supabase.from('proposals').update({ quote_number: trimmed }).eq('id', id)
    setProposal(prev => ({ ...prev, quote_number: trimmed }))
    setEditingQuoteNumber(false)
    setQuoteNumberError('')
    logActivity(`Quote number updated to ${trimmed}`)
  }

  const saveContractNumber = async (valueOverride) => {
    const trimmed = (valueOverride !== undefined ? valueOverride : contractNumberDraft).trim()
    await supabase.from('proposals').update({ contract_number: trimmed || null }).eq('id', id)
    setProposal(prev => ({ ...prev, contract_number: trimmed || null }))
    setEditingContractNumber(false)
    if (trimmed) logActivity(`Contract number set to ${trimmed}`)
  }

  const saveDealAmount = async (val) => {
    const amount = parseFloat(val) || 0
    await supabase.from('proposals').update({ proposal_value: amount, subtotal_value: amount, total_customer_value: amount }).eq('id', id)
    setProposal(prev => ({ ...prev, proposal_value: amount, subtotal_value: amount, total_customer_value: amount }))
  }

  // Manufacturers: standard SOW from Settings instead of AI. Fetched separately (not in PROFILE_SELECT)
  // so a missing column can never break login; integrators never query it.
  const [standardSow, setStandardSow] = useState('')
  useEffect(() => {
    if (orgType !== 'manufacturer' || !profile?.org_id) return
    supabase.from('organizations').select('default_scope_of_work').eq('id', profile.org_id).single()
      .then(({ data, error }) => setStandardSow((!error && data?.default_scope_of_work) || DEFAULT_MFR_SOW))
  }, [orgType, profile?.org_id])
  const applyStandardSow = async () => {
    if (!standardSow) return
    if (proposal?.scope_of_work && !window.confirm('Replace the current Scope of Work with your standard SOW?')) return
    const text = standardSow
      .replace(/\{\{clientName\}\}/g, proposal?.client_name || proposal?.company || '')
      .replace(/\{\{proposalName\}\}/g, proposal?.proposal_name || '')
      .replace(/\{\{companyName\}\}/g, profile?.company_name || '')
      .replace(/\{\{repName\}\}/g, proposal?.rep_name || profile?.full_name || '')
    const { error } = await supabase.from('proposals').update({ scope_of_work: text }).eq('id', id)
    if (error) { alert('Could not add the SOW: ' + error.message); return }
    setProposal(prev => ({ ...prev, scope_of_work: text }))
    setEditingSOW(false)
    logActivity('Standard Scope of Work added')
  }

  const saveSOW = async () => {
    await supabase.from('proposals').update({ scope_of_work: sowDraft }).eq('id', id)
    setProposal(prev => ({ ...prev, scope_of_work: sowDraft }))
    setEditingSOW(false)
    logActivity('Scope of Work edited manually')
  }

  const requestSignature = async () => {
    if (!proposal?.client_email) { alert('No client email on this proposal.'); return }
    setRequestingSignature(true)
    const signingUrl = `${APP_BASE_URL}/sign/${proposal.signing_token}`
    try {
      const { data: { session: currentSession } } = await supabase.auth.refreshSession()
      const res = await fetch('https://qxypaepvmtmkhbssedki.supabase.co/functions/v1/send-signature-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${currentSession?.access_token}` },
        body: JSON.stringify({
          toEmail: proposal.client_email,
          toName: proposal.client_name || '',
          fromName: profile?.full_name || '',
          fromEmail: profile?.email || '',
          subject: `Please sign your proposal: ${proposal.proposal_name}`,
          proposalName: proposal.proposal_name,
          signingUrl,
          orgId: proposal.org_id,
          logoUrl: resolvedLogoUrl || null,
          companyName: profile?.company_name || proposal.company || '',
          primaryColor: profile?.primary_color || '#0F1C2E',
        })
      })
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      logActivity(`Signature request sent to ${proposal.client_email}`)
      // Sending for signature means the client has the quote
      if (proposal.status === 'Draft') {
        const sentAt = new Date().toISOString()
        await supabase.from('proposals').update({ status: 'Sent', sent_at: sentAt }).eq('id', id)
        setProposal(prev => ({ ...prev, status: 'Sent', sent_at: sentAt }))
      }
      alert(`✓ Signature request sent to ${proposal.client_email}`)
    } catch (e) {
      alert(`Could not send email. Share this link manually:\n${signingUrl}`)
    }
    setRequestingSignature(false)
  }

  const uploadSignedPDF = async (e) => {
    const file = e.target.files[0]
    if (!file) return
    setUploadingSignedPDF(true)
    try {
      if (!proposal?.org_id) throw new Error('Proposal not loaded yet')
      // Storage only accepts paths inside the company's folder
      const fileName = `${proposal.org_id}/${id}/uploaded-signed-${Date.now()}.pdf`
      const { uploadToR2, BUCKETS } = await import('../r2')
      await uploadToR2(fileName, file, 'application/pdf', BUCKETS.DOCUMENTS)
      await supabase.from('proposals').update({ signed_pdf_url: fileName }).eq('id', id)
      setProposal(prev => ({ ...prev, signed_pdf_url: fileName }))
      logActivity('Signed agreement uploaded manually')
    } catch (err) {
      alert('Error uploading signed PDF: ' + err.message)
    }
    setUploadingSignedPDF(false)
  }

  // Collect all enabled SLA tiers across all industries
  const allSLATiers = () => {
    const tiers = []
    Object.entries(orgSLASettings?.sla_templates || {}).forEach(([industry, tmpl]) => {
      if (tmpl?.tiers) tmpl.tiers.forEach(t => tiers.push({ ...t, _industry: industry }))
    })
    return tiers
  }

  const allMonitoringTemplates = () => {
    const templates = []
    Object.entries(orgSLASettings?.monitoring_templates || {}).forEach(([industry, tmpl]) => {
      if (tmpl?.enabled) templates.push({ ...tmpl, _industry: industry })
    })
    return templates
  }

  const openSLAModal = (idx = null) => {
    setEditingAgreementIdx(idx)
    if (idx !== null) {
      const c = slaContracts[idx]
      setEditSLAForm({
        tier_id: c.tier_id || '', tier_name: c.tier_name || c.name || '',
        name: c.name || 'Service Level Agreement',
        response_time_hours: c.response_time_hours ?? '',
        billing_frequency: c.billing_frequency || 'Quarterly',
        labor_rate: c.labor_rate || 100, emergency_rate: c.emergency_rate ?? '',
        maintenance_calls_per_year: c.maintenance_calls_per_year || 0,
        initial_fee: c.initial_fee || 0, recurring_fee: c.recurring_fee || 0,
        initial_cost: c.initial_cost || 0, recurring_cost: c.recurring_cost || 0,
        body: c.body || '', start_date: c.start_date || '', end_date: c.end_date || '', auto_renew: c.auto_renew || false,
      })
    } else {
      const tiers = allSLATiers()
      const first = tiers[0] || {}
      setEditSLAForm({
        tier_id: first.id || '', tier_name: first.name || '',
        name: first.name || 'Service Level Agreement',
        response_time_hours: first.response_time_hours ?? '',
        billing_frequency: first.billing_frequency || 'Quarterly',
        labor_rate: first.labor_rate || 100, emergency_rate: first.emergency_rate ?? '',
        maintenance_calls_per_year: first.maintenance_calls_per_year || 0,
        initial_fee: first.initial_fee || 0, recurring_fee: first.recurring_fee || 0,
        initial_cost: first.initial_cost || 0, recurring_cost: first.recurring_cost || 0,
        body: first.body || '', start_date: '', end_date: '', auto_renew: false,
      })
    }
    setShowSLAModal(true)
  }

  const saveSLAContract = async () => {
    setSavingContract(true)
    const newArr = editingAgreementIdx !== null
      ? slaContracts.map((c, i) => i === editingAgreementIdx ? editSLAForm : c)
      : [...slaContracts, editSLAForm]
    await supabase.from('proposals').update({ sla_contracts: newArr }).eq('id', id)
    setSlaContracts(newArr)
    await recalcProposalValue(newArr, undefined)
    setShowSLAModal(false)
    logActivity(editingAgreementIdx !== null ? 'Service agreement updated' : 'Service agreement added')
    setSavingContract(false)
  }

  const removeSLAContract = async (idx) => {
    if (!window.confirm('Remove this service agreement?')) return
    const newArr = slaContracts.filter((_, i) => i !== idx)
    await supabase.from('proposals').update({ sla_contracts: newArr }).eq('id', id)
    setSlaContracts(newArr)
    await recalcProposalValue(newArr, undefined)
    logActivity('Service agreement removed')
  }

  const openMonitoringModal = (idx = null) => {
    setEditingAgreementIdx(idx)
    if (idx !== null) {
      const c = monitoringContracts[idx]
      setEditMonitoringForm({
        name: c.name || 'Monitoring Contract', monthly_fee: c.monthly_fee || 49, monthly_cost: c.monthly_cost || '',
        monitored_systems: c.monitored_systems || '', billing_frequency: c.billing_frequency || 'Monthly',
        escalation_contacts: c.escalation_contacts || 2, body: c.body || '',
        start_date: c.start_date || '', end_date: c.end_date || '', auto_renew: c.auto_renew || false,
      })
    } else {
      const tmpls = allMonitoringTemplates()
      const first = tmpls[0] || {}
      setEditMonitoringForm({
        name: first.name || 'Monitoring Contract', monthly_fee: first.monthly_fee || 49, monthly_cost: first.monthly_cost || '',
        monitored_systems: first.monitored_systems || '', billing_frequency: first.billing_frequency || 'Monthly',
        escalation_contacts: first.escalation_contacts || 2, body: first.body || '',
        start_date: '', end_date: '', auto_renew: false,
      })
    }
    setShowMonitoringModal(true)
  }

  const saveMonitoringContract = async () => {
    setSavingContract(true)
    const newArr = editingAgreementIdx !== null
      ? monitoringContracts.map((c, i) => i === editingAgreementIdx ? editMonitoringForm : c)
      : [...monitoringContracts, editMonitoringForm]
    await supabase.from('proposals').update({ monitoring_contracts: newArr }).eq('id', id)
    setMonitoringContracts(newArr)
    await recalcProposalValue(undefined, newArr)
    setShowMonitoringModal(false)
    logActivity(editingAgreementIdx !== null ? 'Monitoring contract updated' : 'Monitoring contract added')
    setSavingContract(false)
  }

  const removeMonitoringContract = async (idx) => {
    if (!window.confirm('Remove this monitoring contract?')) return
    const newArr = monitoringContracts.filter((_, i) => i !== idx)
    await supabase.from('proposals').update({ monitoring_contracts: newArr }).eq('id', id)
    setMonitoringContracts(newArr)
    await recalcProposalValue(undefined, newArr)
    logActivity('Monitoring contract removed')
  }

  const createContractRows = async (slaArr, monArr) => {
    const { data: existing } = await supabase.from('contracts').select('id').eq('proposal_id', id).limit(1)
    if (existing?.length) return
    const rows = [
      ...(slaArr || []).map(c => ({
        org_id: proposal?.org_id, proposal_id: id, client_id: proposal?.client_id || null,
        user_id: profile?.id, type: 'sla', name: c.name || 'Service Level Agreement',
        status: 'Active', start_date: c.start_date || null, end_date: c.end_date || null,
        auto_renew: c.auto_renew || false,
        recurring_fee: c.recurring_fee || null, billing_frequency: c.billing_frequency || null,
        labor_rate: c.labor_rate || null, emergency_rate: c.emergency_rate || null,
        maintenance_calls_per_year: c.maintenance_calls_per_year || null,
      })),
      ...(monArr || []).map(c => ({
        org_id: proposal?.org_id, proposal_id: id, client_id: proposal?.client_id || null,
        user_id: profile?.id, type: 'monitoring', name: c.name || 'Monitoring Contract',
        status: 'Active', start_date: c.start_date || null, end_date: c.end_date || null,
        auto_renew: c.auto_renew || false,
        recurring_fee: c.recurring_fee || null, billing_frequency: c.billing_frequency || null,
      })),
    ]
    if (rows.length > 0) {
      const { error } = await supabase.from('contracts').insert(rows)
      if (error) alert('Contract insert error: ' + error.message)
    }
  }

  const saveContractStartDates = async () => {
    setSavingContractDates(true)
    const newSla = slaContracts.map((c, i) => {
      const key = `sla_${i}`
      if (!pendingContractDates[key]) return c
      const start = pendingContractDates[key]
      const endDate = new Date(start); endDate.setFullYear(endDate.getFullYear() + 1)
      return { ...c, start_date: start, end_date: endDate.toISOString().split('T')[0] }
    })
    const newMon = monitoringContracts.map((c, i) => {
      const key = `monitoring_${i}`
      if (!pendingContractDates[key]) return c
      const start = pendingContractDates[key]
      const endDate = new Date(start); endDate.setFullYear(endDate.getFullYear() + 1)
      return { ...c, start_date: start, end_date: endDate.toISOString().split('T')[0] }
    })
    await supabase.from('proposals').update({ sla_contracts: newSla, monitoring_contracts: newMon }).eq('id', id)
    setSlaContracts(newSla)
    setMonitoringContracts(newMon)
    await createContractRows(newSla, newMon)
    setShowContractStartModal(false)
    setPendingContractItems([])
    setPendingContractDates({})
    setSavingContractDates(false)
    logActivity('Contract start dates set')
  }

  const generateSOW = async () => {
  setGeneratingSOW(true)
  try {
    const { data: { session } } = await supabase.auth.getSession()
    const { error } = await supabase.functions.invoke('generate-sow', {
      body: {
        proposalId: id,
        company: profile?.company_name,
        clientName: proposal.client_name,
        jobDesc: proposal.job_description,
        industry: proposal.industry,
        repName: proposal.rep_name,
        laborItems: laborItems,
        aiNotes: aiNotes,
        locations: proposalLocations.map(l => ({
          id: l.id,
          name: l.name,
          address: l.address,
          city: l.city,
          state: l.state,
        })),
        sections: sections.map(s => ({
          id: s.id,
          name: s.name,
          locationId: s.proposal_location_id || null,
          laborItems: s.include_labor ? (s.labor_items || []) : [],
        })),
        lineItems: lineItems.map(l => ({
          itemName: l.item_name,
          quantity: l.quantity,
          customerPriceUnit: l.customer_price_unit,
          customerPriceTotal: l.customer_price_total,
          sectionId: l.section_id || null,
        }))
      }
    })

    if (error) throw error

    await fetchProposal()
    logActivity('Scope of Work generated')
  } catch (err) {
    console.error('SOW generation error:', err)
    alert(err.message)
  }
  setGeneratingSOW(false)
}

  const searchLibrary = async (q) => {
    setLibrarySearch(q)
    if (!q.trim()) { setLibraryResults([]); return }
    setLibraryLoading(true)

    // Manufacturers search their own Catalog (products), priced at the partner's tier
    if (orgType === 'manufacturer') {
      const safe = q.replace(/[,()%]/g, ' ').trim()
      const { data: own } = await supabase.from('products').select('*')
        .eq('org_id', proposal?.org_id).eq('active', true)
        .or(`name.ilike.%${safe}%,part_number.ilike.%${safe}%,category.ilike.%${safe}%,description.ilike.%${safe}%`)
        .order('name').limit(30)
      setLibraryResults((own || []).map(p => ({
        id: `own_${p.id}`, _ownProduct: p, _tierPrice: priceCatalogProduct(p, activeTier, dealRegPoints),
        item_name: p.name, part_number: p.part_number, category: p.category, unit: p.unit, msrp: p.msrp,
        product_library_pricing: [],
      })))
      setLibraryLoading(false)
      return
    }

    const [{ data: prods }, catalogRes] = await Promise.all([
      supabase
        .from('product_library')
        .select('*, product_library_pricing(*)')
        .eq('org_id', proposal?.org_id)
        .eq('active', true)
        .or(`item_name.ilike.%${q}%,part_number.ilike.%${q}%,manufacturer.ilike.%${q}%,category.ilike.%${q}%`)
        .limit(30),
      enabledCatalogSlugs.length > 0
        ? supabase
            .from('catalog_products')
            .select('*')
            .in('catalog_slug', enabledCatalogSlugs)
            .eq('active', true)
            .or(`model_name.ilike.%${q}%,part_number.ilike.%${q}%,manufacturer.ilike.%${q}%,category.ilike.%${q}%`)
            .limit(30)
        : Promise.resolve({ data: [] }),
    ])

    // Catalog items already copied to this org's library — don't show them twice
    const copiedPartNumbers = new Set((prods || []).map(p => p.part_number).filter(Boolean))
    const catalogItems = (catalogRes.data || [])
      .filter(c => !copiedPartNumbers.has(c.part_number))
      .map(c => ({
        id: `cat_${c.id}`,
        _catalogProductId: c.id,
        _fromCatalog: true,
        _catalogLabel: c.catalog_label,
        item_name: c.model_name || c.part_number,
        manufacturer: c.manufacturer,
        part_number: c.part_number,
        category: c.category,
        unit: c.unit,
        msrp: c.msrp,
        product_library_pricing: [],
      }))

    setLibraryResults([...(prods || []), ...catalogItems])
    setLibraryLoading(false)
  }

  const addLibraryItemsToBOM = async () => {
    const STALE_DAYS = 120
    const defMkp = parseFloat(profile?.default_markup_percent) || 35
    const newLines = []

    for (const prod of libraryResults) {
      if (!librarySelectedItems.has(prod.id)) continue

      // Manufacturer's own catalog product: priced at the tier (or cost + markup without one)
      if (prod._ownProduct) {
        const p = prod._ownProduct
        const priced = priceCatalogProduct(p, activeTier, dealRegPoints)
        newLines.push({
          proposal_id: id, item_name: p.name, manufacturer: '', part_number_sku: p.part_number || '',
          quantity: '1', unit: p.unit || 'ea', category: p.category || '', vendor: '',
          your_cost_unit: priced.your_cost_unit, markup_percent: priced.markup_percent,
          customer_price_unit: priced.customer_price_unit, customer_price_total: priced.customer_price_unit || '',
          msrp_unit: priced.msrp_unit, pricing_status: priced.pricing_status,
          ...subscriptionLineFields(priced),
        })
        continue
      }

      // Catalog item not yet in library — copy it now
      if (prod._fromCatalog) {
        await supabase.from('product_library').insert({
          org_id: proposal?.org_id,
          item_name: prod.item_name,
          manufacturer: prod.manufacturer || null,
          part_number: prod.part_number || null,
          category: prod.category || null,
          unit: prod.unit || 'ea',
          msrp: prod.msrp || null,
          catalog_product_id: prod._catalogProductId,
          active: true,
        })
        newLines.push({
          proposal_id: id,
          item_name: prod.item_name,
          manufacturer: prod.manufacturer || '',
          part_number_sku: prod.part_number || '',
          quantity: '1',
          unit: prod.unit || 'ea',
          category: prod.category || '',
          vendor: '',
          your_cost_unit: '',
          markup_percent: String(defMkp),
          customer_price_unit: '',
          customer_price_total: '',
          pricing_status: 'Needs Pricing',
          msrp_unit: prod.msrp ? String(prod.msrp) : '',
        })
        continue
      }

      const selectedPricing = librarySelectedVendor[prod.id] || prod.product_library_pricing?.[0]
      const days = selectedPricing?.pricing_date
        ? Math.floor((new Date() - new Date(selectedPricing.pricing_date)) / (1000 * 60 * 60 * 24))
        : null
      const isStale = !selectedPricing || days === null || days > STALE_DAYS
      const cost = parseFloat(selectedPricing?.your_cost) || 0
      newLines.push({
        proposal_id: id,
        item_name: prod.item_name,
        manufacturer: prod.manufacturer || '',
        part_number_sku: prod.part_number || '',
        quantity: '1',
        unit: prod.unit || 'ea',
        category: prod.category || '',
        vendor: selectedPricing?.vendor || '',
        your_cost_unit: isStale ? '' : String(cost),
        markup_percent: String(defMkp),
        customer_price_unit: isStale ? '' : (cost * (1 + defMkp / 100)).toFixed(2),
        customer_price_total: '',
        pricing_status: isStale ? 'Needs Pricing' : 'Confirmed',
        msrp_unit: prod.msrp ? String(prod.msrp) : '',
      })
    }
    // Remember which tier priced this quote, so a later tier change on the client can be flagged
    if (orgType === 'manufacturer' && newLines.length && activeTier && !partnerPricing.pricing_tier_id) savePartnerPricing({ pricing_tier_id: activeTier.id })
    if (!editingBOM) {
      setEditLines([...lineItems.map(l => ({ ...l })), ...newLines])
      setEditSections(sections.map(s => ({ ...s, labor_items: s.labor_items || [] })))
      setEditingBOM(true)
    } else {
      setEditLines(prev => [...prev, ...newLines])
    }
    setShowLibrarySearch(false)
    setLibrarySearch('')
    setLibraryResults([])
    setLibrarySelectedItems(new Set())
    setLibrarySelectedVendor({})
  }

  const savePartnerPricing = async (patch) => {
    const next = { ...partnerPricing, ...patch }
    const { error } = await supabase.from('proposals').update({
      pricing_tier_id: next.pricing_tier_id || null,
      deal_reg_number: (next.deal_reg_number || '').trim() || null,
      deal_reg_points: parseFloat(next.deal_reg_points) || null,
    }).eq('id', id)
    if (error) { alert(`Partner pricing was not saved: ${error.message}`); return false }
    setPartnerPricing(next)
    return true
  }

  // Price every catalog item on the quote at the current tier (+ registered deal) and open the editor to review
  const repriceToTier = async (tierId) => {
    if (editingBOM) { alert('Save or cancel your parts list edits first.'); return }
    tierId = tierId || null
    const tier = tiers.find(t => t.id === tierId) || null
    const { data: products } = await supabase.from('products').select('*').eq('org_id', proposal.org_id).eq('active', true)
    const byPart = new Map(), byName = new Map()
    ;(products || []).forEach(p => {
      if (p.part_number) byPart.set(p.part_number.trim().toLowerCase(), p)
      byName.set((p.name || '').trim().toLowerCase(), p)
    })
    let count = 0
    const lines = lineItems.map(l => {
      const prod = (l.part_number_sku && byPart.get(l.part_number_sku.trim().toLowerCase())) || byName.get((l.item_name || '').trim().toLowerCase())
      if (!prod || !(parseFloat(prod.msrp) > 0)) return { ...l }
      const priced = priceCatalogProduct(prod, tier, dealRegPoints)
      const qty = parseFloat(l.quantity) || 0
      count++
      return { ...l, your_cost_unit: priced.your_cost_unit, msrp_unit: priced.msrp_unit, markup_percent: priced.markup_percent,
        customer_price_unit: priced.customer_price_unit, customer_price_total: ((parseFloat(priced.customer_price_unit) || 0) * qty).toFixed(2), pricing_status: priced.pricing_status,
        ...subscriptionLineFields(priced) }
    })
    if (count === 0) { alert('No items on this quote match a catalog product with an MSRP.'); return }
    if (tierId !== (partnerPricing.pricing_tier_id || null) && !(await savePartnerPricing({ pricing_tier_id: tierId }))) return
    setEditLines(lines)
    setEditSections(sections.map(s => ({ ...s, labor_items: s.labor_items || [] })))
    setEditingBOM(true)
    alert(`${count} item${count === 1 ? '' : 's'} repriced at ${tier ? tier.name : 'MSRP'}${dealRegPoints ? ` + ${dealRegPoints} pts registered deal` : ''}. Review the prices, then Save.`)
  }

  // Product Wizard (manufacturers): lines go into the BOM editor like "Add from Catalog"; the run is recorded
  const addFromProductWizard = async (newLines, run) => {
    setShowProductWizard(false)
    if (activeTier && !partnerPricing.pricing_tier_id) savePartnerPricing({ pricing_tier_id: activeTier.id })
    if (!editingBOM) {
      setEditLines([...lineItems.map(l => ({ ...l })), ...newLines])
      setEditSections(sections.map(s => ({ ...s, labor_items: s.labor_items || [] })))
      setEditingBOM(true)
    } else {
      setEditLines(prev => [...prev, ...newLines])
    }
    const { error } = await supabase.from('wizard_runs').insert({
      org_id: proposal.org_id, version_id: run.version_id, proposal_id: id,
      answers: run.answers, result: run.result, overrides: run.overrides,
    })
    if (error) console.error('Could not record wizard run:', error.message)
    logActivity(`Product Wizard added ${newLines.length} item${newLines.length === 1 ? '' : 's'} — review and Save the BOM`)
  }

  const addFromCatalog = (item) => {
    // Remember which tier priced this quote, so a later tier change on the client can be flagged
    if (activeTier && !partnerPricing.pricing_tier_id) savePartnerPricing({ pricing_tier_id: activeTier.id })
    const newLine = {
      proposal_id: id,
      item_name: item.item_name,
      manufacturer: '',
      part_number_sku: item.part_number_sku || '',
      quantity: '1',
      unit: item.unit || 'ea',
      category: item.category || '',
      vendor: item.vendor || '',
      your_cost_unit: item.your_cost_unit || '',
      markup_percent: item.markup_percent || String(parseFloat(profile?.default_markup_percent) || 35),
      customer_price_unit: item.customer_price_unit || '',
      customer_price_total: item.customer_price_unit ? String(item.customer_price_unit) : '',
      msrp_unit: item.msrp_unit || '',
      pricing_status: item.pricing_status || 'Needs Pricing',
      ...(item.term_months ? { recurring: true, term_months: item.term_months } : {}),
    }
    if (!editingBOM) {
      setEditLines([...lineItems.map(l => ({ ...l })), newLine])
      setEditSections(sections.map(s => ({ ...s, labor_items: s.labor_items || [] })))
      setEditingBOM(true)
    } else {
      setEditLines(prev => [...prev, newLine])
    }
  }

  const openRFQModal = () => {
    const candidates = selectedForPO.size > 0
      ? lineItems.filter(l => selectedForPO.has(l.id) && l.vendor)
      : lineItems.filter(l => l.pricing_status === 'Needs Pricing' && l.vendor)
    if (candidates.length === 0) {
      alert(selectedForPO.size > 0 ? 'Checked items have no vendor assigned.' : 'No items need pricing or no vendors assigned.')
      return
    }
    const byVendor = candidates.reduce((acc, item) => {
      const vendor = item.vendor || 'Unknown Vendor'
      if (!acc.has(vendor)) acc.set(vendor, [])
      acc.get(vendor).push(item)
      return acc
    }, new Map())
    const initData = {}
    byVendor.forEach((_, v) => {
      const found = vendors.find(vr => vr.vendor_name === v)
      initData[v] = { email: found?.contact_email || '', contactName: found?.contact_name || '', attachExcel: false }
    })
    setRfqItems(candidates)
    setRfqVendorData(initData)
    setShowRFQModal(true)
  }

  const sendAllRFQs = async () => {
    setSendingRFQs(true)
    const candidates = selectedForPO.size > 0
      ? lineItems.filter(l => selectedForPO.has(l.id) && l.vendor)
      : lineItems.filter(l => l.pricing_status === 'Needs Pricing' && l.vendor)
    const byVendor = candidates.reduce((acc, item) => {
      const vendor = item.vendor || 'Unknown Vendor'
      if (!acc.has(vendor)) acc.set(vendor, [])
      acc.get(vendor).push(item)
      return acc
    }, new Map())

    const { data: vendorRecords } = await supabase
      .from('vendors')
      .select('vendor_name, pricing_valid_days')
      .eq('org_id', proposal?.org_id)

    const vendorExpiryMap = {}
    ;(vendorRecords || []).forEach(v => { vendorExpiryMap[v.vendor_name] = v.pricing_valid_days || 30 })

    for (const [vendorName, items] of byVendor.entries()) {
      const vendorInfo = rfqVendorData[vendorName]
      if (!vendorInfo?.email) continue

      const expiryDays = vendorExpiryMap[vendorName] || 30
      const expiresAt = new Date()
      expiresAt.setDate(expiresAt.getDate() + expiryDays)
      const expiresAtStr = expiresAt.toISOString().split('T')[0]

      // Create rfq_requests row and get token
      const { data: rfqRequest } = await supabase
        .from('rfq_requests')
        .insert({
          proposal_id: proposal.id,
          org_id: proposal.org_id,
          vendor_name: vendorName,
          vendor_email: vendorInfo.email,
          line_item_ids: items.map(i => i.id),
          expires_at: expiresAt.toISOString(),
          status: 'pending'
        })
        .select('id, token')
        .single()

      const responseLink = rfqRequest?.token
        ? `https://app.goforgept.com/rfq-response/${rfqRequest.token}`
        : null

      // Update bom_line_items with rfq_request_id
      if (rfqRequest?.id) {
        for (const item of items) {
          await supabase.from('bom_line_items').update({
            rfq_expires_at: expiresAtStr,
            rfq_request_id: rfqRequest.id
          }).eq('id', item.id)
        }
      }

      let excelBase64 = null
      if (vendorInfo.attachExcel) {
        const XLSX = await import('xlsx')
        const wsData = [
          ['Item Name', 'Manufacturer', 'Part #', 'Qty', 'Unit', 'Your Price (fill in)'],
          ...items.map(i => [i.item_name, i.manufacturer || '', i.part_number_sku || '', i.quantity, i.unit || 'ea', ''])
        ]
        const ws = XLSX.utils.aoa_to_sheet(wsData)
        const wb = XLSX.utils.book_new()
        XLSX.utils.book_append_sheet(wb, ws, 'RFQ')
        const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'base64' })
        excelBase64 = wbout
      }

      try {
        const { data: sessionData } = await supabase.auth.getSession()
        const token = sessionData?.session?.access_token
        if (!token) throw new Error('No auth session — please refresh and try again.')

        const res = await fetch('https://qxypaepvmtmkhbssedki.supabase.co/functions/v1/send-rfq', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({
            lineItemIds: items.map(i => i.id),
            items: items.map(i => ({
              itemName: i.item_name,
              manufacturer: i.manufacturer || '',
              partNumber: i.part_number_sku || '',
              quantity: i.quantity,
              unit: i.unit || 'ea'
            })),
            vendorEmail: vendorInfo.email,
            vendorName,
            vendorContactName: vendorInfo.contactName || '',
            proposalName: proposal.proposal_name,
            repName: proposal.rep_name,
            repEmail: proposal.rep_email,
            company: profile?.company_name || proposal.company,
            excelBase64,
            expiresAt: expiresAtStr,
            responseLink
          })
        })
        if (!res.ok) {
          const body = await res.text()
          throw new Error(`Send failed (${res.status}): ${body}`)
        }

        // Send to competing vendors (same items, separate rfq_requests rows)
        for (const cv of (vendorInfo.competing || [])) {
          if (!cv.email) continue
          const { data: cvRequest } = await supabase
            .from('rfq_requests')
            .insert({
              proposal_id: proposal.id,
              org_id: proposal.org_id,
              vendor_name: cv.name || cv.email,
              vendor_email: cv.email,
              line_item_ids: items.map(i => i.id),
              expires_at: expiresAt.toISOString(),
              status: 'pending'
            })
            .select('id, token')
            .single()

          const cvLink = cvRequest?.token
            ? `https://app.goforgept.com/rfq-response/${cvRequest.token}`
            : null

          const cvRes = await fetch('https://qxypaepvmtmkhbssedki.supabase.co/functions/v1/send-rfq', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
            body: JSON.stringify({
              lineItemIds: [],
              items: items.map(i => ({
                itemName: i.item_name,
                manufacturer: i.manufacturer || '',
                partNumber: i.part_number_sku || '',
                quantity: i.quantity,
                unit: i.unit || 'ea'
              })),
              vendorEmail: cv.email,
              vendorName: cv.name || cv.email,
              proposalName: proposal.proposal_name,
              repName: proposal.rep_name,
              repEmail: proposal.rep_email,
              company: profile?.company_name || proposal.company,
              excelBase64,
              expiresAt: expiresAtStr,
              responseLink: cvLink,
              skipVendorCheck: true,
            })
          })
          if (!cvRes.ok) {
            const body = await cvRes.text()
            console.warn(`Competing vendor send failed for ${cv.email}:`, body)
          }
        }
      } catch (err) {
        console.error(`RFQ error for ${vendorName}:`, err)
        await fetchLineItems()
        await fetchRFQRequests()
        setSendingRFQs(false)
        alert(`Failed to send RFQ to ${vendorName}: ${err.message}`)
        return
      }
    }

    await fetchLineItems()
    await fetchRFQRequests()
    setShowRFQModal(false)
    setSendingRFQs(false)
    alert('RFQs sent successfully.')
  }

  const hexToRgb = (hex) => {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
    return result ? [
      parseInt(result[1], 16),
      parseInt(result[2], 16),
      parseInt(result[3], 16)
    ] : [15, 28, 46]
  }

  const markAsSent = async () => {
    const sentAt = new Date().toISOString()
    await supabase.from('proposals').update({ status: 'Sent', sent_at: sentAt }).eq('id', id)
    setProposal(prev => ({ ...prev, status: 'Sent', sent_at: sentAt }))
    setShowSentPrompt(false)
  }

  const downloadPDF = async () => {
    if (proposal?.status === 'Draft') setShowSentPrompt(true)
    const doc = await generatePDFDoc()
    await savePdf(doc, `${proposal?.proposal_name || 'Proposal'}.pdf`)
  }

  const previewPDF = async () => {
    setPdfPreviewGenerating(true)
    try {
      const doc = await generatePDFDoc()
      const blob = doc.output('blob')
      const url = URL.createObjectURL(blob)
      const win = window.open(url, '_blank')
      // Revoke after a short delay to let the new tab load
      setTimeout(() => URL.revokeObjectURL(url), 10000)
      if (!win) {
        // Fallback: browser blocked popup — fall back to inline modal
        setPdfPreviewUrl(url)
      }
    } finally {
      setPdfPreviewGenerating(false)
    }
  }

  const closePdfPreview = () => {
    if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl)
    setPdfPreviewUrl(null)
  }

  const downloadBundle = async () => {
    if (proposal?.status === 'Draft') setShowSentPrompt(true)
    const { PDFDocument } = await import('pdf-lib')
    const { generateShopDrawingsPdf } = await import('../components/drawing/DrawingExport')

    const sheetIds = drawingSheets.map(s => s.id)
    const [{ data: placementsData }, { data: cableRunsData }, { data: verticalRisesData }, { data: orgTitleBlock }] = await Promise.all([
      supabase.from('drawing_placements').select('*, global_products(id, name, part_number, manufacturer, category, specs)').in('drawing_sheet_id', sheetIds).order('created_at', { ascending: true }),
      supabase.from('cable_runs').select('*').in('drawing_sheet_id', sheetIds),
      supabase.from('vertical_rises').select('*').eq('proposal_id', id),
      supabase.from('organizations').select('title_block_engineer, title_block_license, title_block_scale').eq('id', proposal?.org_id).single(),
    ])

    const orgProfile = {
      company_name: profile?.company_name,
      logo_url: resolvedLogoUrl || profile?.logo_url,
      primary_color: profile?.primary_color,
      organizations: orgTitleBlock,
    }

    // Generate both PDFs in parallel
    const [proposalDoc, shopPDF] = await Promise.all([
      generatePDFDoc(),
      generateShopDrawingsPdf({ sheets: drawingSheets, placements: placementsData || [], cableRuns: cableRunsData || [], verticalRises: verticalRisesData || [], orgProfile, proposal, exportFOV: true }),
    ])

    const proposalBytes = proposalDoc.output('arraybuffer')
    const shopBytes = shopPDF.output('arraybuffer')

    // Merge with pdf-lib
    const merged = await PDFDocument.create()
    const propDoc = await PDFDocument.load(proposalBytes)
    const drwDoc = await PDFDocument.load(shopBytes)
    const propPages = await merged.copyPages(propDoc, propDoc.getPageIndices())
    propPages.forEach(p => merged.addPage(p))
    const drwPages = await merged.copyPages(drwDoc, drwDoc.getPageIndices())
    drwPages.forEach(p => merged.addPage(p))

    const mergedBytes = await merged.save()
    await nativeDownload(`${proposal?.proposal_name || 'Bundle'} - Full Bundle.pdf`, mergedBytes, 'application/pdf')
  }

  const downloadInstallerPDF = async () => {
    const doc = await generatePDFDoc({ forceHidePricing: true })
    await savePdf(doc, `${proposal?.proposal_name || 'Proposal'} - Installer Copy.pdf`)
  }

  const downloadSignedCopy = async () => {
    const doc = await generatePDFDoc()
    const pageWidth = doc.internal.pageSize.getWidth()
    const pageHeight = doc.internal.pageSize.getHeight()
    const primaryRgb = hexToRgb(profile?.primary_color || '#0F1C2E')
    const name = proposal?.signature_name || ''
    const timestamp = proposal?.signature_at || new Date().toISOString()

    doc.addPage()
    doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
    doc.rect(0, 0, pageWidth, 8, 'F')
    doc.setFontSize(16); doc.setFont('helvetica', 'bold'); doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
    doc.text('Electronic Signature Confirmation', 14, 28)
    doc.setFontSize(10); doc.setFont('helvetica', 'normal'); doc.setTextColor(60, 60, 60)
    doc.text(`Proposal: ${proposal?.proposal_name || ''}`, 14, 42)
    doc.text(`Client: ${proposal?.client_name || ''} — ${proposal?.company || ''}`, 14, 50)
    doc.text(`Email: ${proposal?.client_email || ''}`, 14, 58)
    doc.setFontSize(10); doc.setFont('helvetica', 'bold'); doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
    doc.text('Signature Details', 14, 74)
    doc.setDrawColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
    doc.line(14, 76, pageWidth - 14, 76)
    doc.setFontSize(10); doc.setFont('helvetica', 'normal'); doc.setTextColor(60, 60, 60)
    doc.text(`Signed by: ${name}`, 14, 86)
    doc.text(`Date & Time: ${new Date(timestamp).toLocaleString()}`, 14, 94)
    doc.setFillColor(248, 249, 250); doc.rect(14, 114, pageWidth - 28, 36, 'F')
    doc.setDrawColor(220, 220, 220); doc.rect(14, 114, pageWidth - 28, 36, 'S')
    doc.setFontSize(22); doc.setFont('helvetica', 'italic'); doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
    doc.text(name, 24, 137)
    doc.setFontSize(8); doc.setFont('helvetica', 'normal'); doc.setTextColor(150, 150, 150)
    doc.text(`Electronic signature recorded ${new Date(timestamp).toLocaleString()}`, 14, 158)
    doc.text('This electronic signature is legally binding and equivalent to a handwritten signature.', 14, 165)
    doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
    doc.rect(0, pageHeight - 12, pageWidth, 12, 'F')
    doc.setFontSize(8); doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'normal')
    doc.text(`${profile?.company_name || 'ForgePt.'} · Signed Proposal · Confidential`, pageWidth / 2, pageHeight - 4, { align: 'center' })

    await savePdf(doc, `Signed-${proposal?.proposal_name || 'Proposal'}.pdf`)
  }

  const downloadDOCX = async ({ forceHidePricing = false } = {}) => {
    if (proposal?.status === 'Draft') setShowSentPrompt(true)

    const [{ data: freshProposal }, { data: freshDocxOrg }] = await Promise.all([
      supabase.from('proposals').select('hide_material_prices, hide_labor_breakdown, lump_sum_labor, lump_sum_pricing, show_compliance, show_warranty, warranty_text, warranty_template_id, show_terms, terms_text, tc_font_size, tax_rate, tax_exempt, scope_of_work, labor_items, proposal_name').eq('id', id).single(),
      supabase.from('organizations').select('warranty_templates').eq('id', profile?.org_id).single(),
    ])
    let p = freshProposal ? { ...proposal, ...freshProposal } : proposal
    if (forceHidePricing) p = { ...p, hide_material_prices: true, lump_sum_pricing: true, hide_labor_breakdown: true }

    const primaryColor = (profile?.primary_color || '#0F1C2E').replace('#', '')

    const border = { style: BorderStyle.SINGLE, size: 1, color: 'CCCCCC' }
    const borders = { top: border, bottom: border, left: border, right: border }
    const isLumpSum = p?.hide_material_prices || p?.lump_sum_pricing
    const showDocxCompliance = features.complianceFields && !!p?.show_compliance
    const complianceWidths = showDocxCompliance ? [1000, 900, 1000] : []
    const complianceHeaders = showDocxCompliance ? ['Lead Time', 'COO', 'Berry'] : []
    const colWidths = isLumpSum ? [4200, 1400, 1200, ...complianceWidths] : [2800, 1400, 800, 1000, 1000, ...complianceWidths]
    const headers = isLumpSum ? ['Item', 'Part #', 'Qty', ...complianceHeaders] : ['Item', 'Part #', 'Qty', 'Unit Price', 'Total', ...complianceHeaders]

    const headerRow = new TableRow({
      children: headers.map((h, i) =>
        new TableCell({
          borders,
          width: { size: colWidths[i], type: WidthType.DXA },
          shading: { fill: primaryColor, type: ShadingType.CLEAR },
          margins: { top: 80, bottom: 80, left: 120, right: 120 },
          children: [new Paragraph({
            children: [new TextRun({ text: h, bold: true, color: 'FFFFFF', size: 18 })]
          })]
        })
      )
    })

    const docxComplianceVals = (item) => showDocxCompliance
      ? [item.lead_time || '—', item.country_of_origin || '—', item.berry_compliance || '—']
      : []
    const itemRows = lineItems.map(item =>
      new TableRow({
        children: (isLumpSum
          ? [item.item_name, item.part_number_sku || '—', String(item.quantity || 0), ...docxComplianceVals(item)]
          : [
              item.item_name,
              item.part_number_sku || '—',
              String(item.quantity || 0),
              `$${(item.customer_price_unit || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
              `$${(item.customer_price_total || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
              ...docxComplianceVals(item)
            ]
        ).map((val, i) =>
          new TableCell({
            borders,
            width: { size: colWidths[i], type: WidthType.DXA },
            margins: { top: 80, bottom: 80, left: 120, right: 120 },
            children: [new Paragraph({
              children: [new TextRun({ text: val, size: 18 })]
            })]
          })
        )
      })
    )

    const matTotal = lineItems.reduce((sum, i) => sum + (i.customer_price_total || 0), 0)
    const totalRow = new TableRow({
      children: [
        new TableCell({
          borders, columnSpan: isLumpSum ? 2 : 4,
          margins: { top: 80, bottom: 80, left: 120, right: 120 },
          shading: { fill: primaryColor, type: ShadingType.CLEAR },
          children: [new Paragraph({
            alignment: AlignmentType.RIGHT,
            children: [new TextRun({ text: 'Total', bold: true, color: 'FFFFFF', size: 18 })]
          })]
        }),
        new TableCell({
          borders, width: { size: isLumpSum ? 1200 : 1000, type: WidthType.DXA },
          margins: { top: 80, bottom: 80, left: 120, right: 120 },
          shading: { fill: primaryColor, type: ShadingType.CLEAR },
          children: [new Paragraph({
            children: [new TextRun({
              text: `$${matTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
              bold: true, color: 'FFFFFF', size: 18
            })]
          })]
        })
      ]
    })

    const docxTaxRate = (!p?.tax_exempt && p?.tax_rate) ? parseFloat(p.tax_rate) : 0
    const docxTaxAmt = Math.round(matTotal * (docxTaxRate / 100) * 100) / 100
    const docxShippingFee = parseFloat(p?.shipping_fee) || 0
    const docxSectionShipping = sections.reduce((sum, s) => sum + (parseFloat(s.shipping_fee) || 0), 0)
    const docxTotalShipping = docxShippingFee + docxSectionShipping

    const docxCsl = [profile?.bill_to_city, profile?.bill_to_state, profile?.bill_to_zip].filter(Boolean).join(', ')
    const children = [
      new Paragraph({ children: [new TextRun({ text: profile?.company_name || proposal?.company || 'ForgePt.', bold: true, size: 36, color: primaryColor })] }),
      ...(profile?.bill_to_address ? [new Paragraph({ children: [new TextRun({ text: profile.bill_to_address, size: 18, color: '888888' })] })] : []),
      ...(docxCsl ? [new Paragraph({ children: [new TextRun({ text: docxCsl, size: 18, color: '888888' })] })] : []),
      ...(profile?.license_number ? [new Paragraph({ children: [new TextRun({ text: `Lic #: ${profile.license_number}`, size: 18, color: '888888' })] })] : []),
      new Paragraph({ children: [new TextRun({ text: '' })] }),
      new Paragraph({ children: [new TextRun({ text: proposal?.proposal_name || 'Proposal', bold: true, size: 48 })] }),
      new Paragraph({ children: [new TextRun({ text: `Prepared for: ${proposal?.company || ''} — ${proposal?.client_name || ''}`, size: 20, color: '666666' })] }),
      ...(clientAddress ? [new Paragraph({ children: [new TextRun({ text: `Address: ${clientAddress}`, size: 20, color: '666666' })] })] : []),
      new Paragraph({ children: [new TextRun({ text: `Email: ${proposal?.client_email || ''}`, size: 20, color: '666666' })] }),
      new Paragraph({ children: [new TextRun({ text: `Date: ${new Date().toLocaleDateString()}`, size: 20, color: '666666' })] }),
      ...(proposal?.quote_number ? [new Paragraph({ children: [new TextRun({ text: `Quote #: ${proposal.quote_number}`, size: 20, color: '666666' })] })] : []),
      ...(proposal?.contract_number ? [new Paragraph({ children: [new TextRun({ text: `Contract #: ${proposal.contract_number}`, size: 20, color: '666666' })] })] : []),
      ...(proposal?.rep_name ? [new Paragraph({ children: [new TextRun({ text: `Rep: ${proposal.rep_name}`, size: 18, color: '888888' })] })] : []),
      ...(proposal?.rep_title ? [new Paragraph({ children: [new TextRun({ text: proposal.rep_title, size: 18, color: '888888' })] })] : []),
      ...(proposal?.rep_email ? [new Paragraph({ children: [new TextRun({ text: proposal.rep_email, size: 18, color: '888888' })] })] : []),
      ...(proposal?.rep_phone ? [new Paragraph({ children: [new TextRun({ text: proposal.rep_phone, size: 18, color: '888888' })] })] : []),
      new Paragraph({ children: [new TextRun({ text: '' })] }),
    ]

    if (profile?.about_us) {
      children.push(
        new Paragraph({ children: [new TextRun({ text: 'About Us', bold: true, size: 28, color: primaryColor })] }),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        ...profile.about_us.split('\n').map(line =>
          new Paragraph({ children: [new TextRun({ text: line, size: 20 })] })
        ),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
      )
    }

    if (p?.scope_of_work) {
      children.push(
        new Paragraph({ children: [new TextRun({ text: 'Scope of Work', bold: true, size: 28, color: primaryColor })] }),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        ...proposal.scope_of_work.replace(/^\*\*Scope of Work\*\*\s*/i, '').replace(/\*\*(.*?)\*\*/g, '$1').trim().split('\n').map(line =>
          new Paragraph({ children: [new TextRun({ text: line, size: 20 })] })
        ),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
      )
    }

    const docxLaborItems = p?.labor_items || []
    const docxMatTotal = lineItems.reduce((sum, i) => sum + (i.customer_price_total || 0), 0)

    if (lineItems.length > 0) {
      const hasDocxLabor = (p?.labor_items || []).some(l => l.role)
      children.push(
        new Paragraph({ children: [new TextRun({ text: 'Materials & Pricing', bold: true, size: 28, color: primaryColor })] }),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
      )

      if (sections.length > 0) {
        // Unsectioned items
        const unsectioned = lineItems.filter(l => !l.section_id)
        if (unsectioned.length > 0) {
          children.push(
            new Paragraph({ children: [new TextRun({ text: 'General', bold: true, size: 22, color: primaryColor })] }),
            new Table({
              width: { size: isLumpSum ? 6800 : 9800, type: WidthType.DXA }, columnWidths: colWidths,
              rows: [headerRow, ...unsectioned.map(item =>
                new TableRow({
                  children: (isLumpSum
                    ? [item.item_name, item.part_number_sku || '—', String(item.quantity || 0)]
                    : [item.item_name, item.part_number_sku || '—', String(item.quantity || 0), `$${(item.customer_price_unit || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`, `$${(item.customer_price_total || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`]
                  ).map((val, i) => new TableCell({ borders, width: { size: colWidths[i], type: WidthType.DXA }, margins: { top: 80, bottom: 80, left: 120, right: 120 }, children: [new Paragraph({ children: [new TextRun({ text: val, size: 18 })] })] }))
                })
              )]
            }),
            new Paragraph({ children: [new TextRun({ text: '' })] }),
          )
        }

        const renderDocxSection = (section) => {
          const secItems = lineItems.filter(l => l.section_id === section.id)
          const secLabor = section.include_labor ? (section.labor_items || []).filter(l => l.role) : []
          if (secItems.length === 0 && secLabor.length === 0) return
          const secMatTotal = secItems.reduce((s, i) => s + (i.customer_price_total || 0), 0)
          const secLaborTotal = secLabor.reduce((s, l) => s + (parseFloat(l.customer_price) || 0), 0)
          const secTotal = secMatTotal + secLaborTotal
          const secHeaderRow = new TableRow({
            children: [new TableCell({
              columnSpan: isLumpSum ? 3 : 5,
              borders, width: { size: isLumpSum ? 6800 : 9800, type: WidthType.DXA },
              shading: { fill: primaryColor, type: ShadingType.CLEAR },
              margins: { top: 80, bottom: 80, left: 120, right: 120 },
              children: [new Paragraph({ children: [new TextRun({ text: section.name || 'Untitled Section', bold: true, color: 'FFFFFF', size: 20 })] })]
            })]
          })
          const secItemRows = secItems.map(item =>
            new TableRow({
              children: (isLumpSum
                ? [item.item_name, item.part_number_sku || '—', String(item.quantity || 0)]
                : [item.item_name, item.part_number_sku || '—', String(item.quantity || 0), `$${(item.customer_price_unit || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`, `$${(item.customer_price_total || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`]
              ).map((val, i) => new TableCell({ borders, width: { size: colWidths[i], type: WidthType.DXA }, margins: { top: 80, bottom: 80, left: 120, right: 120 }, children: [new Paragraph({ children: [new TextRun({ text: val, size: 18 })] })] }))
            })
          )
          children.push(
            new Table({ width: { size: isLumpSum ? 6800 : 9800, type: WidthType.DXA }, columnWidths: colWidths, rows: [secHeaderRow, headerRow, ...secItemRows] }),
            new Paragraph({ children: [new TextRun({ text: '' })] }),
          )
          if (secLabor.length > 0 && !p?.lump_sum_labor) {
            const lb = { style: BorderStyle.SINGLE, size: 1, color: 'CCCCCC' }
            const lbs = { top: lb, bottom: lb, left: lb, right: lb }
            const hideLabor = p?.hide_labor_breakdown
            const slcw = hideLabor ? [4800, 1200, 1200] : [3000, 1200, 1200, 2400]
            const slHeaders = hideLabor ? ['Role', 'Qty', 'Unit'] : ['Role', 'Qty', 'Unit', 'Total Labor']
            const slHeaderRow = new TableRow({
              children: slHeaders.map((h, i) => new TableCell({ borders: lbs, width: { size: slcw[i], type: WidthType.DXA }, shading: { fill: primaryColor, type: ShadingType.CLEAR }, margins: { top: 80, bottom: 80, left: 120, right: 120 }, children: [new Paragraph({ children: [new TextRun({ text: h, bold: true, color: 'FFFFFF', size: 18 })] })] }))
            })
            const slRows = secLabor.map(l => new TableRow({
              children: (hideLabor ? [l.role, String(l.quantity || ''), l.unit || 'hr'] : [l.role, String(l.quantity || ''), l.unit || 'hr', `$${(parseFloat(l.customer_price) || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`])
                .map((val, i) => new TableCell({ borders: lbs, width: { size: slcw[i], type: WidthType.DXA }, margins: { top: 80, bottom: 80, left: 120, right: 120 }, children: [new Paragraph({ children: [new TextRun({ text: val, size: 18 })] })] }))
            }))
            children.push(
              new Paragraph({ children: [new TextRun({ text: 'Section Labor', bold: true, size: 18, color: '666666' })] }),
              new Table({ width: { size: 7800, type: WidthType.DXA }, columnWidths: slcw, rows: [slHeaderRow, ...slRows] }),
              new Paragraph({ children: [new TextRun({ text: '' })] }),
            )
          }
          if (!isLumpSum) {
            const displaySecTotal = p?.lump_sum_labor ? secMatTotal : secTotal
            children.push(
              new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: `${section.name || 'Section'} Total: $${displaySecTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, bold: true, size: 18, color: primaryColor })] }),
              new Paragraph({ children: [new TextRun({ text: '' })] }),
            )
          }
        }

        if (proposalLocations.length > 0) {
          for (const loc of proposalLocations) {
            const locSections = sections.filter(s => s.proposal_location_id === loc.id)
            if (locSections.length === 0) continue
            const locMat = locSections.reduce((sum, s) => sum + lineItems.filter(l => l.section_id === s.id).reduce((ss, l) => ss + (l.customer_price_total || 0), 0), 0)
            const locLab = locSections.reduce((sum, s) => sum + (s.include_labor ? (s.labor_items || []).reduce((ss, l) => ss + (parseFloat(l.customer_price) || 0), 0) : 0), 0)
            const locTotal = locMat + locLab
            const locAddrLine = [loc.address, loc.city, loc.state].filter(Boolean).join(', ')
            children.push(
              new Paragraph({ children: [new TextRun({ text: loc.name || 'Unnamed Location', bold: true, size: 26, color: primaryColor })] }),
              ...(locAddrLine ? [new Paragraph({ children: [new TextRun({ text: locAddrLine, size: 18, color: '666666' })] })] : []),
              new Paragraph({ children: [new TextRun({ text: '' })] }),
            )
            for (const section of locSections) renderDocxSection(section)
            if (!isLumpSum) {
              children.push(
                new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: `${loc.name || 'Location'} Total: $${locTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, bold: true, size: 20, color: primaryColor })] }),
                new Paragraph({ children: [new TextRun({ text: '' })] }),
              )
            }
          }
          for (const section of sections.filter(s => !s.proposal_location_id)) renderDocxSection(section)
        } else {
          for (const section of sections) renderDocxSection(section)
        }

      } else {
        // No sections — original flat table
        children.push(
          new Table({ width: { size: isLumpSum ? 6800 : 9800, type: WidthType.DXA }, columnWidths: colWidths, rows: isLumpSum ? [headerRow, ...itemRows] : [headerRow, ...itemRows, totalRow] }),
          new Paragraph({ children: [new TextRun({ text: '' })] }),
        )
      }
    }

    const docxAllLaborForLumpSum = docxLaborItems.reduce((sum, l) => sum + (parseFloat(l.customer_price) || 0), 0) + sections.reduce((sum, s) => sum + (s.include_labor ? (s.labor_items || []).reduce((ss, l) => ss + (parseFloat(l.customer_price) || 0), 0) : 0), 0)
    const docxAllLaborHours = docxLaborItems.filter(l => l.role).reduce((s, l) => s + (parseFloat(l.quantity) || 0), 0) + sections.reduce((s, sec) => s + (sec.include_labor ? (sec.labor_items || []).filter(l => l.role).reduce((ss, l) => ss + (parseFloat(l.quantity) || 0), 0) : 0), 0)

    if (p?.lump_sum_labor && docxAllLaborForLumpSum > 0) {
      const lb = { style: BorderStyle.SINGLE, size: 1, color: 'CCCCCC' }
      const lbs = { top: lb, bottom: lb, left: lb, right: lb }
      const lcw = [4200, 1400, 2200]
      const hoursStr = docxAllLaborHours % 1 === 0 ? String(docxAllLaborHours) : docxAllLaborHours.toFixed(2)
      const lumpHeaderRow = new TableRow({
        children: ['Description', 'Quantity', 'Total'].map((h, i) => new TableCell({ borders: lbs, width: { size: lcw[i], type: WidthType.DXA }, shading: { fill: primaryColor, type: ShadingType.CLEAR }, margins: { top: 80, bottom: 80, left: 120, right: 120 }, children: [new Paragraph({ children: [new TextRun({ text: h, bold: true, color: 'FFFFFF', size: 18 })] })] }))
      })
      const lumpRow = new TableRow({
        children: ['Labor', '', `$${docxAllLaborForLumpSum.toLocaleString('en-US', { minimumFractionDigits: 2 })}`].map((val, i) => new TableCell({ borders: lbs, width: { size: lcw[i], type: WidthType.DXA }, margins: { top: 80, bottom: 80, left: 120, right: 120 }, children: [new Paragraph({ children: [new TextRun({ text: val, size: 18 })] })] }))
      })
      children.push(
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        new Paragraph({ children: [new TextRun({ text: 'Labor', bold: true, size: 28, color: primaryColor })] }),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        new Table({ width: { size: 7800, type: WidthType.DXA }, columnWidths: lcw, rows: [lumpHeaderRow, lumpRow] }),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
      )
    } else if (docxLaborItems.length > 0 && docxLaborItems.some(l => l.role)) {
      const lb = { style: BorderStyle.SINGLE, size: 1, color: 'CCCCCC' }
      const lbs = { top: lb, bottom: lb, left: lb, right: lb }

      const hideLabor = p?.hide_labor_breakdown
      const lHeaders = hideLabor ? ['Role', 'Qty', 'Unit'] : ['Role', 'Qty', 'Unit', 'Total Labor']
      const lcw = hideLabor ? [4800, 1200, 1200] : [3000, 1200, 1200, 2400]

      const lHeaderRow = new TableRow({
        children: lHeaders.map((h, i) =>
          new TableCell({
            borders: lbs, width: { size: lcw[i], type: WidthType.DXA },
            shading: { fill: primaryColor, type: ShadingType.CLEAR },
            margins: { top: 80, bottom: 80, left: 120, right: 120 },
            children: [new Paragraph({ children: [new TextRun({ text: h, bold: true, color: 'FFFFFF', size: 18 })] })]
          })
        )
      })

      const lRows = docxLaborItems.filter(l => l.role).map(l =>
        new TableRow({
          children: (hideLabor
            ? [l.role, String(l.quantity || ''), l.unit || 'hr']
            : [l.role, String(l.quantity || ''), l.unit || 'hr', `$${(parseFloat(l.customer_price) || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`]
          ).map((val, i) =>
            new TableCell({
              borders: lbs, width: { size: lcw[i], type: WidthType.DXA },
              margins: { top: 80, bottom: 80, left: 120, right: 120 },
              children: [new Paragraph({ children: [new TextRun({ text: val, size: 18 })] })]
            })
          )
        })
      )

      const laborTotal = docxLaborItems.filter(l => l.role).reduce((sum, l) => sum + (parseFloat(l.customer_price) || 0), 0)

      const lTotalRow = new TableRow({
        children: [
          new TableCell({
            borders: lbs, columnSpan: hideLabor ? 2 : 3,
            margins: { top: 80, bottom: 80, left: 120, right: 120 },
            shading: { fill: primaryColor, type: ShadingType.CLEAR },
            children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: 'Total Labor', bold: true, color: 'FFFFFF', size: 18 })] })]
          }),
          new TableCell({
            borders: lbs, width: { size: 2400, type: WidthType.DXA },
            margins: { top: 80, bottom: 80, left: 120, right: 120 },
            shading: { fill: primaryColor, type: ShadingType.CLEAR },
            children: [new Paragraph({ children: [new TextRun({ text: `$${laborTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, bold: true, color: 'FFFFFF', size: 18 })] })]
          })
        ]
      })

      children.push(
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        new Paragraph({ children: [new TextRun({ text: 'Labor', bold: true, size: 28, color: primaryColor })] }),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        new Table({ width: { size: 7800, type: WidthType.DXA }, columnWidths: lcw, rows: isLumpSum ? [lHeaderRow, ...lRows] : [lHeaderRow, ...lRows, lTotalRow] }),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
      )
    }

    // Unified summary — always shown to customers (hidden unit prices still get totals); only the Installer Copy has no pricing
    if (!forceHidePricing) {
      const docxAllLaborTotal = docxAllLaborForLumpSum
      const docxGrandTotal = docxMatTotal + docxAllLaborTotal + docxTaxAmt + docxTotalShipping
      children.push(
        new Paragraph({ children: [new TextRun({ text: `Materials Total: $${docxMatTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, size: 20, color: '444444' })] }),
        ...(docxAllLaborTotal > 0 ? [new Paragraph({ children: [new TextRun({ text: `Labor Total: $${docxAllLaborTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, size: 20, color: '444444' })] })] : []),
        ...(docxTaxRate > 0 ? [new Paragraph({ children: [new TextRun({ text: `Tax (${docxTaxRate}% on materials): $${docxTaxAmt.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, size: 20, color: '666666' })] })] : []),
        ...sections.filter(s => parseFloat(s.shipping_fee) > 0).map(s => new Paragraph({ children: [new TextRun({ text: `${s.shipping_description || `Shipping — ${s.name}`}: $${parseFloat(s.shipping_fee).toLocaleString('en-US', { minimumFractionDigits: 2 })}`, size: 20, color: '666666' })] })),
        ...(docxShippingFee > 0 ? [new Paragraph({ children: [new TextRun({ text: `${p?.shipping_description || 'Shipping & Handling'}: $${docxShippingFee.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, size: 20, color: '666666' })] })] : []),
        new Paragraph({ children: [new TextRun({ text: `Grand Total: $${docxGrandTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, bold: true, size: 28, color: primaryColor })] }),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
      )
    }

    // Signature appears before T&C and Warranty
    const sigLine = () => new Paragraph({
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'AAAAAA' } },
      children: [new TextRun({ text: ' ', size: 24 })]
    })

    children.push(
      new Paragraph({ children: [new TextRun({ text: '' })] }),
      new Paragraph({ children: [new TextRun({ text: '' })] }),
      new Paragraph({ children: [new TextRun({ text: 'Accepted and Agreed', bold: true, size: 28, color: primaryColor })] }),
      new Paragraph({ children: [new TextRun({ text: '' })] }),
      new Paragraph({ children: [new TextRun({ text: 'Client Signature', size: 18, color: '888888' })] }),
      sigLine(),
      new Paragraph({ children: [new TextRun({ text: '' })] }),
      new Paragraph({ children: [new TextRun({ text: 'Date', size: 18, color: '888888' })] }),
      sigLine(),
      new Paragraph({ children: [new TextRun({ text: '' })] }),
      new Paragraph({ children: [new TextRun({ text: 'Printed Name', size: 18, color: '888888' })] }),
      sigLine(),
      new Paragraph({ children: [new TextRun({ text: '' })] }),
      new Paragraph({ children: [new TextRun({ text: 'Title', size: 18, color: '888888' })] }),
      sigLine(),
    )

    const effectiveTerms = p?.show_terms !== false ? (p?.terms_text || profile?.terms_and_conditions) : null
    const docxTcHalfPts = (p?.tc_font_size || 9) * 2
    if (effectiveTerms) {
      children.push(
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        new Paragraph({ children: [new TextRun({ text: 'Terms and Conditions', bold: true, size: 28, color: primaryColor })] }),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        ...htmlToPlain(effectiveTerms).split('\n').map(line =>
          new Paragraph({ children: [new TextRun({ text: line, size: docxTcHalfPts, color: '444444' })] })
        )
      )
    }

    const docxWarrantyTemplates = freshDocxOrg?.warranty_templates || profile?.organizations?.warranty_templates || []
    const docxSelectedTemplate = docxWarrantyTemplates.find(t => t.id === p?.warranty_template_id)
    const effectiveWarranty = p?.show_warranty !== false ? (p?.warranty_text || docxSelectedTemplate?.text || null) : null
    if (effectiveWarranty) {
      children.push(
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        new Paragraph({ children: [new TextRun({ text: 'Warranty', bold: true, size: 28, color: primaryColor })] }),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        ...htmlToPlain(effectiveWarranty).split('\n').map(line =>
          new Paragraph({ children: [new TextRun({ text: line, size: docxTcHalfPts, color: '444444' })] })
        )
      )
    }

    for (const slaC of slaContracts) {
      const resolvedSLABody = (slaC.body || '')
        .replace(/\{\{companyName\}\}/g, profile?.company_name || proposal?.company || '')
        .replace(/\{\{clientName\}\}/g, proposal?.company || '')
        .replace(/\{\{proposalName\}\}/g, proposal?.proposal_name || '')
        .replace(/\{\{responseTime\}\}/g, slaC.response_time_hours ? `${slaC.response_time_hours} hours` : 'as scheduled')
        .replace(/\{\{billingFrequency\}\}/g, slaC.billing_frequency || 'Quarterly')
        .replace(/\{\{laborRate\}\}/g, `${slaC.labor_rate || 100}`)
        .replace(/\{\{emergencyRate\}\}/g, `${slaC.emergency_rate || 150}`)
        .replace(/\{\{tierName\}\}/g, slaC.tier_name || slaC.name || '')
        .replace(/\{\{maintenanceCalls\}\}/g, `${slaC.maintenance_calls_per_year || 0}`)
        .replace(/\{\{initialFee\}\}/g, `${slaC.initial_fee || 0}`)
        .replace(/\{\{recurringFee\}\}/g, `${slaC.recurring_fee || 0}`)
      children.push(
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        new Paragraph({ children: [new TextRun({ text: slaC.name || 'Service Level Agreement', bold: true, size: 28, color: primaryColor })] }),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        ...[
          slaC.response_time_hours ? `Response Time: ${slaC.response_time_hours} hours` : null,
          `Billing: ${slaC.billing_frequency || 'Quarterly'}`,
          `Standard Rate: $${slaC.labor_rate || 100}/hr`,
          slaC.emergency_rate ? `Emergency Rate: $${slaC.emergency_rate}/hr` : null,
          slaC.maintenance_calls_per_year > 0 ? `Included Maintenance Visits: ${slaC.maintenance_calls_per_year}/year` : null,
          slaC.recurring_fee > 0 ? `Recurring Fee: $${slaC.recurring_fee} (${slaC.billing_frequency || 'Quarterly'})` : null,
          slaC.start_date ? `Term: ${new Date(slaC.start_date).toLocaleDateString()} – ${slaC.end_date ? new Date(slaC.end_date).toLocaleDateString() : 'TBD'}` : null,
          slaC.auto_renew ? 'Auto-Renew: Yes' : null,
        ].filter(Boolean).map(t => new Paragraph({ children: [new TextRun({ text: t, size: 18 })] })),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        ...resolvedSLABody.split('\n').map(line => new Paragraph({ children: [new TextRun({ text: line, size: 18, color: '444444' })] })),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        new Paragraph({ children: [new TextRun({ text: 'Service Agreement Acceptance', bold: true, size: 22, color: primaryColor })] }),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        new Paragraph({ children: [new TextRun({ text: 'Client Signature', size: 18, color: '888888' })] }),
        sigLine(),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        new Paragraph({ children: [new TextRun({ text: 'Date', size: 18, color: '888888' })] }),
        sigLine(),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        new Paragraph({ children: [new TextRun({ text: 'Printed Name', size: 18, color: '888888' })] }),
        sigLine(),
      )
    }

    for (const monC of monitoringContracts) {
      const resolvedMonBody = (monC.body || '')
        .replace(/\{\{companyName\}\}/g, profile?.company_name || proposal?.company || '')
        .replace(/\{\{clientName\}\}/g, proposal?.company || '')
        .replace(/\{\{proposalName\}\}/g, proposal?.proposal_name || '')
        .replace(/\{\{monthlyFee\}\}/g, `${monC.monthly_fee || 49}`)
        .replace(/\{\{monitoredSystems\}\}/g, monC.monitored_systems || '')
        .replace(/\{\{billingFrequency\}\}/g, monC.billing_frequency || 'Monthly')
        .replace(/\{\{escalationContacts\}\}/g, `${monC.escalation_contacts || 2}`)
      children.push(
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        new Paragraph({ children: [new TextRun({ text: monC.name || 'Monitoring Contract', bold: true, size: 28, color: primaryColor })] }),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        ...[
          `Monthly Fee: $${monC.monthly_fee || 49}/mo`,
          `Billing: ${monC.billing_frequency || 'Monthly'}`,
          monC.monitored_systems ? `Monitored Systems: ${monC.monitored_systems}` : null,
          `Escalation Contacts: ${monC.escalation_contacts || 2}`,
          monC.start_date ? `Term: ${new Date(monC.start_date).toLocaleDateString()} – ${monC.end_date ? new Date(monC.end_date).toLocaleDateString() : 'TBD'}` : null,
          monC.auto_renew ? 'Auto-Renew: Yes' : null,
        ].filter(Boolean).map(t => new Paragraph({ children: [new TextRun({ text: t, size: 18 })] })),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        ...resolvedMonBody.split('\n').map(line => new Paragraph({ children: [new TextRun({ text: line, size: 18, color: '444444' })] })),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        new Paragraph({ children: [new TextRun({ text: 'Monitoring Contract Acceptance', bold: true, size: 22, color: primaryColor })] }),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        new Paragraph({ children: [new TextRun({ text: 'Client Signature', size: 18, color: '888888' })] }),
        sigLine(),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        new Paragraph({ children: [new TextRun({ text: 'Date', size: 18, color: '888888' })] }),
        sigLine(),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        new Paragraph({ children: [new TextRun({ text: 'Printed Name', size: 18, color: '888888' })] }),
        sigLine(),
      )
    }

    if (photos && photos.length > 0) {
      const { ImageRun } = await import('docx')
      children.push(
        new Paragraph({ children: [new TextRun({ text: '' })] }),
        new Paragraph({ children: [new TextRun({ text: 'Site Photos', bold: true, size: 28, color: primaryColor })] }),
        new Paragraph({ children: [new TextRun({ text: '' })] }),
      )
      for (const photo of photos) {
        try {
          const response = await fetch(photo.displayUrl || photo.url)
          const arrayBuffer = await response.arrayBuffer()
          children.push(
            new Paragraph({ children: [new ImageRun({ data: arrayBuffer, transformation: { width: 400, height: 250 }, type: 'jpg' })] })
          )
          if (photo.caption) {
            children.push(new Paragraph({ children: [new TextRun({ text: photo.caption, size: 16, color: '888888', italics: true })] }))
          }
          children.push(new Paragraph({ children: [new TextRun({ text: '' })] }))
        } catch (e) { console.error('DOCX photo error:', e) }
      }
    }

    const doc = new Document({
      sections: [{
        properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 } } },
        children
      }]
    })

    const buffer = await Packer.toBlob(doc)
    await nativeDownload(`${forceHidePricing ? `${proposal?.proposal_name || 'Proposal'} - Installer Copy` : (proposal?.proposal_name || 'Proposal')}.docx`, buffer, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
  }

  const downloadInstallerDOCX = async () => {
    await downloadDOCX({ forceHidePricing: true })
  }

  const generatePO = async () => {
    if (selectedForPO.size === 0) return
    setGeneratingPO(true)
    try {
      let finalPONumber = poNumber
      if (poAutoNumber) {
        const { data: org } = await supabase.from('organizations').select('po_counter').eq('id', profile.org_id).single()
        finalPONumber = `PO-${org.po_counter}`
        await supabase.from('organizations').update({ po_counter: org.po_counter + 1 }).eq('id', profile.org_id)
      }

      const selectedItems = lineItems.filter(l => selectedForPO.has(l.id))
      const vendorNames = [...new Set(selectedItems.map(i => i.vendor).filter(Boolean))].join(', ')
      const primaryRgb = hexToRgb(profile?.primary_color || '#0F1C2E')
      const doc = new jsPDF()
      const pageWidth = doc.internal.pageSize.getWidth()

      const isPoLarge = (profile?.organizations?.pdf_header_style || 'compact') === 'large'
      const poHdrH = isPoLarge ? 60 : 40
      const poLogoMaxW = isPoLarge ? 80 : 50
      const poLogoMaxH = isPoLarge ? 44 : 26
      doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
      doc.rect(0, 0, pageWidth, poHdrH, 'F')

      if (resolvedLogoUrl) {
        const img = new Image()
        img.src = resolvedLogoUrl
        await new Promise(resolve => { img.onload = resolve; img.onerror = resolve })
        const ratio = Math.min(poLogoMaxW / img.naturalWidth, poLogoMaxH / img.naturalHeight)
        const logoW = img.naturalWidth * ratio
        const logoH = img.naturalHeight * ratio
        const logoY = 8 + (poLogoMaxH - logoH) / 2
        doc.addImage(img, 'PNG', 14, logoY, logoW, logoH)
      } else {
        doc.setTextColor(255, 255, 255); doc.setFontSize(20); doc.setFont(pdfFont, 'bold')
        doc.text(profile?.company_name || 'ForgePt.', 14, poHdrH / 2 + 3)
      }

      doc.setTextColor(255, 255, 255); doc.setFontSize(16); doc.setFont(pdfFont, 'bold')
      doc.text('PURCHASE ORDER', pageWidth - 14, poHdrH / 2 - 4, { align: 'right' })
      doc.setFontSize(10); doc.setFont(pdfFont, 'normal')
      doc.text(finalPONumber, pageWidth - 14, poHdrH / 2 + 6, { align: 'right' })

      const billToLines = [profile?.company_name || '', profile?.bill_to_address || '', [profile?.bill_to_city, profile?.bill_to_state, profile?.bill_to_zip].filter(Boolean).join(', ')].filter(Boolean)
      const shipToLines = [profile?.company_name || '', profile?.ship_to_address || '', [profile?.ship_to_city, profile?.ship_to_state, profile?.ship_to_zip].filter(Boolean).join(', ')].filter(Boolean)

      doc.setTextColor(0, 0, 0); doc.setFontSize(10); doc.setFont(pdfFont, 'normal')
      doc.text(`Date: ${new Date().toLocaleDateString()}`, 14, poHdrH + 12)
      doc.text(`Project: ${proposal?.proposal_name || ''}`, 14, poHdrH + 20)

      const col1 = 14, col2 = pageWidth / 2 - 10, col3 = pageWidth / 2 + 30
      const poAddrY = poHdrH + 34
      doc.setFontSize(9); doc.setFont(pdfFont, 'bold'); doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
      doc.text('VENDOR', col1, poAddrY); doc.text('BILL TO', col2, poAddrY); doc.text('SHIP TO', col3, poAddrY)
      doc.setFont(pdfFont, 'normal'); doc.setTextColor(40, 40, 40); doc.setFontSize(9)
      doc.text(vendorNames || poVendorEmail || '—', col1, poAddrY + 7)
      billToLines.forEach((line, i) => doc.text(line, col2, poAddrY + 7 + i * 6))
      shipToLines.forEach((line, i) => doc.text(line, col3, poAddrY + 7 + i * 6))

      const tableStart = poAddrY + 7 + Math.max(billToLines.length, shipToLines.length) * 6 + 6
      doc.setDrawColor(220, 220, 220)
      doc.line(14, tableStart - 2, pageWidth - 14, tableStart - 2)

      autoTable(doc, {
        startY: tableStart,
        head: [['Item', 'Part #', 'Qty', 'Unit', 'Unit Cost', 'Total']],
        body: selectedItems.map(item => [item.item_name, item.part_number_sku || '—', item.quantity, item.unit || 'ea', `$${(item.your_cost_unit || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`, `$${((item.your_cost_unit || 0) * (item.quantity || 0)).toLocaleString('en-US', { minimumFractionDigits: 2 })}`]),
        foot: [['', '', '', '', 'Total', `$${selectedItems.reduce((sum, i) => sum + ((i.your_cost_unit || 0) * (i.quantity || 0)), 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`]],
        headStyles: { fillColor: primaryRgb, textColor: [255, 255, 255] },
        footStyles: { fillColor: primaryRgb, textColor: [255, 255, 255], fontStyle: 'bold' },
        alternateRowStyles: pdfStriped ? { fillColor: [245, 245, 245] } : { fillColor: [255, 255, 255] },
        styles: { fontSize: 9 }, showFoot: 'lastPage'
      })

      const totalAmount = selectedItems.reduce((sum, i) => sum + ((i.your_cost_unit || 0) * (i.quantity || 0)), 0)
      await supabase.from('purchase_orders').insert({ po_number: finalPONumber, proposal_id: id, org_id: profile.org_id, vendor_name: vendorNames || null, status: 'Sent', total_amount: totalAmount })
      for (const item of selectedItems) {
        await supabase.from('bom_line_items').update({ po_number: finalPONumber, po_status: 'PO Sent' }).eq('id', item.id)
      }

      await fetchLineItems()
      logActivity(`Purchase Order ${finalPONumber} generated — ${selectedItems.length} items`)
      await savePdf(doc, `${finalPONumber}.pdf`)
      setSelectedForPO(new Set())
      setShowPOModal(false)
    } catch (err) {
      alert('Error generating PO: ' + err.message)
    }
    setGeneratingPO(false)
  }

  const handleExcelUpload = async (e) => {
    const file = e.target.files[0]
    if (!file) return
    try {
      const data = await file.arrayBuffer()
      const workbook = XLSX.read(data, { cellText: false, cellDates: true, cellFormula: false })
      const sheet = workbook.Sheets[workbook.SheetNames[0]]
      const rows = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false })

      const clean = (val) => {
        if (val === null || val === undefined || val === '') return ''
        if (String(val).startsWith('=')) return ''
        return String(val).replace(/[$,%]/g, '').replace(/,/g, '').trim()
      }

      // Separate labor/fee rows from material rows
      const laborRows = []
      const filteredRows = rows.filter(r => {
        const itemType = String(r['ItemType'] || r['Item type'] || r['Type'] || '').trim().toLowerCase()
        if (itemType === 'labor' || itemType === 'fee' || itemType === 'service') {
          laborRows.push(r)
          return false
        }
        return r['Item Name'] || r['item_name'] || r['Part Number'] || r['Part #'] || r['part_number_sku'] || r['ShortDescription'] || r['Model or Labor/Fee Name']
      })

      // Map labor/fee rows into the proposal labor_items format
      if (laborRows.length > 0) {
        const newLaborItems = laborRows.map(r => {
          const itemType = String(r['ItemType'] || r['Item type'] || r['Type'] || '').trim().toLowerCase()
          const role = String(r['Model or Labor/Fee Name'] || r['Item Name'] || r['item_name'] || r['ShortDescription'] || '').trim()
          const qty = clean(r['AreaQty'] || r['Quantity'] || r['Qty'] || r['quantity'] || '1')
          const yourCost = clean(r['Cost'] || r['Your Cost'] || r['your_cost_unit'] || '')
          const sellPrice = clean(r['SellPrice'] || r['Customer Price'] || r['customer_price_unit'] || '')
          const unit = itemType === 'fee' ? 'ea' : 'hr'
          let markup = clean(r['Markup %'] || r['markup_percent'] || '') || '35'
          if (yourCost && sellPrice && parseFloat(yourCost) > 0) {
            markup = (((parseFloat(sellPrice) / parseFloat(yourCost)) - 1) * 100).toFixed(1)
          }
          const customerPrice = sellPrice || (yourCost && markup ? (parseFloat(yourCost) * (1 + parseFloat(markup) / 100) * (parseFloat(qty) || 1)).toFixed(2) : '0')
          return { role, quantity: qty || '1', unit, your_cost: yourCost, markup: parseFloat(markup) || 35, customer_price: parseFloat(customerPrice) || 0 }
        }).filter(l => l.role)
        if (offersLabor) setLaborItems(prev => [...prev.filter(l => l.role), ...newLaborItems])
      }

      // Manufacturers price off MSRP at the partner tier, not cost + markup. Match uploaded rows to the
      // catalog so a missing MSRP / category (category discounts) / not-discountable flag fills in.
      const tierPricing = orgType === 'manufacturer'
      const byPart = new Map(), byName = new Map()
      if (tierPricing) {
        const { data: products } = await supabase.from('products')
          .select('*').eq('org_id', profile.org_id).eq('active', true)
        ;(products || []).forEach(p => {
          if (p.part_number) byPart.set(p.part_number.trim().toLowerCase(), p)
          if (p.name) byName.set(p.name.trim().toLowerCase(), p)
        })
      }
      let tierPriced = 0

      const mapped = filteredRows.map(r => {
        let itemName = r['Item Name'] || r['item_name'] || r['ShortDescription'] || ''
        let partNum = clean(r['Part Number'] || r['Part #'] || r['part_number_sku'] || r['Model or Labor/Fee Name'] || '')
        const looksLikePartNumber = (s) => /^[A-Z0-9\-]{3,}$/i.test(String(s).trim()) && !String(s).includes(' ')
        if (looksLikePartNumber(itemName) && !looksLikePartNumber(partNum) && partNum) {
          const temp = itemName; itemName = partNum; partNum = temp
        }
        const yourCost = clean(r['Your Cost'] || r['Your Cost (Unit)'] || r['your_cost_unit'] || r['Cost'] || '')
        const rawCustomerPrice = clean(r['Customer Price'] || r['Customer Price (Unit)'] || r['customer_price_unit'] || r['SellPrice'] || (orgType === 'manufacturer' ? r['Dealer Price'] : '') || '')
        const qty = clean(r['Quantity'] || r['Qty'] || r['quantity'] || r['AreaQty'] || '1')
        const msrp = clean(r['MSRP'] || r['MSRP (Unit)'] || r['msrp_unit'] || r['msrp'] || r['List Price'] || r['List'] || '')
        const unit = String(r['Unit'] || r['unit'] || 'ea').trim().toLowerCase()
        const vendor = r['Vendor'] || r['vendor'] || r['Supplier'] || ''
        const manufacturer = String(r['Manufacturer'] || r['manufacturer'] || r['Mfr'] || r['Brand'] || '').trim() || null

        // Derive markup from cost + sell price if present; fall back to stored markup or 35%
        let markup = clean(r['Markup %'] || r['markup_percent'] || '')
        if (!markup && yourCost && rawCustomerPrice && parseFloat(yourCost) > 0) {
          markup = (((parseFloat(rawCustomerPrice) / parseFloat(yourCost)) - 1) * 100).toFixed(1)
        }
        markup = markup || '35'

        let finalCustomerPrice = rawCustomerPrice
        if ((!finalCustomerPrice || parseFloat(finalCustomerPrice) === 0) && yourCost && markup) {
          finalCustomerPrice = (parseFloat(yourCost) * (1 + parseFloat(markup) / 100)).toFixed(2)
        }
        let category = String(r['Category'] || r['category'] || '').trim()
        let lineCost = yourCost
        let lineMsrp = msrp && parseFloat(msrp) > 0 ? msrp : ''
        let status = yourCost ? 'Confirmed' : 'Needs Pricing'

        let subFields = {}
        if (tierPricing) {
          const prod = (partNum && byPart.get(partNum.trim().toLowerCase())) || byName.get(String(itemName).trim().toLowerCase())
          // Subscription SKU: recurring for the product's prepaid term
          const term = subscriptionTerm(prod)
          if (term) subFields = { recurring: true, term_months: term }
          if (!lineMsrp && parseFloat(prod?.msrp) > 0) lineMsrp = String(prod.msrp)
          if (!lineCost && parseFloat(prod?.your_cost) > 0) lineCost = String(prod.your_cost)
          if (!category && prod?.category) category = prod.category
          if (lineMsrp) {
            const pct = discountFor({ category, discountable: prod?.discountable }, activeTier, dealRegPoints)
            const price = Math.round(parseFloat(lineMsrp) * (1 - pct / 100) * 100) / 100
            const cost = parseFloat(lineCost) || 0
            finalCustomerPrice = price.toFixed(2)
            markup = cost > 0 ? ((price / cost - 1) * 100).toFixed(1) : '0'
            status = 'Confirmed'
            tierPriced++
          }
        }

        return {
          proposal_id: id, item_name: itemName, part_number_sku: partNum, quantity: qty || '1', unit: unit || 'ea',
          category, vendor, manufacturer,
          your_cost_unit: lineCost, msrp_unit: lineMsrp,
          markup_percent: markup, customer_price_unit: finalCustomerPrice,
          customer_price_total: finalCustomerPrice && qty ? (parseFloat(finalCustomerPrice) * parseFloat(qty)).toFixed(2) : '',
          pricing_status: status,
          ...subFields,
        }
      })

      if (tierPricing && tierPriced) {
        // Remember which tier priced this quote, same as adding from the catalog
        if (activeTier && !partnerPricing.pricing_tier_id) savePartnerPricing({ pricing_tier_id: activeTier.id })
        const noMsrp = mapped.length - tierPriced
        alert(`${tierPriced} item${tierPriced === 1 ? '' : 's'} priced at ${activeTier ? activeTier.name : 'MSRP'}${activeTier && dealRegPoints ? ` + ${dealRegPoints} pts registered deal` : ''}.`
          + (noMsrp ? ` ${noMsrp} had no MSRP (in the file or your catalog) and use cost + markup — check them.` : '')
          + ' Review, then Save.')
      }

      setEditLines(mapped)
      setEditSections(sections.map(s => ({ ...s, labor_items: s.labor_items || [] })))
      setTimeout(() => { setEditingBOM(true) }, 0)
    } catch (err) {
      console.error('Excel upload error:', err)
      alert('Could not read Excel file')
    } finally {
      e.target.value = '' // lets the same file be picked again
    }
  }

  // Export the saved BOM (materials + labor) as Excel or CSV. Columns match what Upload Excel reads,
  // so an exported file can be edited and uploaded back.
  const handleExportBom = async (format) => {
    const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : '' }
    const sectionName = Object.fromEntries(sections.map(s => [s.id, s.name]))
    const isMfr = orgType === 'manufacturer'
    const rows = lineItems.map(l => isMfr ? ({
      'Type': 'Material',
      'Section': sectionName[l.section_id] || '',
      'Item Name': l.item_name || '',
      'Part Number': l.part_number_sku || '',
      'Manufacturer': l.manufacturer || '',
      'Category': l.category || '',
      'Quantity': num(l.quantity),
      'Unit': l.unit || 'ea',
      'MSRP': num(l.msrp_unit),
      'Discount %': lineDiscount(l) ?? '',
      'Dealer Price': num(l.customer_price_unit),
      'Total': num(l.customer_price_total),
    }) : ({
      'Type': 'Material',
      'Section': sectionName[l.section_id] || '',
      'Item Name': l.item_name || '',
      'Part Number': l.part_number_sku || '',
      'Manufacturer': l.manufacturer || '',
      'Category': l.category || '',
      'Quantity': num(l.quantity),
      'Unit': l.unit || 'ea',
      'MSRP': num(l.msrp_unit),
      'Your Cost': num(l.your_cost_unit),
      'Markup %': num(l.markup_percent),
      'Customer Price': num(l.customer_price_unit),
      'Total': num(l.customer_price_total),
      'Vendor': l.vendor || '',
    }))
    if (offersLabor) {
      const laborRow = (lab, section) => ({
        'Type': lab.unit === 'ea' ? 'Fee' : 'Labor', 'Section': section, 'Item Name': lab.role,
        'Part Number': '', 'Manufacturer': '', 'Category': '',
        'Quantity': num(lab.quantity), 'Unit': lab.unit || 'hr', 'MSRP': '',
        'Your Cost': num(lab.your_cost), 'Markup %': num(lab.markup),
        'Customer Price': '', 'Total': num(lab.customer_price), 'Vendor': '',
      })
      laborItems.filter(l => l.role).forEach(l => rows.push(laborRow(l, '')))
      sections.forEach(s => (s.labor_items || []).filter(l => l.role).forEach(l => rows.push(laborRow(l, s.name))))
    }
    if (!rows.length) { alert('This BOM is empty.'); return }

    const ws = XLSX.utils.json_to_sheet(rows)
    ws['!cols'] = (isMfr ? [10, 16, 44, 18, 16, 16, 9, 6, 11, 11, 13, 12] : [10, 16, 44, 18, 16, 16, 9, 6, 11, 11, 9, 14, 12, 18]).map(wch => ({ wch }))
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'BOM')
    const base = [proposal?.quote_number, proposal?.proposal_name || 'BOM'].filter(Boolean).join(' ')
      .replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 80) || 'BOM'
    try {
      if (format === 'csv') {
        // BOM prefix so Excel opens accented characters correctly
        await nativeDownload(`${base} - BOM.csv`, new Blob(['﻿' + XLSX.utils.sheet_to_csv(ws)], { type: 'text/csv' }), 'text/csv')
      } else {
        const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' })
        await nativeDownload(`${base} - BOM.xlsx`, new Uint8Array(out), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      }
    } catch (err) {
      if (!/cancel/i.test(err?.message || '')) alert('Could not export the BOM: ' + (err?.message || err))
    }
  }

  const startEditing = () => {
    setEditLines(lineItems.map(l => ({ ...l })))
    setEditSections(sections.map(s => ({ ...s, labor_items: s.labor_items || [] })))
    setProposalLocations(proposalLocations.map(l => ({ ...l })))
    setEditingBOM(true)
  }

  const openTemplatePicker = async () => {
    if (!editingBOM) startEditing()
    setShowTemplatePicker(true)
    setTemplatePickerSearch('')
    setTemplatePickerSelected(null)
    setTemplatePickerLoading(true)
    const { data } = await supabase.from('templates')
      .select('id, name, description, industry, labor_items, scope_of_work')
      .eq('org_id', profile.org_id)
      .order('name')
    setTemplatePickerList(data || [])
    setTemplatePickerLoading(false)
  }

  const applyTemplate = async (template, mode) => {
    const [{ data: tmplLines }, { data: tmplSects }] = await Promise.all([
      supabase.from('template_line_items').select('*').eq('template_id', template.id).order('id'),
      supabase.from('template_sections').select('*').eq('template_id', template.id).order('sort_order'),
    ])

    const sectionIdMap = {}
    const baseOrder = mode === 'replace' ? 0 : editSections.length
    const newSections = (tmplSects || []).map((s, si) => {
      const tempId = `new_${Date.now()}_${si}`
      sectionIdMap[s.id] = tempId
      return {
        id: tempId,
        proposal_id: id,
        org_id: profile?.org_id,
        name: s.name,
        sort_order: baseOrder + (s.sort_order ?? si),
        include_labor: offersLabor ? s.include_labor : false,
        labor_items: offersLabor ? (s.labor_items || []) : [],
        isNew: true,
      }
    })

    const newLines = (tmplLines || []).map(l => ({
      item_name: l.item_name,
      part_number_sku: l.part_number_sku || '',
      quantity: String(l.quantity || 1),
      unit: l.unit || 'ea',
      category: l.category || '',
      vendor: l.vendor || '',
      your_cost_unit: l.your_cost_unit != null ? String(l.your_cost_unit) : '',
      markup_percent: l.markup_percent != null ? String(l.markup_percent) : String(parseFloat(profile?.default_markup_percent) || 35),
      customer_price_unit: l.customer_price_unit != null ? String(l.customer_price_unit) : '',
      section_id: l.section_id ? (sectionIdMap[l.section_id] || null) : null,
    }))

    const newLabor = offersLabor ? (template.labor_items || []) : []

    if (mode === 'replace') {
      setEditSections(newSections)
      setEditLines(newLines)
      setLaborItems(newLabor.length ? newLabor : [])
    } else {
      setEditSections(prev => [...prev, ...newSections])
      setEditLines(prev => [...prev, ...newLines])
      if (newLabor.length) setLaborItems(prev => [...prev, ...newLabor])
    }

    // Apply template SOW to the proposal if present
    if (template.scope_of_work) {
      const applySOW = mode === 'replace' || !proposal?.scope_of_work
      if (applySOW) {
        await supabase.from('proposals').update({ scope_of_work: template.scope_of_work }).eq('id', id)
        setProposal(prev => ({ ...prev, scope_of_work: template.scope_of_work }))
      }
    }

    setShowTemplatePicker(false)
    setTemplatePickerSelected(null)
  }

  const addSection = () => {
    const newSection = {
      id: `new_${Date.now()}`,
      proposal_id: id,
      org_id: profile?.org_id,
      name: '',
      sort_order: editSections.length,
      include_labor: false,
      labor_items: [],
      isNew: true,
    }
    setEditSections(prev => [...prev, newSection])
  }

  const updateSection = (sectionId, field, value) => {
    setEditSections(prev => prev.map(s => s.id === sectionId ? { ...s, [field]: value } : s))
  }

  const updateSectionFields = (sectionId, fields) => {
    setEditSections(prev => prev.map(s => s.id === sectionId ? { ...s, ...fields } : s))
  }

  const deleteSection = (sectionId) => {
    // Move all lines from this section to general (null section_id)
    setEditLines(prev => prev.map(l => l.section_id === sectionId ? { ...l, section_id: null } : l))
    setEditSections(prev => prev.filter(s => s.id !== sectionId))
  }

  const addProposalLocation = () => {
    setProposalLocations(prev => [...prev, {
      id: `new_${Date.now()}`,
      proposal_id: id,
      org_id: profile?.org_id,
      name: '',
      address: '',
      city: '',
      state: '',
      sort_order: prev.length,
      isNew: true,
    }])
  }

  const updateProposalLocation = (locId, field, value) => {
    setProposalLocations(prev => prev.map(l => l.id === locId ? { ...l, [field]: value } : l))
  }

  const deleteProposalLocation = (locId) => {
    // Unlink sections from this location
    setEditSections(prev => prev.map(s => s.proposal_location_id === locId ? { ...s, proposal_location_id: null } : s))
    setProposalLocations(prev => prev.filter(l => l.id !== locId))
  }

  const duplicateSection = (sectionId) => {
    const src = editSections.find(s => s.id === sectionId)
    if (!src) return
    const newId = `new_${Date.now()}`
    const newSection = { ...src, id: newId, name: `${src.name || 'Section'} (Copy)`, isNew: true }
    const newLines = editLines
      .filter(l => l.section_id === sectionId)
      .map(l => ({ ...l, id: undefined, section_id: newId }))
    setEditSections(prev => {
      const idx = prev.findIndex(s => s.id === sectionId)
      const next = [...prev]
      next.splice(idx + 1, 0, newSection)
      return next
    })
    setEditLines(prev => [...prev, ...newLines])
  }

  const copyLocation = (locId) => {
    const loc = proposalLocations.find(l => l.id === locId)
    if (!loc) return
    const newLocId = `new_${Date.now()}`
    const newLoc = { ...loc, id: newLocId, name: `${loc.name || 'Location'} (Copy)`, isNew: true }
    const srcSections = editSections.filter(s => s.proposal_location_id === locId)
    const newSections = []
    const newLines = []
    srcSections.forEach((src, i) => {
      const newSecId = `new_${Date.now()}_${i}`
      newSections.push({ ...src, id: newSecId, name: src.name || 'Section', isNew: true, proposal_location_id: newLocId })
      editLines.filter(l => l.section_id === src.id).forEach(l => newLines.push({ ...l, id: undefined, section_id: newSecId }))
    })
    setProposalLocations(prev => {
      const idx = prev.findIndex(l => l.id === locId)
      const next = [...prev]
      next.splice(idx + 1, 0, newLoc)
      return next
    })
    setEditSections(prev => [...prev, ...newSections])
    setEditLines(prev => [...prev, ...newLines])
  }

  const moveLineToSection = (lineIndex, targetSectionId, type = 'move') => {
    if (type === 'copy') {
      const lineCopy = { ...editLines[lineIndex], id: undefined, section_id: targetSectionId === 'general' ? null : targetSectionId }
      setEditLines(prev => [...prev, lineCopy])
    } else {
      setEditLines(prev => prev.map((l, i) => i === lineIndex ? { ...l, section_id: targetSectionId === 'general' ? null : targetSectionId } : l))
    }
    setShowMoveModal(false)
    setMoveLineIndex(null)
  }

  const updateSectionLabor = (sectionId, index, field, value) => {
    setEditSections(prev => prev.map(s => {
      if (s.id !== sectionId) return s
      const updated = [...(s.labor_items || [])]
      updated[index] = { ...updated[index], [field]: value }

      if (field === 'role') {
        const matched = orgLaborRates.find(r => r.role === value)
        if (matched) {
          updated[index].your_cost = String(matched.cost_per_hour || '')
          updated[index].unit      = matched.unit || 'hr'
          const cost = parseFloat(matched.cost_per_hour) || 0
          const bill = parseFloat(matched.bill_rate_per_hour) || 0
          if (cost > 0 && bill > 0) {
            updated[index].markup = (((bill - cost) / cost) * 100).toFixed(1)
          }
          const qty = parseFloat(updated[index].quantity) || 0
          if (cost > 0 && qty > 0) {
            const mkp = parseFloat(updated[index].markup) || 0
            updated[index].customer_price = (cost * (1 + mkp / 100) * qty).toFixed(2)
          }
        }
      }

      const qty = parseFloat(updated[index].quantity) || 0
      const cost = parseFloat(updated[index].your_cost) || 0
      const markup = parseFloat(updated[index].markup) || 0
      const cp = parseFloat(updated[index].customer_price) || 0
      if (field === 'your_cost' || field === 'markup' || field === 'quantity') {
        if (cost > 0 && qty > 0) updated[index].customer_price = (cost * (1 + markup / 100) * qty).toFixed(2)
      } else if (field === 'customer_price') {
        if (cp > 0 && qty > 0) {
          if (cost > 0) updated[index].markup = (((cp / qty) / cost - 1) * 100).toFixed(1)
          else if (markup >= 0) updated[index].your_cost = (cp / (1 + markup / 100) / qty).toFixed(2)
        }
      }
      return { ...s, labor_items: updated }
    }))
  }

  const addSectionLaborLine = (sectionId) => {
    const defaultMarkup = parseFloat(profile?.default_markup_percent) || 35
    setEditSections(prev => prev.map(s => s.id === sectionId
      ? { ...s, labor_items: [...(s.labor_items || []), { role: '', quantity: '', unit: 'hr', your_cost: '', markup: defaultMarkup, customer_price: 0 }] }
      : s
    ))
  }

  const removeSectionLaborLine = (sectionId, index) => {
    setEditSections(prev => prev.map(s => s.id === sectionId
      ? { ...s, labor_items: (s.labor_items || []).filter((_, i) => i !== index) }
      : s
    ))
  }

  const updateEditLine = (index, field, value) => {
    const defaultMkp = parseFloat(profile?.default_markup_percent) || 35
    setEditLines(prev => {
      const updated = [...prev]
      const before = updated[index]
      if (field === 'discount_percent') {
        // Manufacturer: discount % off MSRP sets the dealer price (not stored on the line — it's derived)
        const msrp = parseFloat(before.msrp_unit) || 0
        if (!(msrp > 0)) return prev
        const price = Math.round(msrp * (1 - (parseFloat(value) || 0) / 100) * 100) / 100
        const cost = parseFloat(before.your_cost_unit) || 0
        updated[index] = { ...before, customer_price_unit: price.toFixed(2),
          markup_percent: cost > 0 ? ((price / cost - 1) * 100).toFixed(1) : '0',
          customer_price_total: (price * (parseFloat(before.quantity) || 0)).toFixed(2) }
        return updated
      }
      updated[index] = { ...updated[index], [field]: value }
      const tierLine = orgType === 'manufacturer' && parseFloat(before.msrp_unit) > 0
      if (tierLine && field === 'your_cost_unit') {
        // Manufacturer lines are priced off MSRP — changing cost moves the margin, not the price
        const cost = parseFloat(value) || 0
        const cp = parseFloat(updated[index].customer_price_unit) || 0
        updated[index].markup_percent = cost > 0 && cp > 0 ? ((cp / cost - 1) * 100).toFixed(1) : '0'
      } else if (orgType === 'manufacturer' && field === 'msrp_unit' && parseFloat(value) > 0) {
        // New MSRP keeps the line's current discount (tier, registered deal, or not-discountable 0%)
        const pct = parseFloat(before.msrp_unit) > 0 ? (lineDiscount(before) ?? 0) : discountFor({ category: before.category }, activeTier, dealRegPoints)
        const price = Math.round(parseFloat(value) * (1 - pct / 100) * 100) / 100
        const cost = parseFloat(updated[index].your_cost_unit) || 0
        updated[index].customer_price_unit = price.toFixed(2)
        updated[index].markup_percent = cost > 0 ? ((price / cost - 1) * 100).toFixed(1) : '0'
      } else if (field === 'your_cost_unit' || field === 'markup_percent') {
        const cost = parseFloat(updated[index].your_cost_unit) || 0
        const rawMarkup = updated[index].markup_percent
        const markup = rawMarkup !== '' && rawMarkup != null ? (parseFloat(rawMarkup) || 0) : defaultMkp
        updated[index].customer_price_unit = (cost * (1 + markup / 100)).toFixed(2)
      } else if (field === 'customer_price_unit') {
        const cost = parseFloat(updated[index].your_cost_unit) || 0
        const cp = parseFloat(updated[index].customer_price_unit) || 0
        if (cost > 0 && cp > 0) updated[index].markup_percent = ((cp / cost - 1) * 100).toFixed(1)
      }
      const price = parseFloat(updated[index].customer_price_unit) || 0
      const qty = parseFloat(updated[index].quantity) || 0
      updated[index].customer_price_total = (price * qty).toFixed(2)
      return updated
    })
  }

  const updateLabor = (index, field, value) => {
    setLaborItems(prev => {
      const updated = [...prev]
      updated[index] = { ...updated[index], [field]: value }

      // Auto-fill from rate card when a matching role is selected
      if (field === 'role') {
        const matched = orgLaborRates.find(r => r.role === value)
        if (matched) {
          updated[index].your_cost = String(matched.cost_per_hour || '')
          updated[index].unit      = matched.unit || 'hr'
          const cost = parseFloat(matched.cost_per_hour) || 0
          const bill = parseFloat(matched.bill_rate_per_hour) || 0
          if (cost > 0 && bill > 0) {
            updated[index].markup = (((bill - cost) / cost) * 100).toFixed(1)
          }
          const qty = parseFloat(updated[index].quantity) || 0
          if (cost > 0 && qty > 0) {
            const mkp = parseFloat(updated[index].markup) || 0
            updated[index].customer_price = (cost * (1 + mkp / 100) * qty).toFixed(2)
          }
        }
      }

      const qty = parseFloat(updated[index].quantity) || 0
      const cost = parseFloat(updated[index].your_cost) || 0
      const markup = parseFloat(updated[index].markup) || 0
      const cp = parseFloat(updated[index].customer_price) || 0
      if (field === 'your_cost' || field === 'markup' || field === 'quantity') {
        if (cost > 0 && qty > 0) { updated[index].customer_price = (cost * (1 + markup / 100) * qty).toFixed(2) }
      } else if (field === 'customer_price') {
        if (cp > 0 && qty > 0) {
          if (cost > 0) { updated[index].markup = (((cp / qty) / cost - 1) * 100).toFixed(1) }
          else if (markup >= 0) { updated[index].your_cost = (cp / (1 + markup / 100) / qty).toFixed(2) }
        }
      }
      return updated
    })
  }

  const addEditLine = () => {
    const defMkp = String(parseFloat(profile?.default_markup_percent) || 35)
    setEditLines(prev => [...prev, {
      proposal_id: id, item_name: '', part_number_sku: '', quantity: '', unit: 'ea', category: '',
      vendor: '', your_cost_unit: '', markup_percent: defMkp, customer_price_unit: '', customer_price_total: '', pricing_status: 'Needs Pricing'
    }])
  }

  const removeEditLine = (index) => {
    setEditLines(prev => prev.filter((_, i) => i !== index))
  }

  const addToOrgLibrary = async () => {
    if (selectedForPO.size === 0) return
    const items = lineItems.filter(l => selectedForPO.has(l.id) && l.item_name)
    if (items.length === 0) return

    let added = 0, updated = 0, skipped = 0

    for (const l of items) {
      const orgId = proposal?.org_id
      const partNum = l.part_number_sku || null
      const cost = l.your_cost_unit ? parseFloat(l.your_cost_unit) : null
      const vendor = l.vendor || null

      // Check for existing library entry by part_number (only when part number is set)
      let productId = null
      if (partNum) {
        const { data: existing } = await supabase
          .from('product_library')
          .select('id')
          .eq('org_id', orgId)
          .eq('part_number', partNum)
          .maybeSingle()
        if (existing) productId = existing.id
      }

      if (!productId) {
        const { data: inserted, error } = await supabase
          .from('product_library')
          .insert({
            org_id: orgId,
            item_name: l.item_name,
            part_number: partNum,
            manufacturer: l.manufacturer || null,
            category: l.category || null,
            unit: l.unit || 'ea',
            active: true,
          })
          .select('id')
          .single()
        if (error) { alert('Error saving to library: ' + error.message); return }
        productId = inserted.id
        added++
      } else {
        skipped++
      }

      // Add/update pricing if cost is set
      if (cost && cost > 0) {
        const { data: existingPrice } = await supabase
          .from('product_library_pricing')
          .select('id')
          .eq('product_id', productId)
          .eq('org_id', orgId)
          .eq('vendor', vendor ?? '')
          .maybeSingle()

        if (existingPrice) {
          await supabase.from('product_library_pricing')
            .update({ your_cost: cost, pricing_date: new Date().toISOString(), source: 'manual' })
            .eq('id', existingPrice.id)
        } else {
          await supabase.from('product_library_pricing').insert({
            product_id: productId,
            org_id: orgId,
            your_cost: cost,
            vendor: vendor,
            pricing_date: new Date().toISOString(),
            source: 'manual',
          })
        }
        updated++
      }
    }

    setSelectedForPO(new Set())
    const parts = []
    if (added > 0) parts.push(`${added} new item${added !== 1 ? 's' : ''} added`)
    if (skipped > 0) parts.push(`${skipped} already in library`)
    if (updated > 0) parts.push(`pricing saved`)
    alert(parts.join(', ') + '.')
  }

  const saveBOM = async () => {
    setSaving(true)

    // Save/update proposal locations first so we have real IDs for section references
    const locationIdMap = {}
    for (const l of proposalLocations) {
      if (l.isNew) {
        const { data: newLoc, error: locErr } = await supabase.from('proposal_locations').insert({
          proposal_id: id, org_id: profile?.org_id, name: l.name || 'Untitled Location',
          address: l.address || null, city: l.city || null, state: l.state || null, sort_order: l.sort_order,
        }).select().single()
        if (locErr) { alert('Error saving location: ' + locErr.message); setSaving(false); return }
        if (newLoc) locationIdMap[l.id] = newLoc.id
      } else {
        await supabase.from('proposal_locations').update({
          name: l.name, address: l.address || null, city: l.city || null, state: l.state || null, sort_order: l.sort_order,
        }).eq('id', l.id)
        locationIdMap[l.id] = l.id
      }
    }
    // Delete removed locations (keep all IDs we just inserted or updated)
    const { data: existingLocs } = await supabase.from('proposal_locations').select('id').eq('proposal_id', id)
    const keepLocIds = new Set(Object.values(locationIdMap))
    for (const { id: lid } of (existingLocs || [])) {
      if (!keepLocIds.has(lid)) await supabase.from('proposal_locations').delete().eq('id', lid)
    }

    // Save/update sections first so we have real IDs
    const sectionIdMap = {} // maps temp 'new_xxx' ids to real db ids
    for (const s of editSections) {
      const resolvedLocId = s.proposal_location_id ? (locationIdMap[s.proposal_location_id] ?? null) : null
      if (s.isNew) {
        const { data: newSec, error: secInsertErr } = await supabase.from('proposal_sections').insert({
          proposal_id: id, org_id: profile?.org_id, name: s.name || 'Untitled Section',
          sort_order: s.sort_order, include_labor: s.include_labor, labor_items: s.labor_items || [],
          proposal_location_id: resolvedLocId,
          shipping_fee: s.shipping_fee ?? null, shipping_your_cost: s.shipping_your_cost ?? null, shipping_description: s.shipping_description ?? null,
        }).select().single()
        if (secInsertErr) { alert('Error saving section: ' + secInsertErr.message); setSaving(false); return }
        if (newSec) sectionIdMap[s.id] = newSec.id
      } else {
        const { error: secUpdateErr } = await supabase.from('proposal_sections').update({
          name: s.name, sort_order: s.sort_order,
          include_labor: s.include_labor, labor_items: s.labor_items || [],
          proposal_location_id: resolvedLocId,
          shipping_fee: s.shipping_fee ?? null, shipping_your_cost: s.shipping_your_cost ?? null, shipping_description: s.shipping_description ?? null,
        }).eq('id', s.id)
        if (secUpdateErr) { alert('Error updating section: ' + secUpdateErr.message); setSaving(false); return }
        sectionIdMap[s.id] = s.id
      }
    }
    // Delete removed sections
    const currentSectionIds = editSections.filter(s => !s.isNew).map(s => s.id)
    const originalSectionIds = sections.map(s => s.id)
    const deletedIds = originalSectionIds.filter(id => !currentSectionIds.includes(id))
    for (const sid of deletedIds) {
      await supabase.from('proposal_sections').delete().eq('id', sid)
    }

    // Save lines in place: update existing rows, insert new ones, then delete only the removed ones.
    // Rows keep their ids and every field this editor doesn't manage (renewal/billing/auto-invoice,
    // PO number/status/received, RFQ links and vendor quote numbers, inventory allocations).
    const validLines = editLines.filter(l => (l.item_name || '').trim() !== '')
    const originalIds = new Set(lineItems.map(l => l.id).filter(Boolean))
    const editorFields = (l, sortIdx) => ({
      proposal_id: id, item_name: l.item_name, manufacturer: l.manufacturer || null,
      part_number_sku: l.part_number_sku, quantity: parseFloat(l.quantity) || 0, unit: l.unit, category: l.category,
      vendor: l.vendor === '__custom__' ? null : l.vendor,
      your_cost_unit: parseFloat(l.your_cost_unit) || null, markup_percent: parseFloat(l.markup_percent) || null,
      customer_price_unit: parseFloat(l.customer_price_unit) || null,
      customer_price_total: (parseFloat(l.customer_price_unit) || 0) * (parseFloat(l.quantity) || 0),
      msrp_unit: parseFloat(l.msrp_unit) || null,
      lead_time: l.lead_time || null,
      country_of_origin: l.country_of_origin || null,
      berry_compliance: l.berry_compliance || null,
      pricing_status: l.your_cost_unit || (orgType === 'manufacturer' && parseFloat(l.customer_price_unit) > 0) ? 'Confirmed' : 'Needs Pricing', recurring: l.recurring || false,
      org_id: proposal?.org_id || null,
      section_id: l.section_id ? (sectionIdMap[l.section_id] || l.section_id) : null, // temp section ids → real ids
      sort_order: sortIdx,
      // Manufacturer subscriptions: the SKU's prepaid term (months)
      ...(orgType === 'manufacturer' ? { term_months: l.term_months ? parseInt(l.term_months) : null } : {}),
    })
    const seen = new Set()
    const toUpdate = [], toInsert = []
    validLines.forEach((l, sortIdx) => {
      // An existing row keeps its id; anything else (new, copied, or a repeat of the same id) is a new row
      if (l.id && originalIds.has(l.id) && !seen.has(l.id)) { seen.add(l.id); toUpdate.push({ id: l.id, ...editorFields(l, sortIdx) }) }
      else toInsert.push(editorFields(l, sortIdx))
    })

    if (toUpdate.length > 0) {
      const { error: updateError } = await supabase.from('bom_line_items').upsert(toUpdate, { onConflict: 'id' })
      if (updateError) { alert('Error saving line items: ' + updateError.message); setSaving(false); return }
    }
    if (toInsert.length > 0) {
      const { error: insertError } = await supabase.from('bom_line_items').insert(toInsert)
      if (insertError) { alert('Error saving line items: ' + insertError.message); setSaving(false); return }
    }

    // Only delete rows that were removed, after everything else saved
    const removedIds = [...originalIds].filter(lid => !seen.has(lid))
    if (removedIds.length > 0) {
      await supabase.from('bom_line_items').delete().in('id', removedIds)
    }

    const bomCustomer = validLines.reduce((sum, l) => sum + ((parseFloat(l.customer_price_unit) || 0) * (parseFloat(l.quantity) || 0)), 0)
    const bomCost = validLines.reduce((sum, l) => sum + ((parseFloat(l.your_cost_unit) || 0) * (parseFloat(l.quantity) || 0)), 0)
    const laborCustomer = laborItems.reduce((sum, l) => sum + (parseFloat(l.customer_price) || 0), 0)
    const laborCost = laborItems.reduce((sum, l) => sum + ((parseFloat(l.your_cost) || 0) * (parseFloat(l.quantity) || 0)), 0)
    const sectionLaborCustomer = editSections.reduce((sum, s) => sum + (s.include_labor ? (s.labor_items || []).reduce((ss, l) => ss + (parseFloat(l.customer_price) || 0), 0) : 0), 0)
    const sectionLaborCost = editSections.reduce((sum, s) => sum + (s.include_labor ? (s.labor_items || []).reduce((ss, l) => ss + ((parseFloat(l.your_cost) || 0) * (parseFloat(l.quantity) || 0)), 0) : 0), 0)
    const slaCustomer = slaContracts.reduce((sum, c) => sum + contractAnnualValue(c.initial_fee, c.recurring_fee, c.billing_frequency), 0)
    const slaCost = slaContracts.reduce((sum, c) => sum + contractAnnualValue(c.initial_cost, c.recurring_cost, c.billing_frequency), 0)
    const monCustomer = monitoringContracts.reduce((sum, c) => sum + (parseFloat(c.monthly_fee) || 0) * 12, 0)
    const monCost = monitoringContracts.reduce((sum, c) => sum + (parseFloat(c.monthly_cost) || 0) * 12, 0)
    const totalCustomer = bomCustomer + laborCustomer + sectionLaborCustomer + slaCustomer + monCustomer
    const totalCost = bomCost + laborCost + sectionLaborCost + slaCost + monCost
    const taxRateVal = (!proposal?.tax_exempt && proposal?.tax_rate) ? parseFloat(proposal.tax_rate) : 0
    const taxAmt = Math.round(bomCustomer * (taxRateVal / 100) * 100) / 100
    const grandTotalWithTax = totalCustomer + taxAmt
    const grossMarginDollars = totalCustomer - totalCost
    const grossMarginPercent = totalCustomer > 0 ? (grossMarginDollars / totalCustomer) * 100 : 0

    await supabase.from('proposals').update({
      proposal_value: grandTotalWithTax, subtotal_value: totalCustomer,
      total_customer_value: grandTotalWithTax, total_your_cost: totalCost,
      total_gross_margin_dollars: grossMarginDollars, total_gross_margin_percent: grossMarginPercent, labor_items: laborItems,
      ...(orgType === 'manufacturer' ? { msrp_total: msrpTotalOf(validLines) } : {}),
    }).eq('id', id)

    await fetchLineItems()
    await fetchSections()
    await fetchProposalLocations()
    await fetchProposal()
    logActivity(`BOM updated — ${validLines.length} line items`)
    setBulkSelectedLines(new Set())
    setEditSections([])
    setEditingBOM(false)
    setSaving(false)
  }

  const saveAsTemplate = async () => {
    if (!templateName.trim()) return
    setSavingTemplate(true)
    const { data: template, error } = await supabase.from('templates').insert({
      org_id: profile.org_id, name: templateName.trim(), industry: proposal?.industry || '',
      description: proposal?.job_description || '', labor_items: laborItems.filter(l => l.role) || []
    }).select().single()

    if (!error && lineItems.length > 0) {
      await supabase.from('template_line_items').insert(
        lineItems.map(l => ({
          template_id: template.id, item_name: l.item_name, manufacturer: l.manufacturer || null,
          part_number_sku: l.part_number_sku, quantity: l.quantity, unit: l.unit, category: l.category,
          vendor: l.vendor, your_cost_unit: l.your_cost_unit, markup_percent: l.markup_percent, customer_price_unit: l.customer_price_unit,
        }))
      )
    }
    setSavingTemplate(false)
    setShowSaveTemplateModal(false)
    setTemplateName('')
    alert(`Template "${templateName}" saved successfully!`)
  }

  // Deal team: membership in collaborator_ids (keeps edit access), roles in team_roles
  const saveTeam = async (nextIds, nextRoles) => {
    const { error } = await supabase.from('proposals').update({ collaborator_ids: nextIds, team_roles: nextRoles }).eq('id', id)
    if (error) { alert('Couldn’t update the deal team. Try again.'); return false }
    setCollaborators(nextIds)
    setProposal(prev => ({ ...prev, collaborator_ids: nextIds, team_roles: nextRoles }))
    return true
  }

  const addTeamMember = async (profileId, role) => {
    if (collaborators.includes(profileId)) return
    const nextRoles = { ...(proposal?.team_roles || {}) }
    if (role) nextRoles[profileId] = role; else delete nextRoles[profileId]
    if (!(await saveTeam([...collaborators, profileId], nextRoles))) return
    const member = orgProfiles.find(p => p.id === profileId)
    logActivity(`Added ${member?.full_name || 'a teammate'} to the deal team${role ? ` as ${role}` : ''}`)
    if (member?.email) {
      try {
        const { data: { session: currentSession } } = await supabase.auth.refreshSession()
        await fetch('https://qxypaepvmtmkhbssedki.supabase.co/functions/v1/send-followup-emails', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${currentSession?.access_token}` },
          body: JSON.stringify({ type: 'share_notification', toEmail: member.email, toName: member.full_name, fromName: profile?.full_name || 'A teammate', proposalName: proposal?.proposal_name, proposalId: id })
        })
      } catch (e) { console.error('Deal team email error:', e) }
    }
  }

  const removeTeamMember = async (profileId) => {
    const nextRoles = { ...(proposal?.team_roles || {}) }
    delete nextRoles[profileId]
    if (!(await saveTeam(collaborators.filter(c => c !== profileId), nextRoles))) return
    const member = orgProfiles.find(p => p.id === profileId)
    logActivity(`Removed ${member?.full_name || 'a teammate'} from the deal team`)
  }

  const changeTeamRole = async (profileId, role) => {
    const nextRoles = { ...(proposal?.team_roles || {}) }
    if (role) nextRoles[profileId] = role; else delete nextRoles[profileId]
    if (!(await saveTeam(collaborators, nextRoles))) return
    const member = orgProfiles.find(p => p.id === profileId)
    logActivity(role ? `${member?.full_name || 'Teammate'} is now ${role} on this deal` : `Cleared ${member?.full_name || 'teammate'}’s deal role`)
  }

  const toggleRecurring = async (itemId, currentValue) => {
    await supabase.from('bom_line_items').update({ recurring: !currentValue }).eq('id', itemId)
    setLineItems(prev => prev.map(l => l.id === itemId ? { ...l, recurring: !currentValue } : l))
    const updatedItems = lineItems.map(l => l.id === itemId ? { ...l, recurring: !currentValue } : l)
    const hasAny = updatedItems.some(l => l.recurring)
    await supabase.from('proposals').update({ has_recurring: hasAny }).eq('id', id)
    setProposal(prev => ({ ...prev, has_recurring: hasAny }))
  }

  const saveLinePrice = async (lineId, newUnitPrice, quantity) => {
    const price = parseFloat(newUnitPrice) || 0
    const qty = parseFloat(quantity) || 0
    const total = price * qty
    await supabase.from('bom_line_items').update({ customer_price_unit: price, customer_price_total: total }).eq('id', lineId)
    const updatedItems = lineItems.map(l => l.id === lineId ? { ...l, customer_price_unit: price, customer_price_total: total } : l)
    setLineItems(updatedItems)
    const matTotal = updatedItems.reduce((s, l) => s + (l.customer_price_total || 0), 0)
    const labTotal = (proposal?.labor_items || []).reduce((s, l) => s + (parseFloat(l.customer_price) || 0), 0)
    const preTax = matTotal + labTotal
    const taxRate = (!proposal?.tax_exempt && proposal?.tax_rate) ? parseFloat(proposal.tax_rate) : 0
    const newTotal = preTax + (matTotal * taxRate / 100)
    await supabase.from('proposals').update({ proposal_value: newTotal, subtotal_value: preTax, total_customer_value: newTotal }).eq('id', id)
    setProposal(prev => ({ ...prev, proposal_value: newTotal, subtotal_value: preTax, total_customer_value: newTotal }))
  }

  const saveLaborPrice = async (laborKey, newPrice) => {
    const price = parseFloat(newPrice) || 0
    const newLaborItems = [...(proposal?.labor_items || [])]
    // laborKey format: 'gen-{index}' for general, 'sec-{sectionId}-{index}' for section
    const parts = laborKey.split('-')
    if (parts[0] === 'gen') {
      const namedItems = newLaborItems.filter(l => l.role)
      const namedIdx = parseInt(parts[1])
      const allIdx = newLaborItems.indexOf(namedItems[namedIdx])
      if (allIdx >= 0) newLaborItems[allIdx] = { ...newLaborItems[allIdx], customer_price: price }
      await supabase.from('proposals').update({ labor_items: newLaborItems }).eq('id', id)
      setProposal(prev => ({ ...prev, labor_items: newLaborItems }))
    } else if (parts[0] === 'sec') {
      const sectionId = parts[1]
      const secIdx = parseInt(parts[2])
      const updatedSections = sections.map(s => {
        if (s.id !== sectionId) return s
        const newLabor = [...(s.labor_items || [])]
        const named = newLabor.filter(l => l.role)
        const realIdx = newLabor.indexOf(named[secIdx])
        if (realIdx >= 0) newLabor[realIdx] = { ...newLabor[realIdx], customer_price: price }
        return { ...s, labor_items: newLabor }
      })
      const sec = updatedSections.find(s => s.id === sectionId)
      await supabase.from('proposal_sections').update({ labor_items: sec?.labor_items }).eq('id', sectionId)
      setSections(updatedSections)
    }
    // Recalc proposal total
    const matTotal = lineItems.reduce((s, l) => s + (l.customer_price_total || 0), 0)
    const labTotal = newLaborItems.reduce((s, l) => s + (parseFloat(l.customer_price) || 0), 0)
    const preTax = matTotal + labTotal
    const taxRate = (!proposal?.tax_exempt && proposal?.tax_rate) ? parseFloat(proposal.tax_rate) : 0
    const newTotal = preTax + (matTotal * taxRate / 100)
    await supabase.from('proposals').update({ proposal_value: newTotal, subtotal_value: preTax, total_customer_value: newTotal }).eq('id', id)
    setProposal(prev => ({ ...prev, proposal_value: newTotal, subtotal_value: preTax, total_customer_value: newTotal }))
  }

  const saveRenewalDate = (itemId, date) => {
    setRenewalDates(prev => ({ ...prev, [itemId]: date }))
    // Typing a year fires a change per digit (0002, 0020, 0202, 2027): only save a complete, real year
    if (date && !/^(19|20)\d\d-\d\d-\d\d$/.test(date)) return
    // Saves for one item run one at a time and only the newest runs, so an older value can't land last
    renewalSaves.current[itemId] = date
    const run = async () => {
      if (renewalSaves.current[itemId] !== date) return
      setSavingRenewal(true)
      const { data: saved, error } = await supabase.from('bom_line_items').update({ renewal_date: date || null }).eq('id', itemId).select('id')
      setSavingRenewal(false)
      if (error || !saved?.length) {
        alert(`Renewal date was not saved: ${error?.message || "you don't have permission to edit this proposal's items."}`)
        return
      }
      setLineItems(prev => prev.map(l => l.id === itemId ? { ...l, renewal_date: date } : l))
    }
    renewalChain.current = renewalChain.current.then(run, run)
  }

  const createOrder = async () => {
    setCreatingOrder(true)
    try {
      let finalOrderNumber = orderNumber
      if (orderAutoNumber) {
        const { data: org } = await supabase.from('organizations').select('po_counter').eq('id', profile.org_id).single()
        finalOrderNumber = `ORD-${org.po_counter}`
        await supabase.from('organizations').update({ po_counter: org.po_counter + 1 }).eq('id', profile.org_id)
      }
      const totalValue = lineItems.reduce((sum, l) => sum + (l.customer_price_total || 0), 0)
      const { data: order, error } = await supabase.from('manufacturer_orders').insert({
        org_id: profile.org_id, proposal_id: id, order_number: finalOrderNumber, vendor_name: proposal?.company || '',
        status: 'Draft', expected_ship_date: orderExpectedShip || null, ship_to_address: clientAddress || null, total_cost: totalValue,
        ...(requestedShipping ? { shipping_method: requestedShipping } : {}),
      }).select().single()
      if (error) throw error
      await supabase.from('manufacturer_order_items').insert(
        lineItems.map(l => ({ order_id: order.id, item_name: l.item_name, part_number_sku: l.part_number_sku, quantity: l.quantity, unit: l.unit, your_cost_unit: l.customer_price_unit, total_cost: l.customer_price_total || 0, received_qty: 0, status: 'Pending' }))
      )
      logActivity(`Fulfillment order ${finalOrderNumber} created — ${lineItems.length} items`)
      setShowOrderModal(false)
      setLinkedOrder(prev => prev || { id: order.id, order_number: order.order_number })
      setOrderNumber('')
      setOrderExpectedShip('')
      alert(`Order ${finalOrderNumber} created — ${lineItems.length} items ready to fulfill.`)
    } catch (err) { alert('Error creating order: ' + err.message) }
    setCreatingOrder(false)
  }

  const openEditClientModal = async () => {
    setEditClientForm({
      client_name: proposal?.client_name || '', company: proposal?.company || '', client_email: proposal?.client_email || '', client_id: proposal?.client_id || '',
      contact_id: proposal?.contact_id || '', new_contact: { full_name: '', title: '', email: '', phone: '' },
    })
    const { data: clientsData } = await supabase.from('clients').select('id, company, client_name, email').eq('org_id', profile.org_id).order('company', { ascending: true })
    setAllClients(clientsData || [])
    setShowEditClientModal(true)
  }

  // Only the proposal changes: the client's main contact is never overwritten from here.
  // A new person is added to the client's contacts and becomes this proposal's contact.
  const saveClientInfo = async () => {
    const f = editClientForm
    const selectedClientId = f.client_id || null
    const client = allClients.find(c => c.id === selectedClientId)
    let contactId = selectedClientId && f.contact_id && !['__new__', '__none__'].includes(f.contact_id) ? f.contact_id : null
    const nc = f.new_contact || {}
    if (selectedClientId && f.contact_id === '__new__' && !(nc.full_name || '').trim()) { alert("Enter the new contact's name."); return }
    setSavingClient(true)
    if (selectedClientId && f.contact_id === '__new__') {
      const { data: created, error: ncErr } = await supabase.from('client_contacts').insert({
        org_id: profile.org_id, client_id: selectedClientId,
        full_name: nc.full_name.trim(), title: (nc.title || '').trim() || null,
        email: (nc.email || '').trim() || null, phone: (nc.phone || '').trim() || null,
        is_primary: false, notes: '', location_id: null,
      }).select('id').single()
      if (ncErr) { alert('Could not add the contact: ' + ncErr.message); setSavingClient(false); return }
      contactId = created.id
    }
    const finalForm = { client_name: f.client_name, client_email: f.client_email, company: client ? (client.company || f.company) : f.company }
    const { error: upErr } = await supabase.from('proposals').update({ client_id: selectedClientId, contact_id: contactId, client_name: finalForm.client_name, company: finalForm.company, client_email: finalForm.client_email }).eq('id', id)
    if (upErr) { alert('Client info was not saved: ' + upErr.message); setSavingClient(false); return }
    setProposal(prev => ({ ...prev, client_id: selectedClientId, contact_id: contactId, client_name: finalForm.client_name, company: finalForm.company, client_email: finalForm.client_email }))
    logActivity('Client info updated')
    setShowEditClientModal(false)
    setSavingClient(false)
  }

  const sendToQBO = async () => {
    setSendingToQBO(true)
    try {
      const { data: { session: currentSession } } = await supabase.auth.refreshSession()
      const res = await fetch('https://qxypaepvmtmkhbssedki.supabase.co/functions/v1/qbo-create-invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${currentSession?.access_token}` },
        body: JSON.stringify({ proposalId: id })
      })
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      setQboInvoiceId(data.invoiceId)
      logActivity(`Invoice sent to QuickBooks${data.invoiceNumber ? ` — #${data.invoiceNumber}` : ''} · $${(data.totalAmt || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`)
      alert(`✓ Invoice created in QuickBooks${data.invoiceNumber ? ` — #${data.invoiceNumber}` : ''}`)
    } catch (err) { alert('QuickBooks error: ' + err.message) }
    setSendingToQBO(false)
  }

  const archiveProposal = async () => {
    await supabase.from('proposals').update({ archived_at: new Date().toISOString() }).eq('id', id)
    setProposal(prev => ({ ...prev, archived_at: new Date().toISOString() }))
  }

  const restoreProposal = async () => {
    await supabase.from('proposals').update({ archived_at: null }).eq('id', id)
    setProposal(prev => ({ ...prev, archived_at: null }))
  }

  const duplicateProposal = async (form) => {
    if (!proposal) return
    setDuplicating(true)
    try {
      const { id: _id, created_at, archived_at, signing_token, signature_name, signature_at, signed_pdf_url,
              quote_number, contract_number, qbo_invoice_id, revision_number, original_proposal_id, is_current_revision, ...fields } = proposal
      // Generate a new quote number
      let quoteNumber = ''
      const { data: orgData } = await supabase.from('organizations').select('quote_counter').eq('id', profile.org_id).single()
      if (orgData) {
        quoteNumber = `Q-${orgData.quote_counter}`
        await supabase.from('organizations').update({ quote_counter: orgData.quote_counter + 1 }).eq('id', profile.org_id)
      }

      const { data: newProposal, error } = await supabase
        .from('proposals')
        .insert({
          ...fields,
          proposal_name: form.proposalName,
          company:       form.company,
          client_name:   form.clientName,
          client_email:  form.clientEmail,
          client_id:     form.clientId   || null,
          location_id:   form.locationId || null,
          quote_number:  quoteNumber || null,
          close_date:    form.closeDate || null,
          status:        'Draft',
          pipeline_stage_id: null,
          revision_number: 1,
          original_proposal_id: null,
          is_current_revision: true,
        })
        .select().single()
      if (error || !newProposal) throw error || new Error('Failed to create duplicate')

      // Copy locations first so sections can reference their new IDs
      const { data: locs } = await supabase.from('proposal_locations').select('*').eq('proposal_id', id)
      const locationIdMap = {}
      if (locs?.length) {
        for (const { id: oldLocId, ...loc } of locs) {
          const { data: nl } = await supabase.from('proposal_locations').insert({ ...loc, proposal_id: newProposal.id }).select().single()
          if (nl) locationIdMap[oldLocId] = nl.id
        }
      }

      // Copy sections with ID remapping so line items stay linked correctly
      const { data: sects } = await supabase.from('proposal_sections').select('*').eq('proposal_id', id)
      const sectionIdMap = {}
      if (sects?.length) {
        for (const { id: oldId, ...s } of sects) {
          const resolvedLocId = s.proposal_location_id ? (locationIdMap[s.proposal_location_id] ?? null) : null
          const { data: ns } = await supabase.from('proposal_sections').insert({ ...s, proposal_id: newProposal.id, proposal_location_id: resolvedLocId }).select().single()
          if (ns) sectionIdMap[oldId] = ns.id
        }
      }

      // Copy line items with remapped section IDs
      const { data: lineItems } = await supabase.from('bom_line_items').select('*').eq('proposal_id', id)
      if (lineItems?.length) {
        await supabase.from('bom_line_items').insert(
          lineItems.map(({ id: _, created_at: __, ...li }) => ({
            ...li,
            proposal_id: newProposal.id,
            section_id:  li.section_id ? (sectionIdMap[li.section_id] ?? null) : null,
          }))
        )
      }

      await copyTags('proposal', id, newProposal.id, profile.org_id)

      setShowDuplicateModal(false)
      navigate(`/proposal/${newProposal.id}`)
    } catch (err) {
      alert('Duplicate failed: ' + err.message)
    } finally {
      setDuplicating(false)
    }
  }

  const createRevision = async () => {
    if (!proposal) return
    const originalId = proposal.original_proposal_id || id

    const { data: siblings } = await supabase
      .from('proposals')
      .select('revision_number')
      .or(`id.eq.${originalId},original_proposal_id.eq.${originalId}`)
      .order('revision_number', { ascending: false })
      .limit(1)
    const nextRevNum = (siblings?.[0]?.revision_number || 1) + 1

    const { id: _id, created_at, archived_at, ...fields } = proposal
    const { data: newProposal, error } = await supabase
      .from('proposals')
      .insert({ ...fields, ...(tiers.length ? { pricing_tier_id: partnerPricing.pricing_tier_id || null, deal_reg_number: partnerPricing.deal_reg_number || null, deal_reg_points: parseFloat(partnerPricing.deal_reg_points) || null } : {}),
        status: 'Draft', revision_number: nextRevNum, original_proposal_id: originalId, is_current_revision: true })
      .select().single()
    if (error || !newProposal) return

    const [{ data: lineItems }, { data: sects }, { data: dSheets }] = await Promise.all([
      supabase.from('bom_line_items').select('*').eq('proposal_id', id),
      supabase.from('proposal_sections').select('*').eq('proposal_id', id),
      supabase.from('drawing_sheets').select('*').eq('proposal_id', id),
    ])

    await Promise.all([
      lineItems?.length && supabase.from('bom_line_items').insert(
        lineItems.map(({ id: _, created_at: __, ...li }) => ({ ...li, proposal_id: newProposal.id }))
      ),
      sects?.length && supabase.from('proposal_sections').insert(
        sects.map(({ id: _, ...s }) => ({ ...s, proposal_id: newProposal.id }))
      ),
      dSheets?.length && supabase.from('drawing_sheets').insert(
        dSheets.map(({ id: _, created_at: __, ...ds }) => ({ ...ds, proposal_id: newProposal.id, status: 'draft' }))
      ),
      supabase.from('proposals').update({ is_current_revision: false }).eq('id', id),
      copyTags('proposal', id, newProposal.id, newProposal.org_id),
    ])

    navigate(`/proposal/${newProposal.id}`)
  }

  const deleteRevision = async (rev) => {
    if (revisions.length <= 1) { alert('Cannot delete the only revision. Delete the proposal instead.'); return }
    if (!window.confirm(`Delete Rev ${rev.revision_number} — "${rev.proposal_name}"? This cannot be undone.`)) return

    // If deleting the current revision, promote the highest-numbered remaining one
    if (rev.is_current_revision) {
      const next = [...revisions].filter(r => r.id !== rev.id).sort((a, b) => b.revision_number - a.revision_number)[0]
      if (next) await supabase.from('proposals').update({ is_current_revision: true }).eq('id', next.id)
    }

    await supabase.from('bom_line_items').delete().eq('proposal_id', rev.id)
    await supabase.from('proposal_photos').delete().eq('proposal_id', rev.id)
    await supabase.from('drawing_sheets').delete().eq('proposal_id', rev.id)
    await supabase.from('manufacturer_orders').update({ proposal_id: null }).eq('proposal_id', rev.id)
    await supabase.from('proposals').delete().eq('id', rev.id)

    // If we just deleted the revision we're currently viewing, navigate to the original
    if (rev.id === id) {
      const originalId = proposal?.original_proposal_id || id
      const next = [...revisions].filter(r => r.id !== rev.id).sort((a, b) => b.revision_number - a.revision_number)[0]
      navigate(`/proposal/${next?.id || originalId}`)
    } else {
      fetchProposal()
    }
  }

  const deleteProposal = async () => {
    if (deleteConfirmText !== proposal?.proposal_name) return
    setDeletingProposal(true)
    try {
      const photoData = await supabase.from('proposal_photos').select('url').eq('proposal_id', id)
      for (const photo of (photoData.data || [])) {
        const path = photo.url.split('/proposal-photos/')[1]
        // R2 cleanup handled via maintenance queue
      }
      const r1 = await supabase.from('proposal_photos').delete().eq('proposal_id', id)
      if (r1.error) { console.error('proposal_photos delete error:', r1.error); alert('Error: ' + r1.error.message); setDeletingProposal(false); return }
      const r2 = await supabase.from('activities').delete().eq('proposal_id', id)
      if (r2.error) { console.error('activities delete error:', r2.error); alert('Error: ' + r2.error.message); setDeletingProposal(false); return }
      const r3 = await supabase.from('bom_line_items').delete().eq('proposal_id', id)
      if (r3.error) { console.error('bom_line_items delete error:', r3.error); alert('Error: ' + r3.error.message); setDeletingProposal(false); return }
      const r4 = await supabase.from('purchase_orders').delete().eq('proposal_id', id)
      if (r4.error) { console.error('purchase_orders delete error:', r4.error); alert('Error: ' + r4.error.message); setDeletingProposal(false); return }
      // Delete or unlink all related records before deleting proposal
      await supabase.from('rfq_requests').delete().eq('proposal_id', id)
      await supabase.from('proposal_sections').delete().eq('proposal_id', id)
      await supabase.from('change_orders').delete().eq('proposal_id', id)
      await supabase.from('contracts').delete().eq('proposal_id', id)
      await supabase.from('invoices').update({ proposal_id: null }).eq('proposal_id', id)
      await supabase.from('jobs').update({ proposal_id: null }).eq('proposal_id', id)
      await supabase.from('manufacturer_orders').update({ proposal_id: null }).eq('proposal_id', id)
      const r5 = await supabase.from('proposals').delete().eq('id', id)
      if (r5.error) { console.error('proposals delete error:', r5.error); alert('Error: ' + r5.error.message); setDeletingProposal(false); return }
      navigate('/proposals')
    } catch (err) {
      alert('Delete error: ' + err.message)
      setDeletingProposal(false)
    }
  }

  const fetchPhotos = async () => {
    const { data } = await supabase.from('proposal_photos').select('*').eq('proposal_id', id).order('created_at', { ascending: true })
    if (!data) { setPhotos([]); return }

    const { getR2Url, BUCKETS } = await import('../r2')
      const photosWithUrls = await Promise.all(data.map(async (photo) => {
        if (photo.url.startsWith('http')) {
          return photo // old Supabase URL — use directly until migrated
        }
        const signedUrl = await getR2Url(photo.url, 60 * 60 * 24, BUCKETS.PHOTOS)
        return { ...photo, displayUrl: signedUrl || photo.url }
      }))

    setPhotos(photosWithUrls)
  }
const fetchRFQRequests = async () => {
    const { data } = await supabase
      .from('rfq_requests')
      .select('*')
      .eq('proposal_id', id)
      .order('created_at', { ascending: false })
    setRfqRequests(data || [])
  }

  const deleteRFQ = async (rfq) => {
    if (!window.confirm(`Delete RFQ for ${rfq.vendor_name}? This cannot be undone.`)) return
    await supabase.from('rfq_requests').delete().eq('id', rfq.id)
    if (rfq.line_item_ids?.length > 0) {
      await supabase.from('bom_line_items')
        .update({ pricing_status: 'Needs Pricing', rfq_request_id: null, rfq_expires_at: null })
        .in('id', rfq.line_item_ids)
    }
    await fetchRFQRequests()
    await fetchLineItems()
  }

const generateDealSummary = async () => {
    setGeneratingDealSummary(true)
    setDealSummary(null)
    try {
      const { data: { session: refreshed } } = await supabase.auth.refreshSession()
      const { data: { session: fallback } } = refreshed ? { data: { session: refreshed } } : await supabase.auth.getSession()
      const currentSession = refreshed || fallback
      if (!currentSession?.access_token) throw new Error('Not authenticated — please refresh the page and try again.')
      const res = await fetch('https://qxypaepvmtmkhbssedki.supabase.co/functions/v1/ai-deal-summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${currentSession?.access_token}` },
        body: JSON.stringify({
          proposalName: proposal?.proposal_name,
          company: proposal?.company,
          industry: proposal?.industry,
          status: proposal?.status,
          proposalValue: proposal?.proposal_value,
          totalCost: orgType === 'manufacturer' ? null : proposal?.total_your_cost,
          grossMarginPercent: orgType === 'manufacturer' ? null : proposal?.total_gross_margin_percent,
          manufacturer: orgType === 'manufacturer',
          msrpTotal: orgType === 'manufacturer' ? msrpTotalOf(lineItems) : null,
          laborItems: laborItems.filter(l => l.role),
          lineItems: lineItems,
          scopeOfWork: proposal?.scope_of_work,
          closeDate: proposal?.close_date,
          sections: sections
        })
      })
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      setDealSummary(data.summary || null)
    } catch (err) { alert('Error generating deal summary: ' + err.message) }
    setGeneratingDealSummary(false)
  }

const analyzeSpec = async () => {
    if (!specFile) return
    setAnalyzingSpec(true)
    setSpecSummary(null)
    try {
      let fileBase64
      let mediaType = specFile.type

      const isPDF = specFile.type === 'application/pdf'
      const fromPage = parseInt(specPageFrom) || null
      const toPage = parseInt(specPageTo) || null

      if (isPDF && (fromPage || toPage)) {
        const { PDFDocument } = await import('pdf-lib')
        const arrayBuffer = await specFile.arrayBuffer()
        const srcDoc = await PDFDocument.load(arrayBuffer)
        const total = srcDoc.getPageCount()
        const start = Math.max(0, (fromPage || 1) - 1)
        const end = Math.min(total - 1, (toPage || total) - 1)
        if (start > end) throw new Error(`Invalid page range: ${fromPage}–${toPage} (document has ${total} pages)`)
        const newDoc = await PDFDocument.create()
        const indices = Array.from({ length: end - start + 1 }, (_, i) => start + i)
        const copied = await newDoc.copyPagesFrom(srcDoc, indices)
        copied.forEach(p => newDoc.addPage(p))
        const bytes = await newDoc.save()
        fileBase64 = btoa(String.fromCharCode(...new Uint8Array(bytes)))
      } else {
        const reader = new FileReader()
        fileBase64 = await new Promise((resolve, reject) => {
          reader.onload = () => resolve(reader.result.split(',')[1])
          reader.onerror = reject
          reader.readAsDataURL(specFile)
        })
      }

      const { data: { session: currentSession } } = await supabase.auth.refreshSession()
      const res = await fetch('https://qxypaepvmtmkhbssedki.supabase.co/functions/v1/ai-read-spec', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${currentSession?.access_token}` },
        body: JSON.stringify({
          fileBase64,
          mediaType,
          industry: proposal?.industry || ''
        })
      })
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      setSpecSummary(data.summary || null)
      await supabase.from('proposals').update({ spec_summary: data.summary }).eq('id', id)
      logActivity('Spec document analyzed and saved')
    } catch (err) { alert('Error analyzing spec: ' + err.message) }
    setAnalyzingSpec(false)
  }

const analyzeDrawing = async () => {
    if (!drawingFile) return
    setAnalyzingDrawing(true)
    setDrawingPreview([])
    try {
      const reader = new FileReader()
      const fileBase64 = await new Promise((resolve, reject) => {
        reader.onload = () => resolve(reader.result.split(',')[1])
        reader.onerror = reject
        reader.readAsDataURL(drawingFile)
      })
      const { data: { session: currentSession } } = await supabase.auth.refreshSession()
      const res = await fetch('https://qxypaepvmtmkhbssedki.supabase.co/functions/v1/ai-read-drawing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${currentSession?.access_token}` },
        body: JSON.stringify({
          fileBase64,
          mediaType: drawingFile.type,
          instructions: drawingInstructions || '',
          industry: proposal?.industry || ''
        })
      })
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      setDrawingPreview(data.items || [])
    } catch (err) { alert('Error analyzing drawing: ' + err.message) }
    setAnalyzingDrawing(false)
  }

  const applyDrawingBOM = async () => {
    if (drawingPreview.length === 0) return
    const defMkp = parseFloat(profile?.default_markup_percent) || 35
    const laborItems = drawingPreview.filter(i => i.category === 'Labor')
    const materials = drawingPreview.filter(i => i.category !== 'Labor')
    const newLines = materials.map(item => ({
      proposal_id: id, item_name: item.item_name, part_number_sku: '', quantity: item.quantity,
      unit: item.unit || 'ea', category: item.category || '', vendor: '', your_cost_unit: '',
      markup_percent: String(defMkp), customer_price_unit: '', customer_price_total: '',
      pricing_status: 'Needs Pricing', recurring: false
    }))
    setEditLines([...lineItems.map(l => ({ ...l })), ...newLines])
    setEditSections(sections.map(s => ({ ...s, labor_items: s.labor_items || [] })))
    if (offersLabor && laborItems.length > 0) {
      const newLaborItems = laborItems.map(item => ({
        role: item.item_name, quantity: String(item.quantity),
        unit: item.unit === 'hr' ? 'hr' : item.unit === 'day' ? 'day' : 'lot',
        your_cost: '', markup: defMkp, customer_price: 0
      }))
      setLaborItems(prev => [...prev.filter(l => l.role), ...newLaborItems])
    }
    setEditingBOM(true)
    setShowDrawingModal(false)
    setDrawingFile(null)
    setDrawingInstructions('')
    setDrawingPreview([])
    logActivity(`Drawing analyzed — ${materials.length} materials, ${laborItems.length} labor items added`)
  }


  const generateAIBOM = async () => {
    if (!aiBOMPrompt.trim()) return
    setGeneratingBOM(true)
    setAIBOMPreview([])
    try {
      const { data, error } = await supabase.functions.invoke('ai-build-bom', {
        body: { description: aiBOMPrompt, industry: proposal?.industry || '' }
      })
      if (error) throw error
      setAIBOMPreview(data.items || [])
    } catch (err) { alert('Error generating BOM: ' + err.message) }
    setGeneratingBOM(false)
  }

  const applyAIBOM = async () => {
    if (aiBOMPreview.length === 0) return
    const defMkp = parseFloat(profile?.default_markup_percent) || 35
    const laborAI = aiBOMPreview.filter(i => i.category === 'Labor')
    const materialsAI = aiBOMPreview.filter(i => i.category !== 'Labor')
    const newLines = materialsAI.map(item => ({
      proposal_id: id, item_name: item.item_name, part_number_sku: '', quantity: item.quantity, unit: item.unit || 'ea',
      category: item.category || '', vendor: '', your_cost_unit: '', markup_percent: String(defMkp), customer_price_unit: '', customer_price_total: '', pricing_status: 'Needs Pricing', recurring: false
    }))
    setEditLines([...lineItems.map(l => ({ ...l })), ...newLines])
    setEditSections(sections.map(s => ({ ...s, labor_items: s.labor_items || [] })))
    if (offersLabor && laborAI.length > 0) {
      const newLaborItems = laborAI.map(item => ({ role: item.item_name, quantity: String(item.quantity), unit: item.unit === 'hr' ? 'hr' : item.unit === 'day' ? 'day' : 'lot', your_cost: '', markup: defMkp, customer_price: 0 }))
      setLaborItems(prev => { const existing = prev.filter(l => l.role); return [...existing, ...newLaborItems] })
    }
    setEditingBOM(true)
    setShowAIBOMModal(false)
    setAIBOMPrompt('')
    setAIBOMPreview([])
    logActivity(`AI BOM generated — ${materialsAI.length} materials, ${laborAI.length} labor items added`)
  }

  const uploadPhoto = async (e) => {
    const file = e.target.files[0]
    if (!file) return
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/heic']
    if (!allowedTypes.includes(file.type)) {
      alert('Please upload a JPEG, PNG, or WEBP image.')
      return
    }
    setUploadingPhoto(true)
    try {
      const fileExt = file.name.split('.').pop()
      const fileName = `${proposal?.org_id}/${id}/${Date.now()}.${fileExt}`
      const { uploadToR2, getR2Url, BUCKETS } = await import('../r2')
      await uploadToR2(fileName, file, file.type, BUCKETS.PHOTOS)
      const signedUrl = await getR2Url(fileName, 60 * 60 * 24 * 365)
      const { data: { user } } = await supabase.auth.getUser()
      await supabase.from('proposal_photos').insert({ proposal_id: id, org_id: proposal?.org_id, user_id: user.id, url: fileName, caption: '' })
      await fetchPhotos()
      logActivity(`Site photo added`)
    } catch (err) { alert('Error uploading photo: ' + err.message) }
    setUploadingPhoto(false)
  }

  const deletePhoto = async (photoId, url) => {
    if (!window.confirm('Delete this photo?')) return
    // Delete from DB — R2 cleanup handled separately
    await supabase.from('proposal_photos').delete().eq('id', photoId)
    await fetchPhotos()
  }

  const updatePhotoCaption = async (photoId, caption) => {
    await supabase.from('proposal_photos').update({ caption }).eq('id', photoId)
    setPhotos(prev => prev.map(p => p.id === photoId ? { ...p, caption } : p))
  }

  const generatePDFDoc = async ({ forceHidePricing = false } = {}) => {
    const [{ data: freshProposal }, { data: freshOrg }] = await Promise.all([
      supabase.from('proposals').select('hide_material_prices, hide_labor_breakdown, lump_sum_labor, lump_sum_pricing, show_msrp, show_compliance, show_warranty, warranty_text, warranty_template_id, show_terms, terms_text, tc_font_size, tax_rate, tax_exempt, scope_of_work, labor_items, proposal_name, show_cover_page').eq('id', id).single(),
      supabase.from('organizations').select('pdf_table_style, pdf_header_style, doc_font, warranty_templates, pdf_color_headers').eq('id', proposal?.org_id).single(),
    ])
    let p = freshProposal ? { ...proposal, ...freshProposal } : proposal
    if (forceHidePricing) p = { ...p, hide_material_prices: true, lump_sum_pricing: true, hide_labor_breakdown: true }
    const colorHeadersVal = freshOrg?.pdf_color_headers ?? profile?.organizations?.pdf_color_headers
    const freshColorHeaders = colorHeadersVal !== false
    // Header style (Settings → Proposals): 'clean' is the distributor-style quote layout (stacked Part # / item
    // cell, TOTAL box, page footer); compact / large / full-logo are the classic layout.
    const hdrStyle = freshOrg?.pdf_header_style || profile?.organizations?.pdf_header_style || 'compact'
    const isCleanQuote = hdrStyle === 'clean'
    const freshPdfStriped = freshColorHeaders && !isCleanQuote
    const doc = new jsPDF()
    const pageWidth = doc.internal.pageSize.getWidth()
    const pageHeight = doc.internal.pageSize.getHeight()
    const primaryRgb = hexToRgb(freshOrg?.primary_color || profile?.primary_color || '#0F1C2E')
    // Clean layout colors: brand color when Color Bands is on (dark text on light brands), grey when off
    const rgbLum = (c) => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
    const brandIsLight = rgbLum(primaryRgb) > 0.4
    const MFR_STRONG = freshColorHeaders ? primaryRgb : [236, 236, 236]
    const MFR_STRONG_TXT = freshColorHeaders ? (brandIsLight ? [30, 30, 30] : [255, 255, 255]) : [60, 60, 60]
    const MFR_GREY = freshColorHeaders ? primaryRgb.map(v => Math.round(255 - (255 - v) * 0.12)) : [236, 236, 236]
    const MFR_TITLE = freshColorHeaders && !brandIsLight ? primaryRgb : [30, 30, 30]
    // Headings and rules below the header: black / light grey in Clean, brand color in Classic
    const HEAD_RGB = isCleanQuote ? [20, 20, 20] : primaryRgb
    const RULE_RGB = isCleanQuote ? [210, 210, 210] : primaryRgb
    const hdrFill = isCleanQuote ? MFR_STRONG : freshColorHeaders ? primaryRgb : [225, 225, 225]
    const hdrText = isCleanQuote ? MFR_STRONG_TXT : freshColorHeaders ? [255, 255, 255] : [30, 30, 30]

    // Totals (computed up front so the manufacturer header's TOTAL box can show the grand total)
    const pdfLaborItems = p?.labor_items || []
    const pdfMaterialsTotal = lineItems.reduce((sum, item) => sum + (item.customer_price_total || 0), 0)
    const pdfTaxRate = (!p?.tax_exempt && p?.tax_rate) ? parseFloat(p.tax_rate) : 0
    const pdfTaxAmount = Math.round(pdfMaterialsTotal * (pdfTaxRate / 100) * 100) / 100
    const proposalLaborTotal = pdfLaborItems.reduce((sum, l) => sum + (parseFloat(l.customer_price) || 0), 0)
    const sectionLaborTotal = sections.reduce((sum, s) => sum + (s.include_labor ? (s.labor_items || []).reduce((ss, l) => ss + (parseFloat(l.customer_price) || 0), 0) : 0), 0)
    const allLaborTotal = proposalLaborTotal + sectionLaborTotal
    const pdfShippingFee = parseFloat(p?.shipping_fee) || 0
    const sectionShippingTotal = sections.reduce((sum, s) => sum + (parseFloat(s.shipping_fee) || 0), 0)
    const totalShipping = pdfShippingFee + sectionShippingTotal
    const grandTotal = pdfMaterialsTotal + allLaborTotal + pdfTaxAmount + totalShipping

    // Load logo once — reused for cover page and header banner
    let logoImg = null
    if (resolvedLogoUrl) {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.src = resolvedLogoUrl
      await new Promise(resolve => { img.onload = resolve; img.onerror = resolve })
      if (img.naturalWidth > 0) logoImg = img
    }

    // Resolve header style (needed by both cover page and content page header)
    const isFullLogo = hdrStyle === 'full-logo'
    const isPropLarge = hdrStyle === 'large'

    // Cover page (optional)
    if (p?.show_cover_page) {
      // Left accent bar
      doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
      doc.rect(0, 0, 5, pageHeight, 'F')

      // Logo / company name — full-logo: centered full-width; otherwise top-left
      let cpLogoBottom = 36
      if (logoImg) {
        try {
          if (isFullLogo) {
            const maxW = pageWidth - 28, maxH = 52
            const ratio = Math.min(maxW / logoImg.naturalWidth, maxH / logoImg.naturalHeight)
            const logoW = logoImg.naturalWidth * ratio
            const logoH = logoImg.naturalHeight * ratio
            const logoX = (pageWidth - logoW) / 2
            doc.addImage(logoImg, 'PNG', logoX, 16, logoW, logoH)
            cpLogoBottom = 16 + logoH + 6
            // Thin accent line below logo
            doc.setDrawColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
            doc.setLineWidth(0.8)
            doc.line(14, cpLogoBottom, pageWidth - 14, cpLogoBottom)
            cpLogoBottom += 4
          } else {
            const maxW = 72, maxH = 36
            const ratio = Math.min(maxW / logoImg.naturalWidth, maxH / logoImg.naturalHeight)
            doc.addImage(logoImg, 'PNG', 16, 28, logoImg.naturalWidth * ratio, logoImg.naturalHeight * ratio)
            cpLogoBottom = 28 + logoImg.naturalHeight * ratio + 4
          }
        } catch { /* ignore */ }
      }
      if (!logoImg) {
        doc.setFontSize(13); doc.setFont(pdfFont, 'bold'); doc.setTextColor(40, 40, 40)
        doc.text(profile?.company_name || '', 16, cpLogoBottom + 8)
      }

      // Horizontal rule near middle of page
      const midY = pageHeight * 0.44
      doc.setDrawColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
      doc.setLineWidth(0.6)
      doc.line(16, midY, pageWidth - 16, midY)
      doc.setLineWidth(0.2)

      // "PROPOSAL" eyebrow
      doc.setFontSize(8); doc.setFont(pdfFont, 'normal'); doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
      doc.setCharSpace(2)
      doc.text('PROPOSAL', 16, midY - 36)
      doc.setCharSpace(0)

      // Proposal name — large
      doc.setFontSize(26); doc.setFont(pdfFont, 'bold'); doc.setTextColor(20, 20, 20)
      const cpNameLines = doc.splitTextToSize(proposal?.proposal_name || 'Proposal', pageWidth - 32)
      doc.text(cpNameLines, 16, midY - 24)

      // Client info below rule
      let cpY = midY + 14
      doc.setFontSize(15); doc.setFont(pdfFont, 'bold'); doc.setTextColor(30, 30, 30)
      doc.text(proposal?.company || '', 16, cpY)
      cpY += 9
      if (proposal?.client_name) {
        doc.setFontSize(10); doc.setFont(pdfFont, 'normal'); doc.setTextColor(80, 80, 80)
        doc.text(proposal.client_name, 16, cpY)
        cpY += 7
      }
      if (clientAddress) {
        doc.setFontSize(9); doc.setFont(pdfFont, 'normal'); doc.setTextColor(130, 130, 130)
        doc.text(clientAddress, 16, cpY)
      }

      // Footer — date + ref numbers left, rep info right
      const ftY = pageHeight - 32
      doc.setDrawColor(210, 210, 210); doc.setLineWidth(0.3)
      doc.line(16, ftY - 6, pageWidth - 16, ftY - 6)
      doc.setFontSize(8); doc.setFont(pdfFont, 'normal'); doc.setTextColor(110, 110, 110)
      doc.text(`Date: ${new Date().toLocaleDateString()}`, 16, ftY)
      const refParts = []
      if (proposal?.quote_number) refParts.push(`Quote #: ${proposal.quote_number}`)
      if (proposal?.contract_number) refParts.push(`Contract #: ${proposal.contract_number}`)
      if (proposal?.quote_expires_at) refParts.push(`Valid Until: ${new Date(proposal.quote_expires_at + 'T00:00:00').toLocaleDateString()}`)
      if (refParts.length > 0) doc.text(refParts.join('    '), 16, ftY + 6)
      if (proposal?.rep_name) {
        doc.setFont(pdfFont, 'bold'); doc.setTextColor(60, 60, 60)
        doc.text(proposal.rep_name, pageWidth - 16, ftY, { align: 'right' })
        const repSub = [proposal.rep_title, proposal.rep_email, proposal.rep_phone].filter(Boolean)
        repSub.forEach((ln, i) => {
          doc.setFont(pdfFont, 'normal'); doc.setTextColor(130, 130, 130)
          doc.text(ln, pageWidth - 16, ftY + 6 + i * 5, { align: 'right' })
        })
      }
      doc.addPage()
    }

    let yPos
    if (p?.show_cover_page) {
      // Cover page already has all branding — content pages start clean
      yPos = 20
    } else if (isCleanQuote) {
      const fmtUsd = (v) => `$${(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      // Logo (or company name) top-left, company address under it
      let leftBottom = 24
      let drewLogo = false
      if (logoImg) {
        try {
          const ratio = Math.min(64 / logoImg.naturalWidth, 24 / logoImg.naturalHeight)
          const lw = logoImg.naturalWidth * ratio, lh = logoImg.naturalHeight * ratio
          doc.addImage(logoImg, 'PNG', 14, 12, lw, lh)
          leftBottom = 12 + lh + 2
          drewLogo = true
        } catch { /* fall back to the company name */ }
      }
      if (!drewLogo) {
        doc.setFont(pdfFont, 'bold'); doc.setFontSize(18); doc.setTextColor(30, 30, 30)
        doc.text(profile?.company_name || proposal?.company || '', 14, 22)
      }
      const addrLines = []
      if (profile?.bill_to_address) addrLines.push(profile.bill_to_address)
      const mfrCsl = [profile?.bill_to_city, profile?.bill_to_state, profile?.bill_to_zip].filter(Boolean).join(', ')
      if (mfrCsl) addrLines.push(mfrCsl)
      if (profile?.license_number) addrLines.push(`Lic #: ${profile.license_number}`)
      doc.setFont(pdfFont, 'normal'); doc.setFontSize(8); doc.setTextColor(130, 130, 130)
      addrLines.forEach((ln, i) => doc.text(ln, 14, leftBottom + 4 + i * 4))
      const leftEnd = leftBottom + 4 + addrLines.length * 4
      // "Quote" + number + date top-right
      doc.setFontSize(26); doc.setTextColor(MFR_TITLE[0], MFR_TITLE[1], MFR_TITLE[2])
      doc.text('Quote', pageWidth - 14, 22, { align: 'right' })
      doc.setTextColor(30, 30, 30)
      let rightY = 22
      if (proposal?.quote_number) { doc.setFontSize(13); rightY += 8; doc.text(`#${proposal.quote_number}`, pageWidth - 14, rightY, { align: 'right' }) }
      doc.setFontSize(9); doc.setTextColor(100, 100, 100)
      if (proposal?.contract_number) { rightY += 6; doc.text(`Contract #: ${proposal.contract_number}`, pageWidth - 14, rightY, { align: 'right' }) }
      rightY += 6
      doc.text(new Date().toLocaleDateString('en-US'), pageWidth - 14, rightY, { align: 'right' })
      yPos = Math.max(leftEnd, rightY, 36) + 14

      // Prepared For / Sales Rep columns + grey TOTAL box
      const infoCol = (x, label, vals, width) => {
        doc.setFont(pdfFont, 'bold'); doc.setFontSize(9); doc.setTextColor(30, 30, 30)
        doc.text(label, x, yPos)
        doc.setFont(pdfFont, 'normal'); doc.setTextColor(70, 70, 70)
        let cy = yPos + 6
        for (const v of vals.filter(Boolean)) for (const ln of doc.splitTextToSize(String(v), width)) { doc.text(ln, x, cy); cy += 4.5 }
        return cy
      }
      const prepEnd = infoCol(14, 'Prepared For', [proposal?.company, proposal?.client_name, proposal?.client_email, clientAddress], 56)
      const repEnd = proposal?.rep_name || proposal?.rep_email
        ? infoCol(76, 'Sales Rep', [proposal?.rep_name, proposal?.rep_title, proposal?.rep_email, proposal?.rep_phone], 52)
        : yPos
      let boxEnd = yPos
      if (!forceHidePricing) {
        const bw = 62, bh = 30, bx = pageWidth - 14 - bw, by = yPos - 5
        doc.setFillColor(MFR_GREY[0], MFR_GREY[1], MFR_GREY[2]); doc.rect(bx, by, bw, bh, 'F')
        doc.setFont(pdfFont, 'bold'); doc.setFontSize(10); doc.setTextColor(30, 30, 30)
        doc.text('TOTAL', bx + 4, by + 7)
        doc.setFont(pdfFont, 'normal'); doc.setFontSize(18)
        doc.text(fmtUsd(grandTotal), bx + bw - 4, by + 19, { align: 'right' })
        if (proposal?.quote_expires_at) {
          doc.setFont(pdfFont, 'bold'); doc.setFontSize(8)
          doc.text(`Expires: ${new Date(proposal.quote_expires_at + 'T00:00:00').toLocaleDateString('en-US')}`, bx + bw - 4, by + 26, { align: 'right' })
        }
        boxEnd = by + bh
      }
      yPos = Math.max(prepEnd, repEnd, boxEnd) + 6

      // Project bar, with the partner tier (and registered deal) on the right when one applies
      const tierBar = !(p?.hide_material_prices || p?.lump_sum_pricing) && lineItems.length > 0 && activeTier
      doc.setFillColor(MFR_GREY[0], MFR_GREY[1], MFR_GREY[2]); doc.rect(14, yPos, pageWidth - 28, 7, 'F')
      doc.setFont(pdfFont, 'bold'); doc.setFontSize(8); doc.setTextColor(60, 60, 60)
      doc.text('Project', 17, yPos + 4.8)
      if (tierBar) doc.text('Partner Pricing', pageWidth / 2 + 4, yPos + 4.8)
      doc.setFont(pdfFont, 'normal'); doc.setFontSize(10); doc.setTextColor(30, 30, 30)
      const projLines = doc.splitTextToSize(proposal?.proposal_name || 'Proposal', pageWidth / 2 - 24)
      doc.text(projLines, 17, yPos + 13)
      let tierLines = []
      if (tierBar) {
        const reg = partnerPricing.deal_reg_number || dealRegPoints
          ? ` · Registered deal${partnerPricing.deal_reg_number ? ` #${partnerPricing.deal_reg_number}` : ''}${dealRegPoints ? ` (+${dealRegPoints}% off MSRP)` : ''}`
          : ''
        doc.setFontSize(9)
        tierLines = doc.splitTextToSize(`${activeTier.name}${reg}`, pageWidth / 2 - 22)
        doc.text(tierLines, pageWidth / 2 + 4, yPos + 13)
      }
      yPos += 13 + (Math.max(projLines.length, tierLines.length, 1) - 1) * 5 + 9
    } else {
      if (isFullLogo && logoImg) {
        // Full-width logo: fit logo to full page width, no color bar
        const maxLogoH = 40
        const maxLogoW = pageWidth - 28
        const ratio = Math.min(maxLogoW / logoImg.naturalWidth, maxLogoH / logoImg.naturalHeight)
        const logoW = logoImg.naturalWidth * ratio
        const logoH = logoImg.naturalHeight * ratio
        const logoX = (pageWidth - logoW) / 2
        try {
          doc.addImage(logoImg, 'PNG', logoX, 8, logoW, logoH)
        } catch { /* skip if image fails */ }
        // Thin accent line below logo
        doc.setDrawColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
        doc.setLineWidth(0.8)
        doc.line(14, logoH + 12, pageWidth - 14, logoH + 12)
        const propBodyY = logoH + 22
        doc.setTextColor(0, 0, 0); doc.setFontSize(18); doc.setFont(pdfFont, 'bold')
        doc.text(proposal?.proposal_name || 'Proposal', 14, propBodyY)
        doc.setFontSize(10); doc.setFont(pdfFont, 'normal'); doc.setTextColor(100, 100, 100)
        doc.text(`Prepared for: ${proposal?.company || ''} — ${proposal?.client_name || ''}`, 14, propBodyY + 10)
        if (clientAddress) doc.text(`Address: ${clientAddress}`, 14, propBodyY + 17)
        let pdfRefY = propBodyY + (clientAddress ? 24 : 17)
        doc.text(`Date: ${new Date().toLocaleDateString()}`, 14, pdfRefY); pdfRefY += 7
        if (proposal?.quote_number) { doc.text(`Quote #: ${proposal.quote_number}`, 14, pdfRefY); pdfRefY += 7 }
        if (proposal?.contract_number) { doc.text(`Contract #: ${proposal.contract_number}`, 14, pdfRefY); pdfRefY += 7 }
        if (proposal?.quote_expires_at) { doc.text(`Valid Until: ${new Date(proposal.quote_expires_at + 'T00:00:00').toLocaleDateString()}`, 14, pdfRefY); pdfRefY += 7 }
        const repLines = []
        if (proposal?.rep_name) repLines.push(`Rep: ${proposal.rep_name}`)
        if (proposal?.rep_title) repLines.push(proposal.rep_title)
        if (proposal?.rep_email) repLines.push(proposal.rep_email)
        if (proposal?.rep_phone) repLines.push(proposal.rep_phone)
        if (repLines.length > 0) {
          doc.setFontSize(9); doc.setFont(pdfFont, 'normal'); doc.setTextColor(100, 100, 100)
          repLines.forEach((ln, i) => doc.text(ln, pageWidth - 14, propBodyY + 10 + i * 7, { align: 'right' }))
        }
        yPos = Math.max(propBodyY + 37, pdfRefY + 5)
      } else {
        const propHdrH = isPropLarge ? 60 : 40
        const propLogoMaxW = isPropLarge ? 80 : 50
        const propLogoMaxH = isPropLarge ? 44 : 26
        doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
        doc.rect(0, 0, pageWidth, propHdrH, 'F')

        if (logoImg) {
          try {
            const ratio = Math.min(propLogoMaxW / logoImg.naturalWidth, propLogoMaxH / logoImg.naturalHeight)
            const logoW = logoImg.naturalWidth * ratio
            const logoH = logoImg.naturalHeight * ratio
            const logoY = 8 + (propLogoMaxH - logoH) / 2
            doc.addImage(logoImg, 'PNG', 14, logoY, logoW, logoH)
          } catch {
            doc.setTextColor(255, 255, 255); doc.setFontSize(24); doc.setFont(pdfFont, 'bold')
            doc.text(profile?.company_name || proposal?.company || 'ForgePt.', 14, propHdrH / 2 + 4)
          }
        } else {
          doc.setTextColor(255, 255, 255); doc.setFontSize(24); doc.setFont(pdfFont, 'bold')
          doc.text(profile?.company_name || proposal?.company || 'ForgePt.', 14, propHdrH / 2)
          doc.setFontSize(10); doc.setFont(pdfFont, 'normal'); doc.setTextColor(200, 98, 42)
          doc.text('Scope it. Send it. Close it.', 14, propHdrH / 2 + 10)
        }

        // Company address + license on right side of banner
        const bannerLines = []
        if (profile?.bill_to_address) bannerLines.push(profile.bill_to_address)
        const csl = [profile?.bill_to_city, profile?.bill_to_state, profile?.bill_to_zip].filter(Boolean).join(', ')
        if (csl) bannerLines.push(csl)
        if (profile?.license_number) bannerLines.push(`Lic #: ${profile.license_number}`)
        if (bannerLines.length > 0) {
          doc.setFontSize(8); doc.setFont(pdfFont, 'normal'); doc.setTextColor(255, 255, 255)
          const bStartY = propHdrH / 2 - (bannerLines.length - 1) * 2.5
          bannerLines.forEach((ln, i) => doc.text(ln, pageWidth - 14, bStartY + i * 5, { align: 'right' }))
        }

        const propBodyY = propHdrH + 15
      doc.setTextColor(0, 0, 0); doc.setFontSize(18); doc.setFont(pdfFont, 'bold')
      doc.text(proposal?.proposal_name || 'Proposal', 14, propBodyY)
      doc.setFontSize(10); doc.setFont(pdfFont, 'normal'); doc.setTextColor(100, 100, 100)
      doc.text(`Prepared for: ${proposal?.company || ''} — ${proposal?.client_name || ''}`, 14, propBodyY + 10)
      if (clientAddress) doc.text(`Address: ${clientAddress}`, 14, propBodyY + 17)
      let pdfRefY = propBodyY + (clientAddress ? 24 : 17)
      doc.text(`Date: ${new Date().toLocaleDateString()}`, 14, pdfRefY)
      pdfRefY += 7
      if (proposal?.quote_number) { doc.text(`Quote #: ${proposal.quote_number}`, 14, pdfRefY); pdfRefY += 7 }
      if (proposal?.contract_number) { doc.text(`Contract #: ${proposal.contract_number}`, 14, pdfRefY); pdfRefY += 7 }
      if (proposal?.quote_expires_at) { doc.text(`Valid Until: ${new Date(proposal.quote_expires_at + 'T00:00:00').toLocaleDateString()}`, 14, pdfRefY); pdfRefY += 7 }

      const repLines = []
      if (proposal?.rep_name) repLines.push(`Rep: ${proposal.rep_name}`)
      if (proposal?.rep_title) repLines.push(proposal.rep_title)
      if (proposal?.rep_email) repLines.push(proposal.rep_email)
      if (proposal?.rep_phone) repLines.push(proposal.rep_phone)
      if (repLines.length > 0) {
        doc.setFontSize(9); doc.setFont(pdfFont, 'normal'); doc.setTextColor(100, 100, 100)
        repLines.forEach((ln, i) => doc.text(ln, pageWidth - 14, propBodyY + 10 + i * 7, { align: 'right' }))
      }

      yPos = Math.max(propBodyY + 37, pdfRefY + 5)
      } // end else (non-full-logo styles)
    }
    const lineH = 5
    const textMargin = 20

    const renderTextSection = (title, text) => {
      if (yPos + 24 > pageHeight - textMargin) { doc.addPage(); yPos = 20 }
      doc.setFontSize(13); doc.setFont(pdfFont, 'bold')
      doc.setTextColor(HEAD_RGB[0], HEAD_RGB[1], HEAD_RGB[2])
      doc.text(title, 14, yPos)
      yPos += 8
      doc.setTextColor(60, 60, 60)
      yPos = renderHtmlToPdf(doc, text, { x: 14, startY: yPos, maxWidth: pageWidth - 28, fontSize: 10, lineH, pageH: pageHeight, font: pdfFont })
      yPos += 10
    }

    if (profile?.about_us) {
      renderTextSection('About Us', profile.about_us)
    }

    if (p?.scope_of_work) {
      // Strip legacy AI-generated markdown markers; HTML content passes through unchanged
      const isHtml = /<[a-z][\s\S]*>/i.test(p.scope_of_work)
      const cleanSOW = isHtml ? p.scope_of_work : p.scope_of_work.replace(/^\*\*Scope of Work\*\*\s*/i, '').replace(/\*\*(.*?)\*\*/g, '$1').trim()
      renderTextSection('Scope of Work', cleanSOW)
    }

    const isLumpSum = p?.hide_material_prices || p?.lump_sum_pricing

    if (lineItems.length > 0) {
      // Start pricing on a new page if we're past the halfway point — avoids orphaned headings
      if (yPos > pageHeight * 0.55) { doc.addPage(); yPos = 20 }
      if (!isCleanQuote) {
        doc.setFontSize(13); doc.setFont(pdfFont, 'bold'); doc.setTextColor(HEAD_RGB[0], HEAD_RGB[1], HEAD_RGB[2])
        doc.text('Materials & Pricing', 14, yPos)
        yPos += 6
      }
      // Manufacturer partner quote: name the tier (and registered deal) above the table — in the
      // clean layout it's already in the Project bar, unless a cover page replaced that header
      const tierPdf = !isLumpSum && activeTier
      if (tierPdf && (!isCleanQuote || p?.show_cover_page)) {
        const reg = partnerPricing.deal_reg_number || dealRegPoints
          ? ` · Registered deal${partnerPricing.deal_reg_number ? ` #${partnerPricing.deal_reg_number}` : ''}${dealRegPoints ? ` (+${dealRegPoints}% off MSRP)` : ''}`
          : ''
        doc.setFontSize(9); doc.setFont(pdfFont, 'normal'); doc.setTextColor(80, 80, 80)
        doc.text(`Partner tier: ${activeTier.name}${reg}`, 14, yPos)
        yPos += 5
      }
      const materialsTotal = lineItems.reduce((sum, item) => sum + (item.customer_price_total || 0), 0)
      const showMsrpCol = p?.show_msrp && features.msrp
      const showCompliance = features.complianceFields && !!p?.show_compliance
      const fmtMoney = (v) => `$${(v || 0).toLocaleString('en-US', isCleanQuote ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { minimumFractionDigits: 2 })}`
      const complianceCols = showCompliance ? ['Lead Time', 'COO', 'Berry'] : []
      const fmtPct = (item) => { const d = lineDiscount(item); return d == null ? '—' : `${d}%` }
      const pdfHead = isLumpSum
        ? [['Item', 'Part #', 'Qty', ...complianceCols]]
        : tierPdf
          ? [['Item', 'Part #', 'Qty', 'MSRP', 'Discount', 'Dealer Price', 'Total', ...complianceCols]]
        : showMsrpCol
          ? [['Item', 'Part #', 'Qty', 'MSRP', 'Unit Price', 'Total', ...complianceCols]]
          : [['Item', 'Part #', 'Qty', 'Unit Price', 'Total', ...complianceCols]]
      const complianceRow = (item) => showCompliance ? [item.lead_time || '—', item.country_of_origin || '—', item.berry_compliance || '—'] : []
      // Part # links to the catalog product's spec sheet when it has one (blue + clickable); plain text otherwise
      const specMap = await fetchSpecSheetMap(proposal?.org_id, lineItems.map(i => i.part_number_sku))
      const partCell = (item) => pdfPartCell(item.part_number_sku || '—', item.part_number_sku ? specUrlFor(specMap, item.part_number_sku) : null)
      const pdfRow = (item) => isLumpSum
        ? [item.item_name, partCell(item), item.quantity, ...complianceRow(item)]
        : tierPdf
          ? [item.item_name, partCell(item), item.quantity, item.msrp_unit ? fmtMoney(item.msrp_unit) : '—', fmtPct(item), fmtMoney(item.customer_price_unit), fmtMoney(item.customer_price_total), ...complianceRow(item)]
        : showMsrpCol
          ? [item.item_name, partCell(item), item.quantity, item.msrp_unit ? fmtMoney(item.msrp_unit) : '—', fmtMoney(item.customer_price_unit), fmtMoney(item.customer_price_total), ...complianceRow(item)]
          : [item.item_name, partCell(item), item.quantity, fmtMoney(item.customer_price_unit), fmtMoney(item.customer_price_total), ...complianceRow(item)]
      // Clean manufacturer layout: Qty first, one Item cell with the bold Part # (blue + clickable when it has a
      // spec sheet) over the item name, money right-aligned
      // Full product description from the Catalog / Product Library (by part number), under the item name
      const descMap = isCleanQuote ? await fetchDescriptionMap(proposal?.org_id, lineItems.map(i => i.part_number_sku)) : new Map()
      const mfrItemCell = (item) => {
        const part = String(item.part_number_sku || '').trim()
        const name = String(item.item_name || '').trim()
        let desc = part ? (descriptionFor(descMap, part) || '') : ''
        if (desc.toLowerCase() === name.toLowerCase()) desc = ''
        return { content: [part, name, desc].filter(Boolean).join('\n') || '—', stackPart: part, stackName: name, stackDesc: desc, partUrl: part ? specUrlFor(specMap, part) : null }
      }
      const mfrHead = isLumpSum
        ? [['Qty', 'Item', ...complianceCols]]
        : tierPdf
          ? [['Qty', 'Item', 'MSRP', 'Discount', 'Dealer Price', 'Amount', ...complianceCols]]
        : showMsrpCol
          ? [['Qty', 'Item', 'MSRP', 'Unit Price', 'Amount', ...complianceCols]]
          : [['Qty', 'Item', 'Unit Price', 'Amount', ...complianceCols]]
      const mfrRow = (item) => isLumpSum
        ? [item.quantity, mfrItemCell(item), ...complianceRow(item)]
        : tierPdf
          ? [item.quantity, mfrItemCell(item), item.msrp_unit ? fmtMoney(item.msrp_unit) : '—', fmtPct(item), fmtMoney(item.customer_price_unit), fmtMoney(item.customer_price_total), ...complianceRow(item)]
        : showMsrpCol
          ? [item.quantity, mfrItemCell(item), item.msrp_unit ? fmtMoney(item.msrp_unit) : '—', fmtMoney(item.customer_price_unit), fmtMoney(item.customer_price_total), ...complianceRow(item)]
          : [item.quantity, mfrItemCell(item), fmtMoney(item.customer_price_unit), fmtMoney(item.customer_price_total), ...complianceRow(item)]
      const mfrMoneyEnd = mfrHead[0].length - complianceCols.length
      const emptyFiller = isCleanQuote
        ? (isLumpSum ? 1 : tierPdf ? 4 : showMsrpCol ? 3 : 2)
        : (isLumpSum ? 1 : tierPdf ? 5 : showMsrpCol ? 4 : 3)
      const pdfFoot = (total) => [['', ...Array(emptyFiller - 1).fill(''), 'Section Total', fmtMoney(total)]]
      const pdfMatFoot = (total) => [['', ...Array(emptyFiller - 1).fill(''), 'Materials Total', fmtMoney(total)]]
      const tableStyles = { theme: freshPdfStriped ? 'striped' : 'plain', headStyles: { fillColor: hdrFill, textColor: hdrText }, footStyles: { fillColor: hdrFill, textColor: hdrText, fontStyle: 'bold' }, alternateRowStyles: freshPdfStriped ? { fillColor: [245, 245, 245] } : { fillColor: [255, 255, 255] }, styles: { fontSize: 9 }, showFoot: 'lastPage', didDrawCell: pdfLinkHook(doc) }
      // Clean item cell: part # + item name at 9pt, description a size smaller. Measured here so the row
      // height fits the real text (autoTable alone would size everything at one font size).
      const STACK_FS = 9, DESC_FS = 8, DESC_GAP = 0.6
      const lineH = (fs) => fs * doc.getLineHeightFactor() / doc.internal.scaleFactor
      const measureStack = (r, w) => {
        doc.setFontSize(STACK_FS)
        doc.setFont(pdfFont, 'bold'); const part = r.stackPart ? doc.splitTextToSize(r.stackPart, w) : []
        doc.setFont(pdfFont, 'normal'); const name = r.stackName ? doc.splitTextToSize(r.stackName, w) : []
        doc.setFontSize(DESC_FS); const desc = r.stackDesc ? doc.splitTextToSize(r.stackDesc, w) : []
        const lh = lineH(STACK_FS), dlh = lineH(DESC_FS)
        const height = Math.max(1, part.length + name.length) * lh + (desc.length ? DESC_GAP + desc.length * dlh : 0)
        return { part, name, desc, lh, dlh, height }
      }
      // Material tables only (labor tables keep tableStyles)
      const matTableStyles = !isCleanQuote ? tableStyles : {
        theme: 'plain',
        headStyles: { fillColor: MFR_STRONG, textColor: MFR_STRONG_TXT, fontStyle: 'normal', fontSize: 10 },
        footStyles: { fillColor: MFR_GREY, textColor: [30, 30, 30], fontStyle: 'bold' },
        styles: { fontSize: 9, textColor: [40, 40, 40], valign: 'top', cellPadding: { top: 3, bottom: 3, left: 2.5, right: 2.5 }, lineColor: [225, 225, 225], lineWidth: { bottom: 0.2 } },
        columnStyles: { 0: { cellWidth: 14 } },
        margin: { left: 14, right: 14, bottom: 18 },
        rowPageBreak: 'avoid',
        showFoot: 'lastPage',
        didParseCell: (d) => {
          const i = d.column.index
          if (i === 0) d.cell.styles.halign = 'center'
          else if (i >= 2 && i < mfrMoneyEnd) d.cell.styles.halign = 'right'
        },
        willDrawCell: (d) => { if (d.section === 'body' && d.cell.raw?.stackPart !== undefined) d.cell.text = [] },
        didDrawCell: (d) => {
          const r = d.section === 'body' && d.cell.raw
          if (!r || r.stackPart === undefined) return
          const c = d.cell
          const x = c.x + c.padding('left'), w = c.width - c.padding('left') - c.padding('right')
          const m = measureStack(r, w)
          let ty = c.y + c.padding('top')
          if (!r.stackPart && !r.stackName && !r.stackDesc) { doc.setFont(pdfFont, 'normal'); doc.setFontSize(STACK_FS); doc.setTextColor(40, 40, 40); doc.text('—', x, ty, { baseline: 'top' }); return }
          doc.setFontSize(STACK_FS)
          if (m.part.length) {
            doc.setFont(pdfFont, 'bold')
            if (r.partUrl) doc.setTextColor(PDF_LINK_RGB[0], PDF_LINK_RGB[1], PDF_LINK_RGB[2]); else doc.setTextColor(30, 30, 30)
            for (const ln of m.part) {
              doc.text(ln, x, ty, { baseline: 'top' })
              if (r.partUrl) doc.link(x, ty, doc.getTextWidth(ln), m.lh, { url: r.partUrl })
              ty += m.lh
            }
          }
          if (m.name.length) {
            doc.setFont(pdfFont, 'normal'); doc.setTextColor(60, 60, 60)
            for (const ln of m.name) { doc.text(ln, x, ty, { baseline: 'top' }); ty += m.lh }
          }
          if (m.desc.length) {
            ty += DESC_GAP
            doc.setFont(pdfFont, 'normal'); doc.setFontSize(DESC_FS); doc.setTextColor(115, 115, 115)
            for (const ln of m.desc) { doc.text(ln, x, ty, { baseline: 'top' }); ty += m.dlh }
          }
        },
      }
      // Clean: keep multi-word headers ("Dealer Price", "Lead Time") on one line so the header bar stays slim —
      // a non-breaking space stops autoTable wrapping them and sizes the column to fit
      const matHead = isCleanQuote ? mfrHead.map(row => row.map(t => typeof t === 'string' ? t.replace(/ /g, '\u00A0') : t)) : pdfHead
      const matRow = isCleanQuote ? mfrRow : pdfRow
      // Clean: a quick layout pass on a scratch page fixes the column widths, then each item row gets the
      // height its stacked text needs at those widths. Classic tables draw as before.
      const drawMatTable = (opts) => {
        if (!isCleanQuote) { autoTable(doc, opts); return }
        const probe = new jsPDF()
        autoTable(probe, { ...opts, startY: 10, willDrawCell: undefined, didDrawCell: undefined })
        const widths = probe.lastAutoTable.columns.map(c => c.width)
        const columnStyles = {}
        widths.forEach((w, i) => { columnStyles[i] = { ...(opts.columnStyles?.[i] || {}), cellWidth: w } })
        autoTable(doc, {
          ...opts, columnStyles,
          didParseCell: (d) => {
            opts.didParseCell?.(d)
            const r = d.section === 'body' && d.cell.raw
            if (!r || r.stackPart === undefined) return
            const pad = d.cell.styles.cellPadding
            const w = widths[d.column.index] - (pad?.left ?? 2.5) - (pad?.right ?? 2.5)
            d.cell.styles.minCellHeight = measureStack(r, w).height + (pad?.top ?? 3) + (pad?.bottom ?? 3)
            d.cell.text = ['']
          },
        })
      }

      const renderPdfSection = (section) => {
        const secItems = lineItems.filter(l => l.section_id === section.id)
        const secLabor = section.include_labor ? (section.labor_items || []).filter(l => l.role) : []
        if (secItems.length === 0 && secLabor.length === 0) return
        const secMatTotal = secItems.reduce((s, i) => s + (i.customer_price_total || 0), 0)
        const secLaborTotal = secLabor.reduce((s, l) => s + (parseFloat(l.customer_price) || 0), 0)
        const secTotal = secMatTotal + secLaborTotal
        if (yPos + 40 > pageHeight - 20) { doc.addPage(); yPos = 20 }
        doc.setFillColor(hdrFill[0], hdrFill[1], hdrFill[2])
        doc.rect(14, yPos, pageWidth - 28, 8, 'F')
        doc.setFontSize(10); doc.setFont(pdfFont, 'bold'); doc.setTextColor(hdrText[0], hdrText[1], hdrText[2])
        doc.text(section.name || 'Untitled Section', 17, yPos + 5.5)
        yPos += 10
        if (secItems.length > 0) {
          drawMatTable({ startY: yPos, head: matHead, body: secItems.map(matRow), ...matTableStyles, showFoot: false })
          yPos = doc.lastAutoTable.finalY + 4
        }
        if (secLabor.length > 0) {
          if (p?.lump_sum_labor) {
            const secLaborAmt = secLabor.reduce((s, l) => s + (parseFloat(l.customer_price) || 0), 0)
            doc.setFontSize(9); doc.setFont(pdfFont, 'normal'); doc.setTextColor(80, 80, 80)
            doc.text('Labor', 17, yPos + 4)
            doc.setFont(pdfFont, 'bold'); doc.setTextColor(30, 30, 30)
            doc.text(`$${secLaborAmt.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, pageWidth - 14, yPos + 4, { align: 'right' })
            yPos += 8
          } else {
            doc.setFontSize(8); doc.setFont(pdfFont, 'bold'); doc.setTextColor(100, 100, 100)
            doc.text('Section Labor', 14, yPos + 4); yPos += 6
            const lHead = p?.hide_labor_breakdown ? [['Role', 'Qty', 'Unit']] : [['Role', 'Qty', 'Unit', 'Total Labor']]
            const lRow = (l) => p?.hide_labor_breakdown
              ? [l.role, l.quantity, l.unit || 'hr']
              : [l.role, l.quantity, l.unit || 'hr', `$${(parseFloat(l.customer_price) || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`]
            autoTable(doc, { startY: yPos, head: lHead, body: secLabor.map(lRow), ...tableStyles, showFoot: false })
            yPos = doc.lastAutoTable.finalY + 4
          }
        }
        if (!isLumpSum) {
          doc.setFontSize(9); doc.setFont(pdfFont, 'bold'); doc.setTextColor(HEAD_RGB[0], HEAD_RGB[1], HEAD_RGB[2])
          doc.text(`${section.name || 'Section'} Total: $${secTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, pageWidth - 14, yPos, { align: 'right' })
          yPos += 8
        }
      }

      if (sections.length > 0) {
        // Unsectioned items first
        const unsectioned = lineItems.filter(l => !l.section_id)
        if (unsectioned.length > 0) {
          if (yPos + 40 > pageHeight - 20) { doc.addPage(); yPos = 20 }
          doc.setFontSize(10); doc.setFont(pdfFont, 'bold'); doc.setTextColor(HEAD_RGB[0], HEAD_RGB[1], HEAD_RGB[2])
          doc.text('General', 14, yPos + 4)
          doc.setDrawColor(RULE_RGB[0], RULE_RGB[1], RULE_RGB[2])
          doc.line(14, yPos + 6, pageWidth - 14, yPos + 6)
          yPos += 8
          const unsecTotal = unsectioned.reduce((s, i) => s + (i.customer_price_total || 0), 0)
          drawMatTable({ startY: yPos, head: matHead, body: unsectioned.map(matRow), ...(isLumpSum ? {} : { foot: pdfFoot(unsecTotal) }), ...matTableStyles })
          yPos = doc.lastAutoTable.finalY + 8
        }

        if (proposalLocations.length > 0) {
          // Grouped by location
          for (const loc of proposalLocations) {
            const locSections = sections.filter(s => s.proposal_location_id === loc.id)
            if (locSections.length === 0) continue
            const locMat = locSections.reduce((sum, s) => sum + lineItems.filter(l => l.section_id === s.id).reduce((ss, l) => ss + (l.customer_price_total || 0), 0), 0)
            const locLab = locSections.reduce((sum, s) => sum + (s.include_labor ? (s.labor_items || []).reduce((ss, l) => ss + (parseFloat(l.customer_price) || 0), 0) : 0), 0)
            const locTotal = locMat + locLab
            // Location header — large text, no background fill
            const locAddrParts = [loc.address, loc.city, loc.state].filter(Boolean)
            if (yPos + 50 > pageHeight - 20) { doc.addPage(); yPos = 20 }
            doc.setFontSize(14); doc.setFont(pdfFont, 'bold'); doc.setTextColor(HEAD_RGB[0], HEAD_RGB[1], HEAD_RGB[2])
            doc.text(loc.name || 'Unnamed Location', 14, yPos + 6)
            yPos += 9
            if (locAddrParts.length > 0) {
              doc.setFontSize(9); doc.setFont(pdfFont, 'normal'); doc.setTextColor(100, 100, 100)
              doc.text(locAddrParts.join(', '), 14, yPos)
              yPos += 6
            }
            doc.setDrawColor(RULE_RGB[0], RULE_RGB[1], RULE_RGB[2])
            doc.line(14, yPos, pageWidth - 14, yPos)
            yPos += 5
            for (const section of locSections) renderPdfSection(section)
            if (!isLumpSum) {
              doc.setFontSize(10); doc.setFont(pdfFont, 'bold'); doc.setTextColor(HEAD_RGB[0], HEAD_RGB[1], HEAD_RGB[2])
              doc.text(`${loc.name || 'Location'} Total: $${locTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, pageWidth - 14, yPos, { align: 'right' })
              doc.setDrawColor(RULE_RGB[0], RULE_RGB[1], RULE_RGB[2])
              doc.line(pageWidth - 80, yPos + 2, pageWidth - 14, yPos + 2)
              yPos += 10
            }
          }
          // Sections with no location
          for (const section of sections.filter(s => !s.proposal_location_id)) renderPdfSection(section)
        } else {
          // Flat — no locations
          for (const section of sections) renderPdfSection(section)
        }
      } else {
        // No sections — original flat render
        drawMatTable({ startY: yPos, head: matHead, body: lineItems.map(matRow), ...(isLumpSum || isCleanQuote ? {} : { foot: pdfMatFoot(materialsTotal) }), ...matTableStyles })  // Clean: the Subtotal below covers it
      }
    }


    if (p?.lump_sum_labor && proposalLaborTotal > 0 && pdfLaborItems.some(l => l.role)) {
      const generalLaborHours = pdfLaborItems.filter(l => l.role).reduce((s, l) => s + (parseFloat(l.quantity) || 0), 0)
      const tableEnd = sections.length > 0 ? yPos + 6 : (doc.lastAutoTable ? doc.lastAutoTable.finalY + 12 : yPos + 12)
      doc.setFontSize(13); doc.setFont(pdfFont, 'bold'); doc.setTextColor(HEAD_RGB[0], HEAD_RGB[1], HEAD_RGB[2])
      doc.text('Labor', 14, tableEnd)
      autoTable(doc, {
        startY: tableEnd + 6,
        theme: freshPdfStriped ? 'striped' : 'plain',
        head: [['Description', 'Quantity', 'Total']],
        body: [['Labor', '', `$${proposalLaborTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`]],
        headStyles: { fillColor: hdrFill, textColor: hdrText },
        columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' } },
        didParseCell: (data) => { if (data.section === 'head' && data.column.index > 0) data.cell.styles.halign = 'right' },
        alternateRowStyles: freshPdfStriped ? { fillColor: [245, 245, 245] } : { fillColor: [255, 255, 255] }, styles: { fontSize: 9 },
      })
      yPos = doc.lastAutoTable.finalY + 8
    } else if (pdfLaborItems.length > 0 && pdfLaborItems.some(l => l.role)) {
      const tableEnd = sections.length > 0 ? yPos + 6 : (doc.lastAutoTable ? doc.lastAutoTable.finalY + 12 : yPos + 12)
      doc.setFontSize(13); doc.setFont(pdfFont, 'bold'); doc.setTextColor(HEAD_RGB[0], HEAD_RGB[1], HEAD_RGB[2])
      doc.text('Labor', 14, tableEnd)
      const namedLaborItems = pdfLaborItems.filter(l => l.role)
      const namedLaborTotal = namedLaborItems.reduce((sum, l) => sum + (parseFloat(l.customer_price) || 0), 0)
      if (p?.hide_labor_breakdown) {
        autoTable(doc, {
          startY: tableEnd + 6,
          theme: freshPdfStriped ? 'striped' : 'plain',
          head: [['Role', 'Qty', 'Unit']],
          body: namedLaborItems.map(l => [l.role, l.quantity, l.unit || 'hr']),
          ...(!isLumpSum ? { foot: [['', '', `Total Labor: $${namedLaborTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`]], footStyles: { fillColor: hdrFill, textColor: hdrText, fontStyle: 'bold' }, showFoot: 'lastPage' } : {}),
          headStyles: { fillColor: hdrFill, textColor: hdrText },
          alternateRowStyles: freshPdfStriped ? { fillColor: [245, 245, 245] } : { fillColor: [255, 255, 255] }, styles: { fontSize: 9 },
        })
      } else {
        autoTable(doc, {
          startY: tableEnd + 6,
          theme: freshPdfStriped ? 'striped' : 'plain',
          head: [['Role', 'Qty', 'Unit', 'Total Labor']],
          body: namedLaborItems.map(l => [l.role, l.quantity, l.unit || 'hr', `$${(parseFloat(l.customer_price) || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`]),
          foot: [['', '', 'Total Labor', `$${namedLaborTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`]],
          headStyles: { fillColor: hdrFill, textColor: hdrText },
          footStyles: { fillColor: hdrFill, textColor: hdrText, fontStyle: 'bold' },
          alternateRowStyles: freshPdfStriped ? { fillColor: [245, 245, 245] } : { fillColor: [255, 255, 255] }, styles: { fontSize: 9 }, showFoot: 'lastPage'
        })
      }
      yPos = doc.lastAutoTable.finalY + 8
    } else {
      yPos = sections.length > 0 ? yPos + 4 : (doc.lastAutoTable ? doc.lastAutoTable.finalY + 10 : yPos + 10)
    }

    // Grand total summary — always on customer copies (hidden unit prices still get totals); only the Installer Copy has no pricing
    if (!forceHidePricing && (lineItems.length > 0 || allLaborTotal > 0)) {
      const pageHeight = doc.internal.pageSize.getHeight()
      const shippingLines = [...sections.filter(s => parseFloat(s.shipping_fee) > 0).map(s => ({ label: s.shipping_description || `Shipping — ${s.name}`, amt: parseFloat(s.shipping_fee) })), ...(pdfShippingFee > 0 ? [{ label: p?.shipping_description || 'Shipping & Handling', amt: pdfShippingFee }] : [])]
      const summaryHeight = 16 + (allLaborTotal > 0 ? 7 : 0) + (pdfTaxRate > 0 ? 7 : 0) + shippingLines.length * 7 + 12
      if (yPos + summaryHeight > pageHeight - 20) { doc.addPage(); yPos = 20 }
      const summaryX = pageWidth - 96
      const sumRight = isCleanQuote ? pageWidth - 16 : pageWidth - 14  // Clean: line up with the Total bar's amount
      const sumMoney = (v) => `$${(v || 0).toLocaleString('en-US', isCleanQuote ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { minimumFractionDigits: 2 })}`
      doc.setDrawColor(200, 200, 200)
      doc.line(summaryX, yPos, pageWidth - 14, yPos)
      yPos += 6
      doc.setFontSize(10); doc.setFont(pdfFont, 'normal'); doc.setTextColor(60, 60, 60)
      doc.text(isCleanQuote ? 'Subtotal:' : 'Materials Total:', summaryX, yPos)
      doc.text(sumMoney(pdfMaterialsTotal), sumRight, yPos, { align: 'right' })
      yPos += 7
      if (allLaborTotal > 0) {
        doc.text('Labor Total:', summaryX, yPos)
        doc.text(sumMoney(allLaborTotal), sumRight, yPos, { align: 'right' })
        yPos += 7
      }
      if (pdfTaxRate > 0) {
        doc.text(`Tax (${pdfTaxRate}% on materials):`, summaryX, yPos)
        doc.text(sumMoney(pdfTaxAmount), sumRight, yPos, { align: 'right' })
        yPos += 7
      }
      for (const sl of shippingLines) {
        doc.text(`${sl.label}:`, summaryX, yPos)
        doc.text(sumMoney(sl.amt), sumRight, yPos, { align: 'right' })
        yPos += 7
      }
      if (isCleanQuote) {
        // Grey Total bar
        doc.setFillColor(MFR_STRONG[0], MFR_STRONG[1], MFR_STRONG[2])
        doc.rect(summaryX - 4, yPos - 3, pageWidth - 14 - (summaryX - 4), 9, 'F')
        const totTxt = freshColorHeaders ? MFR_STRONG_TXT : [30, 30, 30]
        doc.setFontSize(11); doc.setFont(pdfFont, 'bold'); doc.setTextColor(totTxt[0], totTxt[1], totTxt[2])
        doc.text('Total', summaryX, yPos + 3)
        doc.text(`$${grandTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, pageWidth - 16, yPos + 3, { align: 'right' })
      } else {
      doc.setDrawColor(RULE_RGB[0], RULE_RGB[1], RULE_RGB[2])
      doc.line(summaryX, yPos - 2, pageWidth - 14, yPos - 2)
      doc.setFontSize(11); doc.setFont(pdfFont, 'bold'); doc.setTextColor(HEAD_RGB[0], HEAD_RGB[1], HEAD_RGB[2])
      doc.text('Grand Total:', summaryX, yPos + 4)
      doc.setTextColor(200, 98, 42)
      doc.text(`$${grandTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, pageWidth - 14, yPos + 4, { align: 'right' })
      }
    }

    const renderSignatureBlock = (doc, startY) => {
      doc.setFontSize(13); doc.setFont(pdfFont, 'bold'); doc.setTextColor(HEAD_RGB[0], HEAD_RGB[1], HEAD_RGB[2])
      doc.text('Accepted and Agreed', 14, startY)
      doc.setFontSize(10); doc.setFont(pdfFont, 'normal'); doc.setTextColor(60, 60, 60); doc.setDrawColor(180, 180, 180)
      const s1 = startY + 18
      doc.text('Client Signature:', 14, s1); doc.line(50, s1, 140, s1)
      doc.text('Date:', 150, s1); doc.line(163, s1, pageWidth - 14, s1)
      const s2 = s1 + 20; doc.text('Printed Name:', 14, s2); doc.line(50, s2, pageWidth - 14, s2)
      const s3 = s2 + 20; doc.text('Title:', 14, s3); doc.line(30, s3, pageWidth - 14, s3)
    }

    // Signature always appears right after pricing — before T&C and Warranty
    let sigY = yPos + 20
    if (sigY + 70 > pageHeight - (isCleanQuote ? 16 : 0)) { doc.addPage(); sigY = 20 }  // clean layout keeps clear of the page footer
    renderSignatureBlock(doc, sigY)

    const pdfWarrantyTemplates = freshOrg?.warranty_templates || profile?.organizations?.warranty_templates || []
    const pdfSelectedTemplate = pdfWarrantyTemplates.find(t => t.id === p?.warranty_template_id)
    const pdfEffectiveTerms = p?.show_terms !== false ? (p?.terms_text || profile?.terms_and_conditions) : null
    const pdfEffectiveWarranty = p?.show_warranty !== false ? (p?.warranty_text || pdfSelectedTemplate?.text || null) : null
    const pdfTcFontSize = p?.tc_font_size || 9
    const pdfLineH = pdfTcFontSize * 0.5

    const renderTextBlock = (title, text, startY) => {
      let ty = startY
      doc.setFontSize(13); doc.setFont(pdfFont, 'bold'); doc.setTextColor(HEAD_RGB[0], HEAD_RGB[1], HEAD_RGB[2])
      doc.text(title, 14, ty); ty += 12
      doc.setTextColor(60, 60, 60)
      ty = renderHtmlToPdf(doc, text, { x: 14, startY: ty, maxWidth: pageWidth - 28, fontSize: pdfTcFontSize, lineH: pdfLineH, pageH: pageHeight, font: pdfFont })
      return ty
    }

    if (pdfEffectiveTerms || pdfEffectiveWarranty) {
      doc.addPage()
      let ty = 20
      if (pdfEffectiveTerms) {
        ty = renderTextBlock('Terms and Conditions', pdfEffectiveTerms, ty)
        ty += 10
      }
      if (pdfEffectiveWarranty) {
        if (ty > 30 && ty + 40 > pageHeight) { doc.addPage(); ty = 20 }
        renderTextBlock('Warranty', pdfEffectiveWarranty, ty)
      }
    }

    for (const slaC of slaContracts) {
      doc.addPage()
      doc.setFontSize(13); doc.setFont(pdfFont, 'bold'); doc.setTextColor(HEAD_RGB[0], HEAD_RGB[1], HEAD_RGB[2])
      doc.text(slaC.name || 'Service Level Agreement', 14, 20)
      doc.setDrawColor(RULE_RGB[0], RULE_RGB[1], RULE_RGB[2])
      doc.line(14, 24, pageWidth - 14, 24)
      let slaY = 34
      doc.setFontSize(9); doc.setFont(pdfFont, 'bold'); doc.setTextColor(60, 60, 60)
      const slaDetails = [
        slaC.response_time_hours ? ['Response Time', `${slaC.response_time_hours} hours`] : null,
        ['Billing', slaC.billing_frequency || 'Quarterly'],
        ['Labor Rate', `$${slaC.labor_rate || 100}/hr`],
        slaC.emergency_rate ? ['Emergency Rate', `$${slaC.emergency_rate}/hr`] : null,
        slaC.maintenance_calls_per_year > 0 ? ['Maintenance Visits', `${slaC.maintenance_calls_per_year}/year included`] : null,
        slaC.initial_fee > 0 ? ['Initial Fee', `$${slaC.initial_fee} (billed with job)`] : null,
        slaC.recurring_fee > 0 ? ['Recurring Fee', `$${slaC.recurring_fee} (${slaC.billing_frequency || 'Quarterly'})`] : null,
        slaC.start_date ? ['Term', `${new Date(slaC.start_date).toLocaleDateString()} – ${slaC.end_date ? new Date(slaC.end_date).toLocaleDateString() : 'TBD'}`] : null,
        slaC.auto_renew ? ['Auto-Renew', 'Yes'] : null,
      ].filter(Boolean)
      slaDetails.forEach(([label, value]) => {
        doc.setFont(pdfFont, 'bold'); doc.text(`${label}:`, 14, slaY)
        doc.setFont(pdfFont, 'normal'); doc.text(value, 70, slaY)
        slaY += 7
      })
      if (slaC.body) {
        slaY += 4
        doc.setFont(pdfFont, 'normal'); doc.setFontSize(9); doc.setTextColor(60, 60, 60)
        const resolvedSLABody = slaC.body
          .replace(/\{\{companyName\}\}/g, profile?.company_name || proposal?.company || '')
          .replace(/\{\{clientName\}\}/g, proposal?.company || '')
          .replace(/\{\{proposalName\}\}/g, proposal?.proposal_name || '')
          .replace(/\{\{tierName\}\}/g, slaC.tier_name || slaC.name || '')
          .replace(/\{\{responseTime\}\}/g, slaC.response_time_hours ? `${slaC.response_time_hours} hours` : 'as scheduled')
          .replace(/\{\{billingFrequency\}\}/g, slaC.billing_frequency || 'Quarterly')
          .replace(/\{\{laborRate\}\}/g, `${slaC.labor_rate || 100}`)
          .replace(/\{\{emergencyRate\}\}/g, `${slaC.emergency_rate || 150}`)
          .replace(/\{\{maintenanceCalls\}\}/g, `${slaC.maintenance_calls_per_year || 0}`)
          .replace(/\{\{initialFee\}\}/g, `${slaC.initial_fee || 0}`)
          .replace(/\{\{recurringFee\}\}/g, `${slaC.recurring_fee || 0}`)
        const bodyLines = doc.splitTextToSize(resolvedSLABody, pageWidth - 28)
        doc.text(bodyLines, 14, slaY)
        slaY += bodyLines.length * 4.5 + 10
      } else { slaY += 10 }
      doc.setFontSize(11); doc.setFont(pdfFont, 'bold'); doc.setTextColor(HEAD_RGB[0], HEAD_RGB[1], HEAD_RGB[2])
      doc.text('Service Agreement Acceptance', 14, slaY)
      doc.setFontSize(9); doc.setFont(pdfFont, 'normal'); doc.setTextColor(60, 60, 60); doc.setDrawColor(180, 180, 180)
      const ss1 = slaY + 14
      doc.text('Client Signature:', 14, ss1); doc.line(50, ss1, 140, ss1)
      doc.text('Date:', 150, ss1); doc.line(163, ss1, pageWidth - 14, ss1)
      const ss2 = ss1 + 16; doc.text('Printed Name:', 14, ss2); doc.line(50, ss2, pageWidth - 14, ss2)
    }

    for (const monC of monitoringContracts) {
      doc.addPage()
      doc.setFontSize(13); doc.setFont(pdfFont, 'bold'); doc.setTextColor(HEAD_RGB[0], HEAD_RGB[1], HEAD_RGB[2])
      doc.text(monC.name || 'Monitoring Contract', 14, 20)
      doc.setDrawColor(RULE_RGB[0], RULE_RGB[1], RULE_RGB[2])
      doc.line(14, 24, pageWidth - 14, 24)
      let monY = 34
      doc.setFontSize(9); doc.setFont(pdfFont, 'bold'); doc.setTextColor(60, 60, 60)
      const monDetails = [
        ['Monthly Fee', `$${monC.monthly_fee || 49}/mo`],
        ['Monitored Systems', monC.monitored_systems || '—'],
        ['Billing Frequency', monC.billing_frequency || 'Monthly'],
        ['Escalation Contacts', monC.escalation_contacts || '2'],
        monC.start_date ? ['Term', `${new Date(monC.start_date).toLocaleDateString()} – ${monC.end_date ? new Date(monC.end_date).toLocaleDateString() : 'TBD'}`] : null,
        monC.auto_renew ? ['Auto-Renew', 'Yes'] : null,
      ].filter(Boolean)
      monDetails.forEach(([label, value]) => {
        doc.setFont(pdfFont, 'bold'); doc.text(`${label}:`, 14, monY)
        doc.setFont(pdfFont, 'normal'); doc.text(String(value), 70, monY)
        monY += 7
      })
      if (monC.body) {
        monY += 4
        doc.setFont(pdfFont, 'normal'); doc.setFontSize(9); doc.setTextColor(60, 60, 60)
        const resolvedMonBody = monC.body
          .replace(/\{\{companyName\}\}/g, profile?.company_name || proposal?.company || '')
          .replace(/\{\{clientName\}\}/g, proposal?.company || '')
          .replace(/\{\{proposalName\}\}/g, proposal?.proposal_name || '')
          .replace(/\{\{monthlyFee\}\}/g, `${monC.monthly_fee || 49}`)
          .replace(/\{\{monitoredSystems\}\}/g, monC.monitored_systems || '')
          .replace(/\{\{billingFrequency\}\}/g, monC.billing_frequency || 'Monthly')
          .replace(/\{\{escalationContacts\}\}/g, `${monC.escalation_contacts || 2}`)
        const monBodyLines = doc.splitTextToSize(resolvedMonBody, pageWidth - 28)
        doc.text(monBodyLines, 14, monY)
        monY += monBodyLines.length * 4.5 + 10
      } else { monY += 10 }
      doc.setFontSize(11); doc.setFont(pdfFont, 'bold'); doc.setTextColor(HEAD_RGB[0], HEAD_RGB[1], HEAD_RGB[2])
      doc.text('Monitoring Contract Acceptance', 14, monY)
      doc.setFontSize(9); doc.setFont(pdfFont, 'normal'); doc.setTextColor(60, 60, 60); doc.setDrawColor(180, 180, 180)
      const ms1 = monY + 14
      doc.text('Client Signature:', 14, ms1); doc.line(50, ms1, 140, ms1)
      doc.text('Date:', 150, ms1); doc.line(163, ms1, pageWidth - 14, ms1)
      const ms2 = ms1 + 16; doc.text('Printed Name:', 14, ms2); doc.line(50, ms2, pageWidth - 14, ms2)
    }

    if (photos && photos.length > 0) {
      doc.addPage()
      doc.setFontSize(13); doc.setFont(pdfFont, 'bold'); doc.setTextColor(HEAD_RGB[0], HEAD_RGB[1], HEAD_RGB[2])
      doc.text('Site Photos', 14, 20)
      doc.setDrawColor(RULE_RGB[0], RULE_RGB[1], RULE_RGB[2])
      doc.line(14, 23, pageWidth - 14, 23)
      let photoX = 14, photoY = 30
      const photoWidth = (pageWidth - 42) / 2
      const photoHeight = 60
      for (let i = 0; i < photos.length; i++) {
        try {
          const response = await fetch(photos[i].url)
          const blob = await response.blob()
          // Use canvas to normalize EXIF orientation
          const base64 = await new Promise(resolve => {
            const img = new Image()
            const _pdUrl = URL.createObjectURL(blob)
            img.onload = () => {
              URL.revokeObjectURL(_pdUrl)
              const canvas = document.createElement('canvas')
              canvas.width = img.naturalWidth
              canvas.height = img.naturalHeight
              const ctx = canvas.getContext('2d')
              ctx.drawImage(img, 0, 0)
              resolve(canvas.toDataURL('image/jpeg', 0.85))
            }
            img.onerror = () => { URL.revokeObjectURL(_pdUrl); resolve(null) }
            img.src = _pdUrl
          })
          doc.addImage(base64, 'JPEG', photoX, photoY, photoWidth, photoHeight)
          if (photos[i].caption) { doc.setFontSize(8); doc.setFont(pdfFont, 'normal'); doc.setTextColor(100, 100, 100); doc.text(photos[i].caption, photoX, photoY + photoHeight + 4, { maxWidth: photoWidth }) }
          if (i % 2 === 0) { photoX = photoX + photoWidth + 14 } else { photoX = 14; photoY = photoY + photoHeight + 16; if (photoY > 250) { doc.addPage(); photoY = 20 } }
        } catch (e) { console.error('Photo load error:', e) }
      }
    }

    // Clean layout: footer on every page (skips the cover page)
    if (isCleanQuote) {
      const pageCount = doc.getNumberOfPages()
      const firstPage = p?.show_cover_page ? 2 : 1
      const contact = proposal?.rep_email ? ` Questions? Contact ${proposal.rep_email}.` : ''
      for (let i = firstPage; i <= pageCount; i++) {
        doc.setPage(i)
        doc.setDrawColor(225, 225, 225); doc.setLineWidth(0.2); doc.line(14, pageHeight - 13, pageWidth - 14, pageHeight - 13)
        doc.setFont(pdfFont, 'normal'); doc.setFontSize(7.5); doc.setTextColor(130, 130, 130)
        doc.text(`Unless otherwise noted, all prices are in US dollars.${contact}`, 14, pageHeight - 8, { maxWidth: pageWidth - 80 })
        const pageLabel = `Page ${i - firstPage + 1} of ${pageCount - firstPage + 1}`
        doc.text(proposal?.quote_number ? `Quote #${proposal.quote_number}  ·  ${pageLabel}` : pageLabel, pageWidth - 14, pageHeight - 8, { align: 'right' })
      }
    }
    return doc
  }

  const sendProposal = async () => {
    if (!proposal?.client_email) { alert('No client email on this proposal.'); return }
    setSendingProposal(true)
    try {
      const pdfDoc = await generatePDFDoc()
      const pdfBase64 = pdfDoc.output('datauristring').split(',')[1]
      const { data: { session: currentSession } } = await supabase.auth.refreshSession()
      const res = await fetch('https://qxypaepvmtmkhbssedki.supabase.co/functions/v1/send-proposal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${currentSession?.access_token}` },
        body: JSON.stringify({
          proposalId: id, clientEmail: proposal.client_email, clientName: proposal.client_name || 'there',
          repName: proposal.rep_name || profile?.full_name || '', repEmail: proposal.rep_email || profile?.email || '',
          companyName: profile?.company_name || proposal.company || '', proposalName: proposal.proposal_name || 'Proposal',
          subject: sendForm.subject, message: sendForm.message, logoUrl: resolvedLogoUrl || null,
          primaryColor: profile?.primary_color || '#0F1C2E', pdfBase64
        })
      })
      const result = await res.json().catch(() => ({}))
      if (!res.ok || result.error) throw new Error(result.error || `the email service returned ${res.status}`)
      // The server stamps sent_at; mirror it here so the date shows without a reload
      setProposal(prev => ({ ...prev, status: 'Sent', sent_at: new Date().toISOString() }))
      logActivity(`Proposal sent to ${proposal.client_email}`)
      setShowSendModal(false)
      setSendForm({ subject: '', message: '' })
    } catch (err) { console.error('Send proposal error:', err); alert('Error sending proposal: ' + err.message) }
    setSendingProposal(false)
  }

  const fmt = (num) => num?.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) ?? '0.00'
  const categories = ['Electrical', 'Mechanical', 'Audio/Visual', 'Security', 'Networking', 'Material', 'Labor', 'Roofing Materials', 'Insulation', 'Windows & Doors', 'Flooring', 'Painting & Finishing', 'Plumbing', 'HVAC', 'Solar', 'Hardware', 'Other']

  if (loading) return <div className="min-h-screen bg-fp-inset flex items-center justify-center"><p className="text-fp-text">Loading...</p></div>

  return (
    <div className="flex min-h-screen bg-fp-inset">
      <Sidebar isAdmin={isAdmin} featureProposals={features.proposals} featureCRM={features.crm} />
      <div className="flex-1 p-6 space-y-6 min-w-0">
        {/* Read-only banner */}
        {!canEdit && (
          <div className="bg-yellow-900/20 border border-yellow-700/40 rounded-xl px-5 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <svg className="w-4 h-4 text-yellow-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"/>
              </svg>
              <p className="text-yellow-300 text-sm font-medium">
                You have view-only access to this quote. Ask the owner to add you as a collaborator to make changes.
              </p>
            </div>
          </div>
        )}

        {contractNotification && (
          <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl px-5 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-blue-400 text-lg">ℹ</span>
              <p className="text-blue-300 text-sm font-medium">{contractNotification}</p>
            </div>
            <button onClick={() => setContractNotification(null)} className="text-fp-muted hover:text-fp-text text-xl leading-none">×</button>
          </div>
        )}

        <ProposalHeader
          proposal={proposal} profile={profile} features={features} isAdmin={isAdmin}
          editingProposalName={editingProposalName} proposalNameDraft={proposalNameDraft}
          setProposalNameDraft={setProposalNameDraft} setEditingProposalName={setEditingProposalName}
          saveProposalName={saveProposalName}
          openEditClientModal={openEditClientModal} clientAddress={clientAddress} locationName={locationName}
          collaborators={collaborators} orgProfiles={orgProfiles}
          updateStatus={updateStatus} updateStage={updateStage} pipelineStages={pipelineStages} onUpdateRep={updateRep}
          editingQuoteNumber={editingQuoteNumber} quoteNumberDraft={quoteNumberDraft}
          setQuoteNumberDraft={setQuoteNumberDraft} quoteNumberError={quoteNumberError}
          setQuoteNumberError={setQuoteNumberError} saveQuoteNumber={saveQuoteNumber}
          setEditingQuoteNumber={setEditingQuoteNumber}
          editingContractNumber={editingContractNumber} contractNumberDraft={contractNumberDraft}
          setContractNumberDraft={setContractNumberDraft} saveContractNumber={saveContractNumber}
          setEditingContractNumber={setEditingContractNumber}
          requestedShipping={orgType === 'manufacturer' ? requestedShipping : null} updateRequestedShipping={orgType === 'manufacturer' ? updateRequestedShipping : null}
          updateCloseDate={updateCloseDate} updateQuoteExpiry={updateQuoteExpiry} updateSentAt={updateSentAt} updateTaxExempt={updateTaxExempt} updateTaxRate={updateTaxRate} updateIndustry={updateIndustry}
          onSaveDealAmount={saveDealAmount}
          setShowDealSummaryModal={setShowDealSummaryModal} setDealSummary={setDealSummary}
          setShowShareModal={setShowShareModal}
          setDeleteConfirmText={setDeleteConfirmText} setShowDeleteModal={setShowDeleteModal}
          onArchive={archiveProposal} onRestore={restoreProposal}
          onCreateRevision={createRevision}
          onDuplicate={() => setShowDuplicateModal(true)}
          linkedJob={orgType === 'manufacturer' ? null : linkedJob} onCreateJob={orgType === 'manufacturer' ? null : createLinkedJob}
          linkedOrder={orgType === 'manufacturer' ? linkedOrder : null} onCreateOrder={orgType === 'manufacturer' && canEdit && lineItems.length > 0 ? () => setShowOrderModal(true) : null}
          canEdit={canEdit}
        />

        {canEdit && (
          <div className="flex items-center justify-between bg-fp-card rounded-xl px-5 py-3">
            <div>
              <p className="text-fp-text text-sm font-semibold">Disable Follow-up Emails</p>
              <p className="text-fp-muted text-xs mt-0.5">Stop close-date reminder emails for this deal</p>
            </div>
            <button onClick={toggleDisableFollowupEmails}
              className={`w-11 h-6 rounded-full transition-colors relative flex-shrink-0 ${proposal?.disable_followup_emails ? 'bg-[#C8622A]' : 'bg-fp-border'}`}>
              <span className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-all ${proposal?.disable_followup_emails ? 'left-6' : 'left-1'}`} />
            </button>
          </div>
        )}

        <FollowupsPanel proposal={proposal} canEdit={canEdit} />

        {profile?.about_us && (
          <div className="bg-fp-card rounded-xl p-6 mb-6">
            <h3 className="text-fp-text font-bold text-lg mb-3">About Us</h3>
            <p className="text-fp-muted text-sm leading-relaxed whitespace-pre-wrap">{profile.about_us}</p>
          </div>
        )}

        <ScopeSection
          proposal={proposal} features={features} photos={photos}
          aiNotes={aiNotes} setAiNotes={setAiNotes}
          editingSOW={editingSOW} sowDraft={sowDraft} setSowDraft={setSowDraft}
          setEditingSOW={setEditingSOW} saveSOW={saveSOW}
          generatingSOW={generatingSOW} generateSOW={generateSOW}
          sendForm={sendForm} setSendForm={setSendForm} setShowSendModal={setShowSendModal}
          sendTemplateSubject={profile?.email_template_send_subject} sendTemplateBody={profile?.email_template_send_body}
          requestingSignature={requestingSignature} requestSignature={requestSignature}
          uploadingSignedPDF={uploadingSignedPDF} uploadSignedPDF={uploadSignedPDF}
          qboConnected={qboConnected} qboInvoiceId={qboInvoiceId} sendingToQBO={sendingToQBO} sendToQBO={sendToQBO}
          setShowPricingModal={setShowPricingModal} downloadPDF={downloadPDF} downloadDOCX={downloadDOCX} downloadSignedCopy={downloadSignedCopy} downloadInstallerPDF={downloadInstallerPDF} downloadInstallerDOCX={downloadInstallerDOCX}
          downloadBundle={drawingSheets.length > 0 ? downloadBundle : null}
          previewPDF={previewPDF} pdfPreviewGenerating={pdfPreviewGenerating}
          onToggleCoverPage={toggleCoverPage}
          setShowPhotosModal={setShowPhotosModal}
          canEdit={canEdit}
          emailOpenData={emailOpenData}
          isMfr={orgType === 'manufacturer'} standardSow={standardSow} onUseStandardSow={applyStandardSow}
        />

        {orgType === 'manufacturer' && tiers.length > 0 && (
          <PartnerPricingBar key={`${partnerPricing.deal_reg_number}|${partnerPricing.deal_reg_points}`} tiers={tiers} pricing={partnerPricing} clientTierId={clientTierId} activeTier={activeTier}
            canEdit={canEdit} hasItems={lineItems.length > 0} onSave={savePartnerPricing} onReprice={repriceToTier} />
        )}

        {(lineItems.length > 0 || editingBOM || canEdit) && <BomSection
          proposalId={id}
          proposal={proposal}
          orgType={orgType}
          features={features}
          lineItems={lineItems}
          sections={sections}
          rfqRequests={rfqRequests}
          onDeleteRFQ={deleteRFQ}
          renewalDates={renewalDates}
          categories={categories}
          vendors={vendors}
          saving={saving}
          editingBOM={editingBOM}
          editLines={editLines}
          setEditLines={setEditLines}
          editSections={editSections}
          setEditSections={setEditSections}
          laborItems={laborItems}
          setLaborItems={setLaborItems}
          bulkSelectedLines={bulkSelectedLines}
          setBulkSelectedLines={setBulkSelectedLines}
          bulkField={bulkField}
          setBulkField={setBulkField}
          bulkValue={bulkValue}
          setBulkValue={setBulkValue}
          librarySearch={librarySearch}
          setLibrarySearch={setLibrarySearch}
          showLibrarySearch={showLibrarySearch}
          setShowLibrarySearch={setShowLibrarySearch}
          libraryLoading={libraryLoading}
          libraryResults={libraryResults}
          setLibraryResults={setLibraryResults}
          librarySelectedVendor={librarySelectedVendor}
          setLibrarySelectedVendor={setLibrarySelectedVendor}
          librarySelectedItems={librarySelectedItems}
          setLibrarySelectedItems={setLibrarySelectedItems}
          selectedForPO={selectedForPO}
          setSelectedForPO={setSelectedForPO}
          onStartEditing={startEditing}
          onCancelEditing={() => setEditingBOM(false)}
          onSaveBOM={saveBOM}
          onAddToLibrary={addToOrgLibrary}
          onAddLibraryItems={addLibraryItemsToBOM}
          onSearchLibrary={searchLibrary}
          onToggleRecurring={toggleRecurring}
          onSaveRenewalDate={saveRenewalDate}
          onOpenRFQModal={openRFQModal}
          onAddSection={addSection}
          onUpdateSection={updateSection}
          onDeleteSection={deleteSection}
          onUpdateEditLine={updateEditLine}
          onApplyBulkEdit={applyBulkEdit}
          onUpdateLabor={updateLabor}
          onUpdateSectionLabor={updateSectionLabor}
          onUpdateSectionFields={updateSectionFields}
          onAddSectionLaborLine={addSectionLaborLine}
          laborRates={orgLaborRates}
          defaultMarkup={parseFloat(profile?.default_markup_percent) || 35}
          onRemoveSectionLaborLine={removeSectionLaborLine}
          onExcelUpload={handleExcelUpload}
          onExportBom={handleExportBom}
          onOpenCatalogSearch={() => setShowCatalogSearch(true)}
          onOpenOrderModal={() => setShowOrderModal(true)}
          onOpenPOModal={() => setShowPOModal(true)}
          onOpenAIBOMModal={() => setShowAIBOMModal(true)}
          onOpenProductWizard={orgType === 'manufacturer' ? () => setShowProductWizard(true) : null}
          onOpenDrawingModal={() => { setShowDrawingModal(true); setDrawingInstructions(proposal?.industry === 'Security' ? 'Focus on cameras, access control readers, door contacts, and NVR/DVR equipment.' : proposal?.industry === 'Audio/Visual' ? 'Focus on displays, speakers, amplifiers, source equipment, and cable runs.' : '') }}
          onOpenSpecModal={() => { setShowSpecModal(true); setSpecSummary(proposal?.spec_summary || null) }}
          onOpenSaveTemplateModal={() => { setTemplateName(proposal?.proposal_name || ''); setShowSaveTemplateModal(true) }}
          onLoadTemplate={openTemplatePicker}
          onMoveLineToSection={(i) => { setMoveLineIndex(i); setMoveType('move'); setShowMoveModal(true) }}
          fmt={fmt}
          featureMsrp={features.msrp || !!activeTier}
          featureComplianceFields={features.complianceFields && !!proposal?.show_compliance}
          canEdit={canEdit}
          onSaveLinePrice={saveLinePrice}
          onSaveLaborPrice={saveLaborPrice}
          offersLabor={offersLabor}
          proposalLocations={proposalLocations}
          onAddProposalLocation={addProposalLocation}
          onUpdateProposalLocation={updateProposalLocation}
          onDeleteProposalLocation={deleteProposalLocation}
          onDuplicateSection={duplicateSection}
          onCopyLocation={copyLocation}
          updateShipping={updateShipping}
        />}

        <RecurringSection proposal={proposal} lineItems={lineItems} renewalDates={renewalDates} saveRenewalDate={saveRenewalDate} />

        <ServiceAgreementSection orgSLASettings={orgSLASettings} slaContracts={slaContracts} profile={profile} proposal={proposal} openSLAModal={openSLAModal} removeSLAContract={removeSLAContract} />

        <MonitoringSection orgSLASettings={orgSLASettings} monitoringContracts={monitoringContracts} profile={profile} proposal={proposal} openMonitoringModal={openMonitoringModal} removeMonitoringContract={removeMonitoringContract} />

        <DrawingToolSummary proposalId={id} featureEnabled={features.drawingTool} />

        <TermsSection
          proposal={proposal}
          orgTermsText={profile?.terms_and_conditions}
          onToggle={toggleShowTerms}
          onSave={saveTermsText}
          canEdit={canEdit}
          tcFontSize={proposal?.tc_font_size || 9}
          onSaveFontSize={saveTcFontSize}
        />

        <WarrantySection
          proposal={proposal}
          warrantyTemplates={profile?.organizations?.warranty_templates || []}
          onToggle={toggleShowWarranty}
          onSave={saveWarrantyText}
          onSaveTemplateId={saveWarrantyTemplateId}
          canEdit={canEdit}
          tcFontSize={proposal?.tc_font_size || 9}
          onSaveFontSize={saveTcFontSize}
        />

        {revisions.length > 1 && (
          <>
            {/* Superseded banner — show when viewing an old revision */}
            {!proposal?.is_current_revision && (() => {
              const current = revisions.find(r => r.is_current_revision)
              return current ? (
                <div className="mt-6 flex items-center justify-between bg-yellow-500/10 border border-yellow-500/30 rounded-xl px-5 py-3">
                  <div className="flex items-center gap-2">
                    <span className="text-yellow-400 text-sm">⚠</span>
                    <span className="text-yellow-400 text-sm font-semibold">You're viewing an older revision</span>
                    <span className="text-yellow-400/70 text-xs">— Rev {proposal?.revision_number} of {revisions.length}</span>
                  </div>
                  <button
                    onClick={() => navigate(`/proposal/${current.id}`)}
                    className="text-yellow-400 hover:text-fp-text text-xs font-semibold bg-yellow-500/20 hover:bg-yellow-500/30 px-3 py-1.5 rounded-lg transition-colors">
                    Go to Current (Rev {current.revision_number}) →
                  </button>
                </div>
              ) : null
            })()}

            <div className="mt-6 bg-fp-card border border-fp-border rounded-xl p-5">
              <p className="text-fp-muted text-xs font-semibold uppercase tracking-wide mb-3">Revision History</p>
              <div className="space-y-2">
                {revisions.map(rev => {
                  const isViewing = rev.id === id
                  return (
                    <div key={rev.id} onClick={() => !isViewing && navigate(`/proposal/${rev.id}`)}
                      className={`flex items-center justify-between px-4 py-2.5 rounded-lg border transition-colors ${
                        isViewing
                          ? 'bg-fp-inset border-[#C8622A]/30'
                          : 'border-fp-border hover:border-fp-brand/30 cursor-pointer hover:bg-fp-inset'
                      }`}>
                      <div className="flex items-center gap-3">
                        <span className={`text-xs font-semibold px-2 py-0.5 rounded ${
                          isViewing ? 'bg-[#C8622A]/20 text-[#C8622A]' : 'bg-blue-500/10 text-blue-400'
                        }`}>Rev {rev.revision_number}</span>
                        <span className="text-fp-text text-sm">{rev.proposal_name}</span>
                        {rev.is_current_revision && (
                          <span className="text-green-400 text-xs font-medium">current</span>
                        )}
                        {!rev.is_current_revision && !isViewing && (
                          <span className="text-fp-muted text-xs">superseded</span>
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        <span className={`text-xs px-2 py-0.5 rounded-full ${
                          rev.status === 'Won' ? 'bg-green-500/20 text-green-400' :
                          rev.status === 'Sent' ? 'bg-blue-500/20 text-blue-400' :
                          rev.status === 'Lost' ? 'bg-red-500/20 text-red-400' :
                          'bg-fp-muted/20 text-fp-muted'
                        }`}>{rev.status}</span>
                        <span className="text-fp-muted text-xs">{new Date(rev.created_at).toLocaleDateString()}</span>
                        {!isViewing && <span className="text-fp-muted text-xs">→</span>}
                        <button
                          onClick={e => { e.stopPropagation(); deleteRevision(rev) }}
                          className="text-red-400/50 hover:text-red-400 text-xs transition-colors opacity-0 group-hover:opacity-100 ml-1"
                          title="Delete this revision">
                          ✕
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </>
        )}

        <SiteNotes proposalId={id} />

        <ActivityTimeline proposalId={id} clientId={proposal?.client_id || null} orgId={proposal?.org_id} userId={profile?.id} isAdmin={isAdmin || !!profile?.org_roles?.is_admin} contacts={proposalContacts} refreshKey={activityRefreshKey} />

        <POList proposalId={id} />

      </div>

      {showCatalogSearch && <CatalogSearch orgId={proposal?.org_id} tier={activeTier} extraPoints={dealRegPoints} onAdd={addFromCatalog} onClose={() => setShowCatalogSearch(false)} />}

      {showRFQModal && <RFQModal lineItems={rfqItems} rfqVendorData={rfqVendorData} setRfqVendorData={setRfqVendorData} sendingRFQs={sendingRFQs} onSend={sendAllRFQs} onClose={() => setShowRFQModal(false)} />}

      {showEditClientModal && <EditClientModal allClients={allClients} editClientForm={editClientForm} setEditClientForm={setEditClientForm} savingClient={savingClient} onSave={saveClientInfo} onClose={() => setShowEditClientModal(false)} />}

      {showDeleteModal && <DeleteProposalModal proposal={proposal} deleteConfirmText={deleteConfirmText} setDeleteConfirmText={setDeleteConfirmText} deletingProposal={deletingProposal} onDelete={deleteProposal} onClose={() => setShowDeleteModal(false)} />}
      {showDuplicateModal && <DuplicateProposalModal proposal={proposal} orgId={profile?.org_id} duplicating={duplicating} onDuplicate={duplicateProposal} onClose={() => setShowDuplicateModal(false)} />}

      {showProductWizard && orgType === 'manufacturer' && (
        <ProductWizardModal orgId={proposal?.org_id} proposalId={id} tier={activeTier} extraPoints={dealRegPoints}
          manufacturerName={profile?.company_name || ''} onAdd={addFromProductWizard} onClose={() => setShowProductWizard(false)} />
      )}
      {showAIBOMModal && <AIBOMModal aiBOMPrompt={aiBOMPrompt} setAIBOMPrompt={setAIBOMPrompt} generatingBOM={generatingBOM} aiBOMPreview={aiBOMPreview} setAIBOMPreview={setAIBOMPreview} onGenerate={generateAIBOM} onApply={applyAIBOM} onClose={() => { setShowAIBOMModal(false); setAIBOMPreview([]); setAIBOMPrompt('') }} />}
      {showDealSummaryModal && <DealSummaryModal isManufacturer={orgType === 'manufacturer'} dealSummary={dealSummary} setDealSummary={setDealSummary} generatingDealSummary={generatingDealSummary} onGenerate={generateDealSummary} onClose={() => { setShowDealSummaryModal(false); setDealSummary(null) }} />}

      {showSpecModal && <SpecReaderModal specFile={specFile} setSpecFile={setSpecFile} specPageFrom={specPageFrom} setSpecPageFrom={setSpecPageFrom} specPageTo={specPageTo} setSpecPageTo={setSpecPageTo} analyzingSpec={analyzingSpec} specSummary={specSummary} onAnalyze={analyzeSpec} onClose={() => { setShowSpecModal(false); setSpecFile(null); setSpecPageFrom(''); setSpecPageTo('') }} />}

      {showDrawingModal && <DrawingReaderModal drawingFile={drawingFile} setDrawingFile={setDrawingFile} drawingInstructions={drawingInstructions} setDrawingInstructions={setDrawingInstructions} drawingPreview={drawingPreview} setDrawingPreview={setDrawingPreview} analyzingDrawing={analyzingDrawing} onAnalyze={analyzeDrawing} onApply={applyDrawingBOM} onClose={() => { setShowDrawingModal(false); setDrawingFile(null); setDrawingInstructions(''); setDrawingPreview([]) }} />}

      {showPhotosModal && <PhotosModal photos={photos} uploadingPhoto={uploadingPhoto} onUpload={uploadPhoto} onUpdateCaption={updatePhotoCaption} onDelete={deletePhoto} onClose={() => setShowPhotosModal(false)} />}

      {showOrderModal && <ConvertToOrderModal lineItems={lineItems} orderAutoNumber={orderAutoNumber} setOrderAutoNumber={setOrderAutoNumber} orderNumber={orderNumber} setOrderNumber={setOrderNumber} orderExpectedShip={orderExpectedShip} setOrderExpectedShip={setOrderExpectedShip} clientAddress={clientAddress} creatingOrder={creatingOrder} onCreate={createOrder} onClose={() => setShowOrderModal(false)} />}

      {showSLAModal && <SLAModal editSLAForm={editSLAForm} setEditSLAForm={setEditSLAForm} editingAgreementIdx={editingAgreementIdx} orgSLASettings={orgSLASettings} savingContract={savingContract} onSave={saveSLAContract} onClose={() => setShowSLAModal(false)} />}

      {showMonitoringModal && <MonitoringModal editMonitoringForm={editMonitoringForm} setEditMonitoringForm={setEditMonitoringForm} editingAgreementIdx={editingAgreementIdx} orgSLASettings={orgSLASettings} savingContract={savingContract} onSave={saveMonitoringContract} onClose={() => setShowMonitoringModal(false)} />}

      {showContractStartModal && <ContractStartDateModal pendingContractItems={pendingContractItems} pendingContractDates={pendingContractDates} setPendingContractDates={setPendingContractDates} savingContractDates={savingContractDates} onSave={saveContractStartDates} onClose={() => setShowContractStartModal(false)} />}

      {showRenewalModal && <RenewalDateModal pendingRenewalItems={pendingRenewalItems} pendingRenewalDates={pendingRenewalDates} setPendingRenewalDates={setPendingRenewalDates} savingRenewal={savingRenewal} onSave={saveRenewalModalDates} onClose={() => setShowRenewalModal(false)} />}

      {showShareModal && (
        <DealTeamModal
          orgProfiles={orgProfiles}
          ownerId={proposal?.user_id}
          team={teamOf(proposal)}
          roles={dealRoles}
          canEdit={canEdit}
          onAdd={addTeamMember}
          onRemove={removeTeamMember}
          onRoleChange={changeTeamRole}
          onClose={() => setShowShareModal(false)}
        />
      )}

      {showSaveTemplateModal && <SaveTemplateModal lineItems={lineItems} laborItems={laborItems} templateName={templateName} setTemplateName={setTemplateName} savingTemplate={savingTemplate} onSave={saveAsTemplate} onClose={() => { setShowSaveTemplateModal(false); setTemplateName('') }} />}

      {showSendModal && <SendProposalModal proposal={proposal} sendForm={sendForm} setSendForm={setSendForm} sendingProposal={sendingProposal} onSend={sendProposal} onClose={() => setShowSendModal(false)} />}

      {pdfPreviewUrl && (
        <div className="fixed inset-0 z-[999] bg-black/90 flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 bg-fp-card border-b border-fp-border flex-shrink-0">
            <span className="text-fp-text font-semibold text-sm truncate">{proposal?.proposal_name || 'Proposal'} — Preview</span>
            <div className="flex items-center gap-2">
              <button
                onClick={async () => { const doc = await generatePDFDoc(); await savePdf(doc, `${proposal?.proposal_name || 'Proposal'}.pdf`) }}
                className="bg-fp-brand text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors">
                ↓ Download PDF
              </button>
              <button onClick={closePdfPreview} className="text-fp-muted hover:text-fp-text text-2xl leading-none px-2">✕</button>
            </div>
          </div>
          <object data={pdfPreviewUrl} type="application/pdf" className="flex-1 w-full border-0">
            <p className="text-fp-muted text-sm p-8">PDF preview unavailable in this browser. Use Download PDF to save the file.</p>
          </object>
        </div>
      )}

      {showPricingModal && <PricingOptionsModal proposal={proposal} offersLabor={offersLabor} onToggleHideMaterialPrices={toggleHideMaterialPrices} onToggleLaborBreakdown={toggleHideLaborBreakdown} onToggleLumpSumLabor={toggleLumpSumLabor} onToggleShowMsrp={toggleShowMsrp} featureMsrp={features.msrp} onToggleShowCompliance={toggleShowCompliance} featureComplianceFields={features.complianceFields} onToggleShowWarranty={toggleShowWarranty} hasWarranty={!!(proposal?.warranty_text || (profile?.organizations?.warranty_templates || []).length > 0)} onToggleCoverPage={toggleCoverPage} onToggleDisableAutoUpdates={toggleDisableAutoUpdates} onToggleDisableFollowupEmails={toggleDisableFollowupEmails} onClose={() => setShowPricingModal(false)} />}

      {showMoveModal && moveLineIndex !== null && <MoveLineModal editLines={editLines} moveLineIndex={moveLineIndex} editSections={editSections} onMove={moveLineToSection} onClose={() => { setShowMoveModal(false); setMoveLineIndex(null) }} />}

      {showTemplatePicker && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 px-4">
          <div className="bg-fp-card rounded-2xl p-6 w-full max-w-lg space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-fp-text font-bold text-lg">Load Template</h3>
              <button onClick={() => { setShowTemplatePicker(false); setTemplatePickerSelected(null) }} className="text-fp-muted hover:text-fp-text text-xl leading-none">✕</button>
            </div>
            <input
              autoFocus
              type="text"
              placeholder="Search templates…"
              value={templatePickerSearch}
              onChange={e => setTemplatePickerSearch(e.target.value)}
              className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand"
            />
            {templatePickerLoading ? (
              <p className="text-fp-muted text-sm">Loading templates…</p>
            ) : templatePickerList.length === 0 ? (
              <p className="text-fp-muted text-sm">No templates found. Create one in the Templates section.</p>
            ) : (
              <div className="space-y-1 max-h-72 overflow-y-auto">
                {templatePickerList
                  .filter(t => {
                    const q = templatePickerSearch.toLowerCase()
                    return !q || t.name.toLowerCase().includes(q) || (t.description || '').toLowerCase().includes(q) || (t.industry || '').toLowerCase().includes(q)
                  })
                  .map(t => (
                    <button
                      key={t.id}
                      onClick={() => setTemplatePickerSelected(t)}
                      className={`w-full text-left px-4 py-3 rounded-lg transition-colors ${templatePickerSelected?.id === t.id ? 'bg-[#C8622A]/20 border border-[#C8622A]' : 'bg-fp-inset hover:bg-fp-inset border border-transparent'}`}
                    >
                      <p className="text-fp-text text-sm font-semibold">{t.name}</p>
                      {(t.industry || t.description) && (
                        <p className="text-fp-muted text-xs mt-0.5">{[t.industry, t.description].filter(Boolean).join(' · ')}</p>
                      )}
                    </button>
                  ))}
              </div>
            )}
            {templatePickerSelected && (
              <div className="border-t border-fp-border pt-4">
                <p className="text-fp-muted text-xs mb-3">How should <span className="text-fp-text font-semibold">{templatePickerSelected.name}</span> be loaded?</p>
                <div className="flex gap-3">
                  {(editLines.length > 0 || editSections.length > 0) && (
                    <button onClick={() => applyTemplate(templatePickerSelected, 'replace')}
                      className="flex-1 px-4 py-2 bg-red-600/20 text-red-400 border border-red-600/30 rounded-lg text-sm font-semibold hover:bg-red-600/30 transition-colors">
                      Replace BOM
                    </button>
                  )}
                  <button onClick={() => applyTemplate(templatePickerSelected, 'append')}
                    className="flex-1 px-4 py-2 bg-fp-brand text-white rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors">
                    {editLines.length > 0 || editSections.length > 0 ? 'Append to BOM' : 'Load Template'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {showSentPrompt && <SentPromptModal onConfirm={markAsSent} onClose={() => setShowSentPrompt(false)} />}

      {showPOModal && <POModal lineItems={lineItems} selectedForPO={selectedForPO} poVendorEmail={poVendorEmail} setPOVendorEmail={setPOVendorEmail} poAutoNumber={poAutoNumber} setPOAutoNumber={setPOAutoNumber} poNumber={poNumber} setPONumber={setPONumber} generatingPO={generatingPO} onGenerate={generatePO} onClose={() => setShowPOModal(false)} />}
    </div>
  )
}
import { useState, useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { supabase } from '../supabase'
import Sidebar from '../components/Sidebar'
import DataImportTab from '../components/DataImportTab'
import { useProfile } from '../context/ProfileContext'
import { SLA_INDUSTRIES, SLA_TIER_DEFAULTS, MONITORING_INDUSTRIES, MONITORING_DEFAULTS, _STD_BODY } from '../components/settings/slaConstants'
import GeneralTab from '../components/settings/GeneralTab'
import ProposalsTab from '../components/settings/ProposalsTab'
import InvoicingTab from '../components/settings/InvoicingTab'
import IntegrationsTab from '../components/settings/IntegrationsTab'
import SlaTab from '../components/settings/SlaTab'
import RateCardTab from '../components/settings/RateCardTab'
import DesignerTab from '../components/settings/DesignerTab'
import EmailTemplatesTab from '../components/settings/EmailTemplatesTab'
import TeamSettingsTab from '../components/settings/TeamSettingsTab'
import ApiTab from '../components/settings/ApiTab'
import AiAgentTab from '../components/settings/AiAgentTab'
import RegionsTab from '../components/settings/RegionsTab'
import TagsTab from '../components/settings/TagsTab'
import GoalsTab from '../components/settings/GoalsTab'
import ProductWizardsTab from '../components/settings/ProductWizardsTab'
import GlobalProductsImport from '../components/GlobalProductsImport'

export default function Settings({ isAdmin, featureProposals = true, featureCRM = false, featurePurchaseOrders = true, featureInvoices = true, featureSla = false, featureMonitoring = false, featureDesignerOnly = false, featureApi = false, role, isSalesManager, isPM, isTechnician, isDevTeam = false }) {
  const { profile, refreshProfile } = useProfile()
  const location = useLocation()
  const [activeTab, setActiveTab] = useState(() => location.hash.replace('#', '') || 'general')
  const [laborRates, setLaborRates] = useState([])
  const [savingRates, setSavingRates] = useState(false)
  const [orgServiceSettings, setOrgServiceSettings] = useState({ trip_fee_default: '', drive_time_rate_default: '', service_billing_mode: 'trip_fee' })
  const [importType, setImportType] = useState('clients')
  const [importFile, setImportFile] = useState(null)
  const [importPreview, setImportPreview] = useState([])
  const [importHeaders, setImportHeaders] = useState([])
  const [importing, setImporting] = useState(false)
  const [importResults, setImportResults] = useState(null)
  const [locationMatchType, setLocationMatchType] = useState('auto')
  const [locationMatchClient, setLocationMatchClient] = useState('')
  const [importClients, setImportClients] = useState([])
  const [form, setForm] = useState({
    full_name: '', email: '', company_name: '', default_markup_percent: '35', followup_days: '30,14,7,0',
    terms_and_conditions: '', about_us: '', primary_color: '#0F1C2E',
    bill_to_address: '', bill_to_city: '', bill_to_state: '', bill_to_zip: '',
    ship_to_address: '', ship_to_city: '', ship_to_state: '', ship_to_zip: '',
  })
  const [emailTemplates, setEmailTemplates] = useState({
    early_days: 30, early_subject: '', early_body: '',
    day14_days: 14, day14_subject: '', day14_body: '',
    day7_days: 7, day7_subject: '', day7_body: '',
    close_subject: '', close_body: '',
    rfq_subject: '', rfq_body: '',
    send_subject: '', send_body: '',
  })
  const [saving, setSaving] = useState(false)
  const [savingTemplates, setSavingTemplates] = useState(false)
  const [uploadingLogo, setUploadingLogo] = useState(false)
  const [success, setSuccess] = useState(null)
  const [logoUrl, setLogoUrl] = useState(null)
  const [passwordForm, setPasswordForm] = useState({ current: '', newPass: '', confirm: '' })
  const [passwordError, setPasswordError] = useState(null)
  const [passwordSuccess, setPasswordSuccess] = useState(null)
  const [savingPassword, setSavingPassword] = useState(false)
  const [mfaFactors, setMfaFactors] = useState([])
  const [mfaEnrollData, setMfaEnrollData] = useState(null)
  const [mfaEnrollCode, setMfaEnrollCode] = useState('')
  const [mfaEnrollError, setMfaEnrollError] = useState(null)
  const [mfaSaving, setMfaSaving] = useState(false)
  const [supportCodeCopied, setSupportCodeCopied] = useState(false)
  const [sameAsShipTo, setSameAsShipTo] = useState(false)
  const [expandedStage, setExpandedStage] = useState('early')
  const [orgTaxRate, setOrgTaxRate] = useState('')
  const [orgTimezone, setOrgTimezone] = useState('America/Chicago')
  const [savingTaxRate, setSavingTaxRate] = useState(false)
  const [orgId, setOrgId] = useState(null)
  const [qboConnected, setQboConnected] = useState(false)
  const [qboCompanyName, setQboCompanyName] = useState('')
  const [connectingQBO, setConnectingQBO] = useState(false)
  const [qboMessage, setQboMessage] = useState(null)
  const [invoicingForm, setInvoicingForm] = useState({
    payment_instructions_payable_to: '', payment_instructions_bank: '',
    payment_instructions_routing: '', payment_instructions_account: '',
    payment_instructions_zelle: '', payment_instructions_notes: '',
    cc_fee_percent: '3.0',
  })
  const [savingInvoicing, setSavingInvoicing] = useState(false)
  const [regionsEnabled, setRegionsEnabled] = useState(false)
  const [msrpEnabled, setMsrpEnabled] = useState(false)
  // Manufacturers: do they sell labor? null = not a manufacturer (setting hidden). Separate query so a
  // missing column can't break the settings load.
  const [offersLabor, setOffersLabor] = useState(null)
  useEffect(() => {
    if (!profile?.org_id || profile?.organizations?.org_type !== 'manufacturer') return
    supabase.from('organizations').select('offers_labor').eq('id', profile.org_id).maybeSingle()
      .then(({ data, error }) => { if (!error && data) setOffersLabor(data.offers_labor !== false) })
  }, [profile?.org_id, profile?.organizations?.org_type])
  const [docFont, setDocFont] = useState('helvetica')
  const [pdfTableStyle, setPdfTableStyle] = useState('striped')
  const [pdfHeaderStyle, setPdfHeaderStyle] = useState('compact')
  const [pdfColorHeaders, setPdfColorHeaders] = useState(true)
  const [defaultHideMaterialPrices, setDefaultHideMaterialPrices] = useState(false)
  const [defaultHideLaborBreakdown, setDefaultHideLaborBreakdown] = useState(false)
  const [defaultLumpSumLabor, setDefaultLumpSumLabor] = useState(false)
  // null = column not there yet (toggle hidden); loaded/saved separately so it can't break the rest of Settings
  const [defaultCoverPage, setDefaultCoverPage] = useState(null)
  const [defaultTcFontSize, setDefaultTcFontSize] = useState(9)
  const [warrantyTemplates, setWarrantyTemplates] = useState([])
  const [slaEnabled, setSlaEnabled] = useState(false)
  const [slaAutoAttach, setSlaAutoAttach] = useState(false)
  const [monitoringEnabled, setMonitoringEnabled] = useState(false)
  const [monitoringAutoAttach, setMonitoringAutoAttach] = useState(false)
  const [slaTemplates, setSlaTemplates] = useState({})
  const [monitoringTemplates, setMonitoringTemplates] = useState({})
  const [savingSLA, setSavingSLA] = useState(false)
  const [expandedSLAIndustry, setExpandedSLAIndustry] = useState(null)
  const [expandedSLATier, setExpandedSLATier] = useState({})
  const [expandedMonIndustry, setExpandedMonIndustry] = useState(null)
  const [squareConnected, setSquareConnected] = useState(false)
  const [squareMerchantId, setSquareMerchantId] = useState('')
  const [connectingSquare, setConnectingSquare] = useState(false)
  const [squareMessage, setSquareMessage] = useState(null)
  const [stripeConnected, setStripeConnected] = useState(false)
  const [connectingStripe, setConnectingStripe] = useState(false)
  const [stripeMessage, setStripeMessage] = useState(null)
  const [googleConnected, setGoogleConnected] = useState(false)
  const [googleEmail, setGoogleEmail] = useState('')
  const [connectingGoogle, setConnectingGoogle] = useState(false)
  const [googleMessage, setGoogleMessage] = useState(null)
  const [microsoftConnected, setMicrosoftConnected] = useState(false)
  const [microsoftEmail, setMicrosoftEmail] = useState('')
  const [connectingMicrosoft, setConnectingMicrosoft] = useState(false)
  const [microsoftMessage, setMicrosoftMessage] = useState(null)
  const [inboundEnabled, setInboundEnabled] = useState(false)
  const [inboundDomain, setInboundDomain] = useState('')
  const [inboundVerified, setInboundVerified] = useState(false)
  const [inboundAutoReply, setInboundAutoReply] = useState('')
  const [savingInbound, setSavingInbound] = useState(false)
  const [inboundMessage, setInboundMessage] = useState(null)
  const [verifyingInbound, setVerifyingInbound] = useState(false)

  // Populate form immediately from already-loaded profile context data
  useEffect(() => {
    if (!profile?.id) return
    setForm(prev => ({
      ...prev,
      full_name: profile.full_name || '',
      email: profile.email || '',
      company_name: profile.company_name || '',
      phone: profile.phone || '',
      job_title: profile.job_title || '',
      license_number: profile.license_number || '',
      default_markup_percent: profile.default_markup_percent || '35',
      followup_days: profile.followup_days || '30,14,7,0',
      terms_and_conditions: profile.terms_and_conditions || '',
      about_us: profile.about_us || '',
      primary_color: profile.primary_color || '#0F1C2E',
      bill_to_address: profile.bill_to_address || '',
      bill_to_city: profile.bill_to_city || '',
      bill_to_state: profile.bill_to_state || '',
      bill_to_zip: profile.bill_to_zip || '',
      ship_to_address: profile.ship_to_address || '',
      ship_to_city: profile.ship_to_city || '',
      ship_to_state: profile.ship_to_state || '',
      ship_to_zip: profile.ship_to_zip || '',
    }))
    setInvoicingForm(prev => ({
      ...prev,
      payment_instructions_payable_to: profile.payment_instructions_payable_to || '',
      payment_instructions_zelle: profile.payment_instructions_zelle || '',
      payment_instructions_notes: profile.payment_instructions_notes || '',
    }))
    setOrgTaxRate(profile.organizations?.default_tax_rate ?? '')
    setOrgId(profile.org_id || null)
    if (profile.logo_url && profile.logo_url.startsWith('http')) setLogoUrl(profile.logo_url)
  }, [profile?.id])

  useEffect(() => {
    supabase.auth.mfa.listFactors().then(({ data }) => setMfaFactors(data?.totp?.filter(f => f.status === 'verified') || []))
  }, [])

  useEffect(() => {
    if (profile?.id) fetchProfile()
    const params = new URLSearchParams(window.location.search)
    if (params.get('tab') === 'integrations') setActiveTab('integrations')
    if (params.get('qbo_success')) setQboMessage({ type: 'success', text: 'QuickBooks connected successfully!' })
    if (params.get('qbo_error')) setQboMessage({ type: 'error', text: `QuickBooks connection failed: ${params.get('qbo_error')}` })
      if (params.get('zoho') === 'connected') {
      const scope = params.get('scope')
      // Trigger a page reload of integrations tab to show connected status
      setActiveTab('integrations')
    }
    if (params.get('zoho') === 'error') {
      setActiveTab('integrations')
    }
    if (params.get('square_success')) setSquareMessage({ type: 'success', text: 'Square connected successfully! You can now generate payment links on invoices.' })
    if (params.get('square_error')) setSquareMessage({ type: 'error', text: `Square connection failed: ${params.get('square_error')}` })
    if (params.get('stripe_connect_success')) { setStripeMessage({ type: 'success', text: 'Stripe connected! Open any invoice and click "Stripe" to send it.' }); setStripeConnected(true) }
    if (params.get('stripe_connect_error')) setStripeMessage({ type: 'error', text: `Stripe connection failed: ${params.get('stripe_connect_error')}` })
    if (params.get('google_success')) setGoogleMessage({ type: 'success', text: 'Google Calendar connected successfully!' })
    if (params.get('google_error')) setGoogleMessage({ type: 'error', text: `Google connection failed: ${params.get('google_error')}` })
    if (params.get('microsoft_success')) setMicrosoftMessage({ type: 'success', text: 'Microsoft Calendar connected successfully!' })
    if (params.get('microsoft_error')) setMicrosoftMessage({ type: 'error', text: `Microsoft connection failed: ${params.get('microsoft_error')}` })
    const verifyToken = params.get('verify_inbound')
    if (verifyToken) {
      setActiveTab('integrations')
      try {
        const decoded = JSON.parse(atob(verifyToken))
        if (Date.now() > decoded.expires) {
          setInboundMessage({ type: 'error', text: 'Verification link has expired. Please send a new one.' })
        } else {
          supabase.from('organizations')
            .update({ inbound_email_verified: true, inbound_verification_token: null })
            .eq('id', decoded.org_id)
            .eq('inbound_verification_token', verifyToken)
            .then(({ error }) => {
              if (error) {
                setInboundMessage({ type: 'error', text: 'Verification failed. Please try again.' })
              } else {
                setInboundVerified(true); setInboundDomain(decoded.domain); setInboundEnabled(true)
                setInboundMessage({ type: 'success', text: `✓ Domain @${decoded.domain} verified! Inbound email routing is now active.` })
              }
            })
        }
      } catch { setInboundMessage({ type: 'error', text: 'Invalid verification link.' }) }
    }
  }, [profile?.id])

  const fetchProfile = async () => {
    const { data: extraData } = await supabase.from('profiles').select('terms_and_conditions, about_us, email_template_early_subject, email_template_early_body, email_cadence_early, email_template_14day_subject, email_template_14day_body, email_cadence_14day, email_template_7day_subject, email_template_7day_body, email_cadence_7day, email_template_close_subject, email_template_close_body, email_template_rfq_subject, email_template_rfq_body, email_template_send_subject, email_template_send_body, payment_instructions_bank, payment_instructions_routing, payment_instructions_account, google_email, microsoft_email').eq('id', profile.id).single()
    const data = { ...profile, ...extraData }
    if (data?.logo_url) {
      if (data.logo_url.startsWith('http')) { setLogoUrl(data.logo_url) }
      else {
        const { getR2Url, BUCKETS } = await import('../r2')
        const url = await getR2Url(data.logo_url, 60 * 60 * 24 * 365, BUCKETS.ASSETS)
        setLogoUrl(url)
      }
    }
    setForm({
      full_name: data?.full_name || '', email: data?.email || '', company_name: data?.company_name || '',
      phone: data?.phone || '', job_title: data?.job_title || '', license_number: data?.license_number || '',
      default_markup_percent: data?.default_markup_percent || '35', followup_days: data?.followup_days || '30,14,7,0',
      terms_and_conditions: data?.terms_and_conditions || '', about_us: data?.about_us || '',
      primary_color: data?.primary_color || '#0F1C2E',
      bill_to_address: data?.bill_to_address || '', bill_to_city: data?.bill_to_city || '',
      bill_to_state: data?.bill_to_state || '', bill_to_zip: data?.bill_to_zip || '',
      ship_to_address: data?.ship_to_address || '', ship_to_city: data?.ship_to_city || '',
      ship_to_state: data?.ship_to_state || '', ship_to_zip: data?.ship_to_zip || '',
    })
    setInvoicingForm({
      payment_instructions_payable_to: data?.payment_instructions_payable_to || '',
      payment_instructions_bank: data?.payment_instructions_bank || '',
      payment_instructions_routing: data?.payment_instructions_routing || '',
      payment_instructions_account: data?.payment_instructions_account || '',
      payment_instructions_zelle: data?.payment_instructions_zelle || '',
      payment_instructions_notes: data?.payment_instructions_notes || '',
      cc_fee_percent: String(profile?.organizations?.cc_fee_percent ?? '3.0'),
    })
    if (data?.org_id) {
      const { data: ratesData } = await supabase.from('labor_rates').select('*').eq('org_id', data.org_id).order('sort_order', { ascending: true })
      setLaborRates(ratesData || [])
      const { data: orgSvc } = await supabase.from('organizations').select('trip_fee_default, drive_time_rate_default, service_billing_mode').eq('id', data.org_id).single()
      if (orgSvc) setOrgServiceSettings({ trip_fee_default: orgSvc.trip_fee_default || '', drive_time_rate_default: orgSvc.drive_time_rate_default || '', service_billing_mode: orgSvc.service_billing_mode || 'trip_fee' })
    }
    setEmailTemplates({
      early_days: data?.email_cadence_early ?? 30,
      early_subject: data?.email_template_early_subject || `Following up — {{proposalName}}`,
      early_body: data?.email_template_early_body || `Hi {{clientName}},\n\nI hope things are going well. I wanted to follow up on the proposal we sent over for {{proposalName}}.\n\nThe total investment for this project comes to {{proposalValue}}. We're excited about the opportunity to work with you and would love to answer any questions.\n\nIs there a good time this week to connect?\n\nLooking forward to hearing from you.\n\n{{repName}}\n{{companyName}}`,
      day14_days: data?.email_cadence_14day ?? 14,
      day14_subject: data?.email_template_14day_subject || `Quick check-in — {{proposalName}}`,
      day14_body: data?.email_template_14day_body || `Hi {{clientName}},\n\nJust wanted to check in on the proposal for {{proposalName}}.\n\n{{repName}}\n{{companyName}}`,
      day7_days: data?.email_cadence_7day ?? 7,
      day7_subject: data?.email_template_7day_subject || `One week left — {{proposalName}}`,
      day7_body: data?.email_template_7day_body || `Hi {{clientName}},\n\nWe're just one week away from the date we had targeted for {{proposalName}}.\n\n{{repName}}\n{{companyName}}`,
      close_subject: data?.email_template_close_subject || `Today's the day — {{proposalName}}`,
      close_body: data?.email_template_close_body || `Hi {{clientName}},\n\nToday is the date we had targeted to move forward on {{proposalName}}.\n\n{{repName}}\n{{companyName}}`,
      rfq_subject: data?.email_template_rfq_subject || `RFQ: {{proposalName}} — {{itemCount}} item(s)`,
      rfq_body: data?.email_template_rfq_body || `Hi {{contactName}},\n\nWe are requesting pricing on {{itemCount}} item(s) for project: {{proposalName}}. Please provide your best pricing at your earliest convenience.\n\nThank you for your time.\n\n{{repName}}\n{{companyName}}`,
      send_subject: data?.email_template_send_subject || `Proposal: {{proposalName}}`,
      send_body: data?.email_template_send_body || `Hi {{clientName}},\n\nPlease find your proposal attached. Don't hesitate to reach out with any questions.\n\nLooking forward to working with you.\n\n{{repName}}\n{{companyName}}`,
    })
    if (data?.org_id) {
      try {
        const { data: orgData } = await supabase.from('organizations').select('default_tax_rate, timezone, qbo_connected, qbo_company_name, feature_sla, sla_auto_attach, sla_templates, feature_monitoring, monitoring_auto_attach, monitoring_templates, square_connected, square_merchant_id, inbound_email_enabled, inbound_email_domain, inbound_email_verified, inbound_email_auto_reply, feature_regions, feature_msrp, doc_font, pdf_table_style, pdf_header_style, pdf_color_headers, stripe_connect_connected, default_hide_material_prices, default_hide_labor_breakdown, default_lump_sum_labor, default_tc_font_size, warranty_templates, warranty_text, bill_to_address, bill_to_city, bill_to_state, bill_to_zip, ship_to_address, ship_to_city, ship_to_state, ship_to_zip').eq('id', data.org_id).single()
        setOrgTaxRate(orgData?.default_tax_rate ?? '')
        setOrgTimezone(orgData?.timezone || 'America/Chicago')
        setOrgId(data.org_id)
        // Org-level addresses override profile-level (org is source of truth; profile kept for PDF backward compat)
        if (orgData?.bill_to_address || orgData?.ship_to_address) {
          setForm(prev => ({
            ...prev,
            bill_to_address: orgData.bill_to_address || prev.bill_to_address,
            bill_to_city:    orgData.bill_to_city    || prev.bill_to_city,
            bill_to_state:   orgData.bill_to_state   || prev.bill_to_state,
            bill_to_zip:     orgData.bill_to_zip     || prev.bill_to_zip,
            ship_to_address: orgData.ship_to_address || prev.ship_to_address,
            ship_to_city:    orgData.ship_to_city    || prev.ship_to_city,
            ship_to_state:   orgData.ship_to_state   || prev.ship_to_state,
            ship_to_zip:     orgData.ship_to_zip     || prev.ship_to_zip,
          }))
        }
        setQboConnected(orgData?.qbo_connected || false); setQboCompanyName(orgData?.qbo_company_name || '')
        setSquareConnected(orgData?.square_connected || false); setSquareMerchantId(orgData?.square_merchant_id || '')
        setStripeConnected(orgData?.stripe_connect_connected || false)
        setInboundEnabled(orgData?.inbound_email_enabled || false); setInboundDomain(orgData?.inbound_email_domain || '')
        setInboundVerified(orgData?.inbound_email_verified || false); setInboundAutoReply(orgData?.inbound_email_auto_reply || '')
        setGoogleConnected(data?.google_calendar_connected || false); setGoogleEmail(data?.google_email || '')
        setMicrosoftConnected(data?.microsoft_calendar_connected || false); setMicrosoftEmail(data?.microsoft_email || '')
        setRegionsEnabled(orgData?.feature_regions || false)
        setMsrpEnabled(orgData?.feature_msrp || false)
        setDocFont(orgData?.doc_font || 'helvetica')
        setPdfTableStyle(orgData?.pdf_table_style || 'striped')
        setDefaultHideMaterialPrices(orgData?.default_hide_material_prices || false)
        setDefaultHideLaborBreakdown(orgData?.default_hide_labor_breakdown || false)
        setDefaultLumpSumLabor(orgData?.default_lump_sum_labor || false)
        supabase.from('organizations').select('default_show_cover_page').eq('id', data.org_id).single()
          .then(({ data: c, error: cErr }) => setDefaultCoverPage(cErr ? null : !!c?.default_show_cover_page))
        setDefaultTcFontSize(orgData?.default_tc_font_size || 9)
        // Migrate from old single warranty_text field if templates not yet set
        const existingTemplates = orgData?.warranty_templates
        if (existingTemplates?.length) {
          setWarrantyTemplates(existingTemplates)
        } else if (orgData?.warranty_text) {
          setWarrantyTemplates([{ id: crypto.randomUUID(), name: 'Warranty', text: orgData.warranty_text }])
        } else {
          setWarrantyTemplates([])
        }
        setPdfHeaderStyle(orgData?.pdf_header_style || 'compact')
        setPdfColorHeaders(orgData?.pdf_color_headers !== false)
        setSlaEnabled(orgData?.feature_sla || false); setSlaAutoAttach(orgData?.sla_auto_attach || false)
        setMonitoringEnabled(orgData?.feature_monitoring || false); setMonitoringAutoAttach(orgData?.monitoring_auto_attach || false)
        const savedSLA = orgData?.sla_templates || {}
        const mergedSLA = {}
        SLA_INDUSTRIES.forEach(ind => {
          const saved = savedSLA[ind]
          const defaults = SLA_TIER_DEFAULTS[ind] || { enabled: false, tiers: [] }
          if (!saved) { mergedSLA[ind] = defaults }
          else if (Array.isArray(saved.tiers)) { mergedSLA[ind] = saved }
          else {
            mergedSLA[ind] = {
              enabled: saved.enabled ?? defaults.enabled,
              tiers: [
                { id: 'migrated', name: saved.name || 'Service Agreement', response_time_hours: saved.response_time_hours || null, labor_rate: saved.labor_rate || 100, emergency_rate: saved.emergency_rate || null, billing_frequency: saved.billing_frequency || 'Quarterly', maintenance_calls_per_year: 0, initial_fee: 0, recurring_fee: 0, body: (saved.body || '').replace(/UPTIME:[^\n]*/g, '').trim() },
                ...defaults.tiers.slice(1),
              ]
            }
          }
        })
        setSlaTemplates(mergedSLA)
        const savedMon = orgData?.monitoring_templates || {}
        const mergedMon = {}
        MONITORING_INDUSTRIES.forEach(ind => { mergedMon[ind] = savedMon[ind] ? { ...MONITORING_DEFAULTS[ind], ...savedMon[ind] } : { ...(MONITORING_DEFAULTS[ind] || { enabled: false, name: `${ind} Monitoring`, monthly_fee: 49, monitored_systems: '', billing_frequency: 'Monthly', escalation_contacts: 2, body: '' }) } })
        setMonitoringTemplates(mergedMon)
      } catch (e) { /* ignore */ }
    }
  }

  const handleLogoUpload = async (e) => {
    const file = e.target.files[0]; if (!file) return
    setUploadingLogo(true)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      const fileExt = file.name.split('.').pop()
      const orgIdVal = (await supabase.from('profiles').select('org_id').eq('id', user.id).single()).data?.org_id
      const r2Path = `${orgIdVal}/logos/${user.id}.${fileExt}`
      const { uploadToR2, getR2Url, BUCKETS } = await import('../r2')
      await uploadToR2(r2Path, file, file.type, BUCKETS.ASSETS)
      const url = await getR2Url(r2Path, 60 * 60 * 24 * 365, BUCKETS.ASSETS)
      const { error } = await supabase.from('profiles').update({ logo_url: r2Path }).eq('id', user.id)
      if (error) { setSuccess(`Error saving logo: ${error.message}`); return }
      setLogoUrl(url); setSuccess('Logo uploaded successfully')
      refreshProfile()
    } catch (err) {
      setSuccess(`Error uploading logo: ${err.message}`)
    } finally {
      setUploadingLogo(false)
    }
  }

  const handleSameAsShipTo = (checked) => {
    setSameAsShipTo(checked)
    if (checked) setForm(prev => ({ ...prev, bill_to_address: prev.ship_to_address, bill_to_city: prev.ship_to_city, bill_to_state: prev.ship_to_state, bill_to_zip: prev.ship_to_zip }))
  }

  const handleSave = async () => {
    setSaving(true); setSuccess(null)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      const { error: profileErr } = await supabase.from('profiles').update({
        full_name: form.full_name, company_name: form.company_name,
        phone: form.phone || null, job_title: form.job_title || null, license_number: form.license_number || null,
        default_markup_percent: parseFloat(form.default_markup_percent) || 35,
        followup_days: form.followup_days, terms_and_conditions: form.terms_and_conditions, about_us: form.about_us || null,
        primary_color: form.primary_color,
        bill_to_address: form.bill_to_address, bill_to_city: form.bill_to_city,
        bill_to_state: form.bill_to_state, bill_to_zip: form.bill_to_zip,
        ship_to_address: form.ship_to_address, ship_to_city: form.ship_to_city,
        ship_to_state: form.ship_to_state, ship_to_zip: form.ship_to_zip,
      }).eq('id', user.id)
      if (profileErr) { setSuccess(`Error saving settings: ${profileErr.message}`); setSaving(false); return }

      if (orgId) {
        const { error: orgErr } = await supabase.from('organizations').update({
          default_hide_material_prices: defaultHideMaterialPrices,
          default_hide_labor_breakdown: defaultHideLaborBreakdown,
          default_lump_sum_labor: defaultLumpSumLabor,
          default_tc_font_size: defaultTcFontSize,
          warranty_templates: warrantyTemplates.filter(t => t.name || t.text),
          // Org-wide billing addresses — shared across all users in the org
          bill_to_address: form.bill_to_address || null,
          bill_to_city:    form.bill_to_city    || null,
          bill_to_state:   form.bill_to_state   || null,
          bill_to_zip:     form.bill_to_zip     || null,
          ship_to_address: form.ship_to_address || null,
          ship_to_city:    form.ship_to_city    || null,
          ship_to_state:   form.ship_to_state   || null,
          ship_to_zip:     form.ship_to_zip     || null,
        }).eq('id', orgId)
        if (orgErr) console.error('Org settings error:', orgErr.message)
        if (defaultCoverPage !== null) {
          const { error: coverErr } = await supabase.from('organizations').update({ default_show_cover_page: defaultCoverPage }).eq('id', orgId)
          if (coverErr) console.error('Cover page default error:', coverErr.message)
        }
      }

      refreshProfile()
      setSuccess('Settings saved successfully')
    } catch (err) {
      setSuccess(`Error: ${err.message}`)
    } finally {
      setSaving(false)
    }
  }

  const handleSaveTemplates = async () => {
    setSavingTemplates(true); setSuccess(null)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      const { error } = await supabase.from('profiles').update({
        email_cadence_early: parseInt(emailTemplates.early_days) || 30,
        email_template_early_subject: emailTemplates.early_subject, email_template_early_body: emailTemplates.early_body,
        email_cadence_14day: parseInt(emailTemplates.day14_days) || 14,
        email_template_14day_subject: emailTemplates.day14_subject, email_template_14day_body: emailTemplates.day14_body,
        email_cadence_7day: parseInt(emailTemplates.day7_days) || 7,
        email_template_7day_subject: emailTemplates.day7_subject, email_template_7day_body: emailTemplates.day7_body,
        email_template_close_subject: emailTemplates.close_subject, email_template_close_body: emailTemplates.close_body,
        email_template_rfq_subject: emailTemplates.rfq_subject, email_template_rfq_body: emailTemplates.rfq_body,
        email_template_send_subject: emailTemplates.send_subject, email_template_send_body: emailTemplates.send_body,
        followup_days: `${emailTemplates.early_days},${emailTemplates.day14_days},${emailTemplates.day7_days},0`
      }).eq('id', user.id)
      if (error) { setSuccess(`Error saving templates: ${error.message}`); return }
      setForm(prev => ({ ...prev, followup_days: `${emailTemplates.early_days},${emailTemplates.day14_days},${emailTemplates.day7_days},0` }))
      setSuccess('Email templates saved successfully')
    } catch (err) {
      setSuccess(`Error: ${err.message}`)
    } finally {
      setSavingTemplates(false)
    }
  }

  const handleSaveInvoicing = async () => {
    setSavingInvoicing(true); setSuccess(null)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      const { error: profileErr } = await supabase.from('profiles').update({
        payment_instructions_payable_to: invoicingForm.payment_instructions_payable_to,
        payment_instructions_bank: invoicingForm.payment_instructions_bank,
        payment_instructions_routing: invoicingForm.payment_instructions_routing,
        payment_instructions_account: invoicingForm.payment_instructions_account,
        payment_instructions_zelle: invoicingForm.payment_instructions_zelle,
        payment_instructions_notes: invoicingForm.payment_instructions_notes,
      }).eq('id', user.id)
      if (profileErr) { setSuccess(`Error saving invoicing: ${profileErr.message}`); return }
      if (profile?.org_id) {
        const { error: orgErr } = await supabase.from('organizations').update({
          cc_fee_percent: parseFloat(invoicingForm.cc_fee_percent) || 3.0,
        }).eq('id', profile.org_id)
        if (orgErr) console.error('Org invoicing error:', orgErr.message)
      }
      setSuccess('Invoicing settings saved')
    } catch (err) {
      setSuccess(`Error: ${err.message}`)
    } finally {
      setSavingInvoicing(false)
    }
  }

  const handleChangePassword = async () => {
    setPasswordError(null); setPasswordSuccess(null)
    if (!passwordForm.current) { setPasswordError('Please enter your current password'); return }
    if (!passwordForm.newPass || !passwordForm.confirm) { setPasswordError('Please fill in all fields'); return }
    if (passwordForm.newPass !== passwordForm.confirm) { setPasswordError('New passwords do not match'); return }
    if (passwordForm.newPass.length < 8) { setPasswordError('Password must be at least 8 characters'); return }
    setSavingPassword(true)
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const token = sessionData?.session?.access_token
      if (!token) { setPasswordError('No active session — please refresh and try again.'); return }

      const res = await fetch('https://qxypaepvmtmkhbssedki.supabase.co/functions/v1/update-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ currentPassword: passwordForm.current, newPassword: passwordForm.newPass }),
      })
      const body = await res.json()
      if (!res.ok) { setPasswordError(body.error || 'Failed to update password'); return }
      setPasswordSuccess('Password updated successfully')
      setPasswordForm({ current: '', newPass: '', confirm: '' })
    } catch (err) {
      setPasswordError(String(err))
    } finally {
      setSavingPassword(false)
    }
  }

  const startMfaEnroll = async () => {
    setMfaSaving(true)
    setMfaEnrollError(null)
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', issuer: 'ForgePt', friendlyName: profile?.email })
    if (error) { setMfaEnrollError(error.message); setMfaSaving(false); return }
    setMfaEnrollData({ factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret })
    setMfaSaving(false)
  }

  const verifyMfaEnroll = async () => {
    if (mfaEnrollCode.length !== 6) return
    setMfaSaving(true)
    setMfaEnrollError(null)
    const { data: challenge, error: ce } = await supabase.auth.mfa.challenge({ factorId: mfaEnrollData.factorId })
    if (ce) { setMfaEnrollError(ce.message); setMfaSaving(false); return }
    const { error } = await supabase.auth.mfa.verify({ factorId: mfaEnrollData.factorId, challengeId: challenge.id, code: mfaEnrollCode })
    if (error) { setMfaEnrollError(error.message); setMfaSaving(false); return }
    const { data } = await supabase.auth.mfa.listFactors()
    setMfaFactors(data?.totp?.filter(f => f.status === 'verified') || [])
    setMfaEnrollData(null)
    setMfaEnrollCode('')
    setMfaSaving(false)
  }

  const disableMfa = async (factorId) => {
    setMfaSaving(true)
    await supabase.auth.mfa.unenroll({ factorId })
    setMfaFactors(prev => prev.filter(f => f.id !== factorId))
    setMfaSaving(false)
  }

  const saveRateCard = async () => {
    setSavingRates(true)
    try {
      await supabase.from('labor_rates').delete().eq('org_id', profile.org_id)
      if (laborRates.length > 0) {
        await supabase.from('labor_rates').insert(laborRates.map((r, i) => ({
          org_id: profile.org_id, role: r.role,
          cost_per_hour: parseFloat(r.cost_per_hour) || 0, bill_rate_per_hour: parseFloat(r.bill_rate_per_hour) || 0,
          unit: r.unit || 'hr', sort_order: i
        })))
      }
      await supabase.from('organizations').update({
        trip_fee_default: parseFloat(orgServiceSettings.trip_fee_default) || 0,
        drive_time_rate_default: parseFloat(orgServiceSettings.drive_time_rate_default) || 0,
        service_billing_mode: orgServiceSettings.service_billing_mode,
        default_tax_rate: parseFloat(orgTaxRate) || null,
      }).eq('id', profile.org_id)
      setSuccess('Rate card saved.')
    } catch (err) { alert('Error saving rate card: ' + err.message) }
    setSavingRates(false)
  }

  const handleSaveSLA = async () => {
    setSavingSLA(true); setSuccess(null)
    await supabase.from('organizations').update({
      feature_regions: regionsEnabled,
      feature_msrp: msrpEnabled,
      feature_sla: slaEnabled, sla_auto_attach: slaAutoAttach, sla_templates: slaTemplates,
      feature_monitoring: monitoringEnabled, monitoring_auto_attach: monitoringAutoAttach, monitoring_templates: monitoringTemplates,
    }).eq('id', orgId)
    setSuccess('SLA & Monitoring settings saved'); setSavingSLA(false)
  }

  const [currentTheme, setCurrentTheme] = useState(() => localStorage.getItem('fp-theme') || 'dark')

  const applyTheme = (t) => {
    setCurrentTheme(t)
    localStorage.setItem('fp-theme', t)
    document.documentElement.setAttribute('data-theme', t)
  }

  const inputClass = "w-full bg-fp-bg text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand"

  const navGroups = [
    { items: [
      { key: 'general', label: 'General' },
      ...(!isTechnician ? [{ key: 'proposals', label: 'Proposals' }] : []),
      { key: 'security', label: 'Security' },
      ...(featureApi ? [{ key: 'ai-agent', label: 'AI Agent' }] : []),
    ] },
    ...(isAdmin && !featureDesignerOnly ? [{
      label: 'Admin',
      items: [
        { key: 'ratecard',     label: 'Rate Card' },
        { key: 'invoicing',    label: 'Invoicing' },
        { key: 'integrations', label: 'Integrations' },
        { key: 'email',        label: 'Email Templates' },
        { key: 'sla',          label: 'SLA & Contracts' },
        { key: 'data',         label: 'Data & Import' },
        { key: 'billing',      label: 'Billing' },
        // Manufacturers: questionnaire → BOM wizards (reps run them from a proposal)
        ...(profile?.organizations?.org_type === 'manufacturer' ? [{ key: 'wizards', label: 'Product Wizards' }] : []),
      ]
    }] : []),
    ...(isAdmin ? [{ items: [{ key: 'designer', label: 'Designer' }, { key: 'tags', label: 'Tags' }, { key: 'regions', label: 'Regions' }, { key: 'api', label: 'API' }] }] : []),
    ...(isDevTeam && !isAdmin ? [{
      label: 'Developer',
      items: [
        { key: 'api',     label: 'API Keys' },
        { key: 'catalog', label: 'Product Catalog' },
      ]
    }] : []),
    ...(isAdmin || featureDesignerOnly || isSalesManager ? [{ label: 'Team', items: [
      ...(isAdmin || featureDesignerOnly ? [{ key: 'team', label: 'Team' }] : []),
      ...((isAdmin || isSalesManager) && !featureDesignerOnly ? [{ key: 'goals', label: 'Goals & Targets' }] : []),
    ] }] : []),
    { items: [{ key: 'feedback', label: 'Request a Feature' }, { key: 'support', label: 'Support' }] },
  ]

  return (
    <div className="flex min-h-screen bg-fp-bg">
      <Sidebar isAdmin={isAdmin} featureProposals={featureProposals} featureCRM={featureCRM} featurePurchaseOrders={featurePurchaseOrders} featureInvoices={featureInvoices} featureSla={featureSla} featureMonitoring={featureMonitoring} role={role} isSalesManager={isSalesManager} isPM={isPM} isTechnician={isTechnician} />
      <div className="flex flex-1 min-w-0">
        {/* Settings nav — desktop sidebar */}
        <div className="hidden lg:block w-52 border-r border-fp-border p-4 shrink-0">
          <p className="text-fp-text font-bold text-lg mb-5 px-3">Settings</p>
          <nav className="space-y-0.5">
            {navGroups.map((group, gi) => (
              <div key={gi} className={gi > 0 ? 'pt-4' : ''}>
                {group.label && (
                  <p className="text-fp-muted/60 text-xs font-semibold uppercase tracking-wider mb-1 px-3">{group.label}</p>
                )}
                {group.items.map(item => (
                  <button key={item.key}
                    onClick={() => { setActiveTab(item.key); setSuccess(null) }}
                    className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors ${
                      activeTab === item.key
                        ? 'bg-fp-card text-fp-text font-medium border-l-2 border-fp-brand pl-[10px]'
                        : 'text-fp-muted hover:text-fp-text hover:bg-fp-card/50'
                    }`}>
                    {item.label}
                  </button>
                ))}
              </div>
            ))}
          </nav>
        </div>

        {/* Tab content */}
        <div className="flex-1 p-6 min-w-0 max-w-3xl">
          {/* Mobile tab selector */}
          <div className="lg:hidden mb-5">
            <select
              value={activeTab}
              onChange={e => { setActiveTab(e.target.value); setSuccess(null) }}
              className="w-full bg-fp-card text-fp-text border border-fp-border rounded-lg px-3 py-2.5 text-sm font-medium focus:outline-none focus:border-fp-brand"
            >
              {navGroups.map((group, gi) =>
                group.label
                  ? <optgroup key={gi} label={group.label}>{group.items.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}</optgroup>
                  : group.items.map(item => <option key={item.key} value={item.key}>{item.label}</option>)
              )}
            </select>
          </div>

          {success && <p className="text-green-400 text-sm mb-4">{success}</p>}

          {activeTab === 'general' && (
            <GeneralTab form={form} setForm={setForm} inputClass={inputClass}
              orgTimezone={orgTimezone} setOrgTimezone={setOrgTimezone}
              passwordForm={passwordForm} setPasswordForm={setPasswordForm} passwordError={passwordError} passwordSuccess={passwordSuccess}
              savingPassword={savingPassword} handleChangePassword={handleChangePassword}
              sameAsShipTo={sameAsShipTo} handleSameAsShipTo={handleSameAsShipTo} profile={profile} saving={saving} handleSave={handleSave}
              currentTheme={currentTheme} applyTheme={applyTheme} readOnly={!isAdmin} />
          )}

          {activeTab === 'proposals' && (
            <ProposalsTab form={form} setForm={setForm} inputClass={inputClass}
              logoUrl={logoUrl} uploadingLogo={uploadingLogo} handleLogoUpload={handleLogoUpload}
              warrantyTemplates={warrantyTemplates} setWarrantyTemplates={setWarrantyTemplates}
              defaultHideMaterialPrices={defaultHideMaterialPrices} setDefaultHideMaterialPrices={setDefaultHideMaterialPrices}
              defaultHideLaborBreakdown={defaultHideLaborBreakdown} setDefaultHideLaborBreakdown={setDefaultHideLaborBreakdown}
              defaultLumpSumLabor={defaultLumpSumLabor} setDefaultLumpSumLabor={setDefaultLumpSumLabor}
              defaultCoverPage={defaultCoverPage} setDefaultCoverPage={setDefaultCoverPage}
              defaultTcFontSize={defaultTcFontSize} setDefaultTcFontSize={setDefaultTcFontSize}
              isAdmin={isAdmin} msrpEnabled={msrpEnabled}
              offersLabor={offersLabor}
              onToggleOffersLabor={async () => {
                const next = !offersLabor
                setOffersLabor(next)
                const { error } = await supabase.from('organizations').update({ offers_labor: next }).eq('id', orgId)
                if (error) { setOffersLabor(!next); alert('Not saved: ' + error.message) }
              }}
              onToggleMsrp={async () => {
                const next = !msrpEnabled
                setMsrpEnabled(next)
                await supabase.from('organizations').update({ feature_msrp: next }).eq('id', orgId)
                refreshProfile()
              }}
              docFont={docFont}
              onChangeDocFont={async (font) => {
                setDocFont(font)
                await supabase.from('organizations').update({ doc_font: font }).eq('id', orgId)
              }}
              pdfTableStyle={pdfTableStyle}
              onChangePdfTableStyle={async () => {
                const next = pdfTableStyle === 'striped' ? 'plain' : 'striped'
                setPdfTableStyle(next)
                await supabase.from('organizations').update({ pdf_table_style: next }).eq('id', orgId)
              }}
              pdfHeaderStyle={pdfHeaderStyle}
              onChangePdfHeaderStyle={async (val) => {
                setPdfHeaderStyle(val)
                await supabase.from('organizations').update({ pdf_header_style: val }).eq('id', orgId)
                refreshProfile()
              }}
              pdfColorHeaders={pdfColorHeaders}
              onChangePdfColorHeaders={async () => {
                const next = !pdfColorHeaders
                setPdfColorHeaders(next)
                await supabase.from('organizations').update({ pdf_color_headers: next }).eq('id', orgId)
                refreshProfile()
              }}
              saving={saving} handleSave={handleSave} readOnly={!isAdmin} />
          )}

          {activeTab === 'invoicing' && isAdmin && (
            <InvoicingTab invoicingForm={invoicingForm} setInvoicingForm={setInvoicingForm} inputClass={inputClass} savingInvoicing={savingInvoicing} handleSaveInvoicing={handleSaveInvoicing} />
          )}

          {activeTab === 'integrations' && isAdmin && (
            <IntegrationsTab
              qboMessage={qboMessage} setQboMessage={setQboMessage} qboConnected={qboConnected} setQboConnected={setQboConnected} qboCompanyName={qboCompanyName} setQboCompanyName={setQboCompanyName} connectingQBO={connectingQBO} setConnectingQBO={setConnectingQBO}
              googleMessage={googleMessage} setGoogleMessage={setGoogleMessage} googleConnected={googleConnected} setGoogleConnected={setGoogleConnected} googleEmail={googleEmail} setGoogleEmail={setGoogleEmail} connectingGoogle={connectingGoogle} setConnectingGoogle={setConnectingGoogle}
              microsoftMessage={microsoftMessage} setMicrosoftMessage={setMicrosoftMessage} microsoftConnected={microsoftConnected} setMicrosoftConnected={setMicrosoftConnected} microsoftEmail={microsoftEmail} setMicrosoftEmail={setMicrosoftEmail} connectingMicrosoft={connectingMicrosoft} setConnectingMicrosoft={setConnectingMicrosoft}
              inboundMessage={inboundMessage} setInboundMessage={setInboundMessage} inboundEnabled={inboundEnabled} setInboundEnabled={setInboundEnabled} inboundDomain={inboundDomain} setInboundDomain={setInboundDomain} inboundVerified={inboundVerified} setInboundVerified={setInboundVerified}
              inboundAutoReply={inboundAutoReply} setInboundAutoReply={setInboundAutoReply} savingInbound={savingInbound} setSavingInbound={setSavingInbound} verifyingInbound={verifyingInbound} setVerifyingInbound={setVerifyingInbound}
              squareMessage={squareMessage} setSquareMessage={setSquareMessage} squareConnected={squareConnected} setSquareConnected={setSquareConnected} squareMerchantId={squareMerchantId} setSquareMerchantId={setSquareMerchantId} connectingSquare={connectingSquare} setConnectingSquare={setConnectingSquare}
              stripeMessage={stripeMessage} setStripeMessage={setStripeMessage} stripeConnected={stripeConnected} setStripeConnected={setStripeConnected} connectingStripe={connectingStripe} setConnectingStripe={setConnectingStripe}
              orgId={orgId} profile={profile} />
          )}

          {activeTab === 'sla' && isAdmin && (
            <SlaTab
              slaEnabled={slaEnabled} setSlaEnabled={setSlaEnabled} slaAutoAttach={slaAutoAttach} setSlaAutoAttach={setSlaAutoAttach}
              monitoringEnabled={monitoringEnabled} setMonitoringEnabled={setMonitoringEnabled} monitoringAutoAttach={monitoringAutoAttach} setMonitoringAutoAttach={setMonitoringAutoAttach}
              slaTemplates={slaTemplates} setSlaTemplates={setSlaTemplates} monitoringTemplates={monitoringTemplates} setMonitoringTemplates={setMonitoringTemplates}
              expandedSLAIndustry={expandedSLAIndustry} setExpandedSLAIndustry={setExpandedSLAIndustry}
              expandedSLATier={expandedSLATier} setExpandedSLATier={setExpandedSLATier}
              expandedMonIndustry={expandedMonIndustry} setExpandedMonIndustry={setExpandedMonIndustry}
              handleSaveSLA={handleSaveSLA} savingSLA={savingSLA} inputClass={inputClass} />
          )}

          {activeTab === 'ratecard' && isAdmin && (
            <RateCardTab laborRates={laborRates} setLaborRates={setLaborRates} form={form} setForm={setForm}
              orgServiceSettings={orgServiceSettings} setOrgServiceSettings={setOrgServiceSettings}
              orgTaxRate={orgTaxRate} setOrgTaxRate={setOrgTaxRate}
              savingRates={savingRates}
              onSave={async () => {
                await supabase.from('profiles').update({ default_markup_percent: parseFloat(form.default_markup_percent) || 35 }).eq('id', profile.id)
                await saveRateCard()
              }} />
          )}

          {activeTab === 'designer' && isAdmin && <DesignerTab />}
          {activeTab === 'wizards' && isAdmin && profile?.organizations?.org_type === 'manufacturer' && <ProductWizardsTab />}

          {activeTab === 'tags' && isAdmin && <TagsTab />}
          {activeTab === 'regions' && isAdmin && <RegionsTab regionsEnabled={regionsEnabled} setRegionsEnabled={setRegionsEnabled} />}
          {activeTab === 'api' && (isAdmin || isDevTeam) && <ApiTab featureApi={featureApi} />}
          {activeTab === 'ai-agent' && <AiAgentTab featureApi={featureApi} />}

          {activeTab === 'catalog' && isDevTeam && !isAdmin && (
            <div className="p-6">
              <h2 className="text-fp-text text-lg font-bold mb-1">Product Catalog</h2>
              <p className="text-fp-muted text-sm mb-6">Upload or manage your global product library used in embedded sessions.</p>
              <GlobalProductsImport />
            </div>
          )}

          {activeTab === 'data' && isAdmin && (
            <DataImportTab
              importType={importType} setImportType={setImportType}
              importFile={importFile} setImportFile={setImportFile}
              importPreview={importPreview} setImportPreview={setImportPreview}
              importHeaders={importHeaders} setImportHeaders={setImportHeaders}
              importing={importing} setImporting={setImporting}
              importResults={importResults} setImportResults={setImportResults}
              locationMatchType={locationMatchType} setLocationMatchType={setLocationMatchType}
              locationMatchClient={locationMatchClient} setLocationMatchClient={setLocationMatchClient}
              importClients={importClients} setImportClients={setImportClients}
              supabase={supabase} />
          )}

          {activeTab === 'email' && isAdmin && (
            <EmailTemplatesTab emailTemplates={emailTemplates} setEmailTemplates={setEmailTemplates}
              expandedStage={expandedStage} setExpandedStage={setExpandedStage}
              savingTemplates={savingTemplates} handleSaveTemplates={handleSaveTemplates} />
          )}

          {activeTab === 'team' && <TeamSettingsTab featureDesignerOnly={featureDesignerOnly} />}
          {activeTab === 'goals' && (isAdmin || isSalesManager) && <GoalsTab />}

          {activeTab === 'feedback' && <FeedbackTab profile={profile} />}

          {activeTab === 'support' && (
            <div className="space-y-6 max-w-lg">
              <div className="bg-fp-inset rounded-xl p-4">
                <p className="text-fp-muted text-xs mb-1">Your support code</p>
                <div className="flex items-center gap-2">
                  <code className="text-fp-text font-mono text-lg tracking-widest">{profile?.id?.slice(0, 8).toUpperCase()}</code>
                  <button
                    onClick={() => { navigator.clipboard.writeText(profile?.id?.slice(0, 8).toUpperCase()); setSupportCodeCopied(true); setTimeout(() => setSupportCodeCopied(false), 2000) }}
                    className="text-xs text-fp-muted hover:text-fp-text transition-colors"
                  >
                    {supportCodeCopied ? 'Copied!' : 'Copy'}
                  </button>
                </div>
                <p className="text-fp-muted text-xs mt-1">Provide this code when contacting support so we can locate your account quickly.</p>
              </div>

              <div>
                <h3 className="text-fp-text font-semibold text-sm mb-3">Contact Support</h3>
                <a
                  href="mailto:Hello@goforgept.com"
                  className="inline-flex items-center gap-2 bg-fp-brand text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors"
                >
                  Email Hello@goforgept.com
                </a>
                <p className="text-fp-muted text-xs mt-2">We typically respond within 1 business day.</p>
              </div>

              <div>
                <h3 className="text-fp-text font-semibold text-sm mb-1">Remote Support — Desktop</h3>
                <p className="text-fp-muted text-xs mb-3">We can view your screen remotely to help troubleshoot issues on Mac or Windows.</p>
                <ol className="text-fp-muted text-xs space-y-2 list-decimal list-inside">
                  <li>Visit <a href="https://remotedesktop.google.com/support" target="_blank" rel="noreferrer" className="text-fp-brand hover:underline">remotedesktop.google.com/support</a> in Chrome</li>
                  <li>Click <strong className="text-fp-text">Generate Code</strong> and copy the one-time access code</li>
                  <li>Email the code to <a href="mailto:Hello@goforgept.com" className="text-fp-brand hover:underline">Hello@goforgept.com</a> along with your support code above</li>
                </ol>
              </div>

              <div>
                <h3 className="text-fp-text font-semibold text-sm mb-1">Remote Support — iPhone / iPad</h3>
                <p className="text-fp-muted text-xs mb-3">Record a screen share showing the issue and send it to us.</p>
                <ol className="text-fp-muted text-xs space-y-2 list-decimal list-inside">
                  <li>Swipe down from the top-right corner to open Control Center</li>
                  <li>Tap the Screen Recording button (circle inside a circle) to start recording</li>
                  <li>Reproduce the issue, then stop the recording from Control Center</li>
                  <li>Email the video along with your support code to <a href="mailto:Hello@goforgept.com" className="text-fp-brand hover:underline">Hello@goforgept.com</a></li>
                </ol>
              </div>
            </div>
          )}

          {activeTab === 'billing' && isAdmin && <BillingTab />}

          {activeTab === 'security' && (
            <div className="space-y-6 max-w-lg">
              <div>
                <h3 className="text-fp-text font-semibold text-sm mb-1">Two-Factor Authentication</h3>
                <p className="text-fp-muted text-xs mb-4">Add an extra layer of security to your account using an authenticator app like Google Authenticator or Authy.</p>

                {mfaFactors.length > 0 ? (
                  <div className="bg-fp-inset rounded-xl p-4 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 bg-green-500/10 rounded-lg flex items-center justify-center text-green-400 text-sm">✓</div>
                      <div>
                        <p className="text-fp-text text-sm font-medium">2FA is enabled</p>
                        <p className="text-fp-muted text-xs">Authenticator app</p>
                      </div>
                    </div>
                    <button
                      onClick={() => disableMfa(mfaFactors[0].id)}
                      disabled={mfaSaving}
                      className="text-xs text-red-400 hover:text-red-300 transition-colors disabled:opacity-50"
                    >
                      {mfaSaving ? 'Disabling...' : 'Disable'}
                    </button>
                  </div>
                ) : mfaEnrollData ? (
                  <div className="space-y-4">
                    <p className="text-fp-muted text-xs">Scan this QR code with your authenticator app, then enter the 6-digit code to verify.</p>
                    <div className="bg-white rounded-xl p-4 inline-block" dangerouslySetInnerHTML={{ __html: mfaEnrollData.qrCode }} />
                    <div>
                      <p className="text-fp-muted text-xs mb-1">Or enter this key manually:</p>
                      <code className="text-fp-text text-xs bg-fp-inset px-2 py-1 rounded font-mono break-all">{mfaEnrollData.secret}</code>
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={mfaEnrollCode}
                      onChange={e => setMfaEnrollCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="000000"
                      className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-center tracking-[0.3em] text-lg focus:outline-none focus:border-fp-brand"
                    />
                    {mfaEnrollError && <p className="text-red-400 text-xs">{mfaEnrollError}</p>}
                    <div className="flex gap-2">
                      <button
                        onClick={verifyMfaEnroll}
                        disabled={mfaSaving || mfaEnrollCode.length !== 6}
                        className="flex-1 bg-fp-brand text-white py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors disabled:opacity-50"
                      >
                        {mfaSaving ? 'Verifying...' : 'Verify & Enable'}
                      </button>
                      <button
                        onClick={() => { setMfaEnrollData(null); setMfaEnrollCode(''); setMfaEnrollError(null) }}
                        className="px-4 py-2 text-fp-muted hover:text-fp-text text-sm transition-colors"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={startMfaEnroll}
                    disabled={mfaSaving}
                    className="bg-fp-brand text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors disabled:opacity-50"
                  >
                    {mfaSaving ? 'Setting up...' : 'Enable 2FA'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function FeedbackTab({ profile }) {
  const [form, setForm] = useState({ title: '', description: '', category: 'feature' })
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)

  const handleSubmit = async () => {
    if (!form.title.trim() || !profile?.org_id) return
    setSubmitting(true)
    await supabase.from('roadmap_items').insert({
      org_id:       profile.org_id,
      title:        form.title.trim(),
      description:  form.description.trim() || null,
      category:     form.category,
      status:       'backlog',
      requested_by: profile.id,
    })
    setSubmitting(false)
    setSubmitted(true)
    setForm({ title: '', description: '', category: 'feature' })
  }

  const inputClass = "w-full bg-fp-bg text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand placeholder-[#8A9AB0]"

  return (
    <div className="space-y-6 max-w-xl">
      <div>
        <h2 className="text-fp-text font-bold text-xl mb-1">Request a Feature</h2>
        <p className="text-fp-muted text-sm">Have an idea or something you wish ForgePt could do? Let us know — we read every submission and use this to shape the product roadmap.</p>
      </div>

      {submitted ? (
        <div className="bg-green-500/10 border border-green-500/30 rounded-xl px-5 py-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-green-400 font-semibold text-sm">Request submitted — thank you!</p>
            <p className="text-fp-muted text-xs mt-0.5">We'll review it and update the roadmap accordingly.</p>
          </div>
          <button onClick={() => setSubmitted(false)} className="text-fp-muted hover:text-fp-text text-xs transition-colors flex-shrink-0">Submit another</button>
        </div>
      ) : (
        <div className="bg-fp-card border border-fp-border rounded-xl p-5 space-y-4">
          <div>
            <label className="text-fp-muted text-xs font-semibold uppercase tracking-wide block mb-1">What do you need? *</label>
            <input type="text" placeholder="Short title for your request" value={form.title}
              onChange={e => setForm(p => ({ ...p, title: e.target.value }))} className={inputClass} />
          </div>
          <div>
            <label className="text-fp-muted text-xs font-semibold uppercase tracking-wide block mb-1">More Detail</label>
            <textarea rows={4} placeholder="Why would this help you or your customers?"
              value={form.description} onChange={e => setForm(p => ({ ...p, description: e.target.value }))}
              className={`${inputClass} resize-none`} />
          </div>
          <div>
            <label className="text-fp-muted text-xs font-semibold uppercase tracking-wide block mb-1">Type</label>
            <select value={form.category} onChange={e => setForm(p => ({ ...p, category: e.target.value }))}
              className="bg-fp-bg text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand">
              <option value="feature">New Feature</option>
              <option value="improvement">Improvement to existing</option>
              <option value="bug_fix">Bug Fix</option>
              <option value="product">Product / Catalog</option>
            </select>
          </div>
          <button onClick={handleSubmit} disabled={submitting || !form.title.trim()}
            className="bg-fp-brand text-white px-5 py-2 rounded-lg text-sm font-semibold hover:opacity-90 transition-colors disabled:opacity-50">
            {submitting ? 'Submitting...' : 'Submit Request'}
          </button>
        </div>
      )}
    </div>
  )
}

function BillingTab() {
  const [billing, setBilling] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    supabase.functions.invoke('stripe-org-billing').then(({ data, error: err }) => {
      if (err) setError(err.message || 'Failed to load billing info')
      else if (data?.error) setError(data.error)
      else setBilling(data)
      setLoading(false)
    })
  }, [])

  const formatAmount = (cents, interval) => {
    if (!cents) return '—'
    const dollars = (cents / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    return `$${dollars} / ${interval || 'mo'}`
  }

  const formatDate = (unix) => {
    if (!unix) return '—'
    return new Date(unix * 1000).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
  }

  const statusColor = (s) => {
    if (s === 'active') return 'text-green-400 bg-green-400/10'
    if (s === 'past_due') return 'text-yellow-400 bg-yellow-400/10'
    if (s === 'canceled' || s === 'cancelled') return 'text-red-400 bg-red-400/10'
    return 'text-fp-muted bg-fp-inset'
  }

  const statusLabel = (s) => {
    if (s === 'active') return 'Active'
    if (s === 'past_due') return 'Past Due'
    if (s === 'canceled' || s === 'cancelled') return 'Canceled'
    return s || 'Unknown'
  }

  if (loading) return <div className="text-fp-muted text-sm">Loading billing info...</div>
  if (error) return <div className="text-red-400 text-sm">{error}</div>
  if (billing && !billing.connected) return (
    <div className="max-w-lg space-y-6">
      <h3 className="text-fp-text font-semibold text-sm">Billing</h3>
      <div className="bg-fp-card rounded-xl border border-fp-border divide-y divide-fp-border">
        <div className="flex items-center justify-between px-4 py-3">
          <span className="text-fp-muted text-sm">Status</span>
          <span className="text-xs font-semibold px-2 py-0.5 rounded-full text-fp-brand bg-fp-brand/10">
            {billing.billing_status === 'trial' ? 'Trial' : (billing.billing_status || 'Trial')}
          </span>
        </div>
        {billing.plan && (
          <div className="flex items-center justify-between px-4 py-3">
            <span className="text-fp-muted text-sm">Plan</span>
            <span className="text-fp-text text-sm font-medium">{billing.plan}</span>
          </div>
        )}
      </div>
      <p className="text-fp-muted text-xs">To upgrade or make changes, contact <a href="mailto:Hello@goforgept.com" className="text-fp-brand hover:underline">Hello@goforgept.com</a>.</p>
    </div>
  )

  return (
    <div className="max-w-lg space-y-6">
      <h3 className="text-fp-text font-semibold text-sm">Billing</h3>
      <div className="bg-fp-card rounded-xl border border-fp-border divide-y divide-fp-border">
        <div className="flex items-center justify-between px-4 py-3">
          <span className="text-fp-muted text-sm">Plan</span>
          <span className="text-fp-text text-sm font-medium">{billing.plan || '—'}</span>
        </div>
        <div className="flex items-center justify-between px-4 py-3">
          <span className="text-fp-muted text-sm">Status</span>
          <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${statusColor(billing.billing_status)}`}>
            {statusLabel(billing.billing_status)}
          </span>
        </div>
        <div className="flex items-center justify-between px-4 py-3">
          <span className="text-fp-muted text-sm">Amount</span>
          <span className="text-fp-text text-sm font-medium">{formatAmount(billing.amount, billing.interval)}</span>
        </div>
        <div className="flex items-center justify-between px-4 py-3">
          <span className="text-fp-muted text-sm">Next billing date</span>
          <span className="text-fp-text text-sm font-medium">{formatDate(billing.next_billing_date)}</span>
        </div>
        {billing.cancel_at_period_end && (
          <div className="px-4 py-3">
            <p className="text-yellow-400 text-xs">Your subscription will not renew. Access continues until {formatDate(billing.next_billing_date)}.</p>
          </div>
        )}
      </div>
      <p className="text-fp-muted text-xs">To make changes to your plan or payment method, contact <a href="mailto:Hello@goforgept.com" className="text-fp-brand hover:underline">Hello@goforgept.com</a>.</p>
    </div>
  )
}

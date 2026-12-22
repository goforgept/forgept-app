import { useEffect, useState, useCallback, useRef } from 'react'
import { savePdf, nativeDownload } from '../nativeDownload'
import { useParams, useNavigate } from 'react-router-dom'
import { supabase } from '../supabase'
import Sidebar from '../components/Sidebar'
import { useProfile } from '../context/ProfileContext'
import { usePermissions } from '../hooks/usePermissions'
import SignaturePad from '../components/SignaturePad'
import ChecklistTab from '../components/job/ChecklistTab'
import FulfillmentTab from '../components/job/FulfillmentTab'
import ChangeOrdersTab from '../components/job/ChangeOrdersTab'
import POTab from '../components/job/POTab'
import CostReportTab from '../components/job/CostReportTab'
import TechLogTab from '../components/job/TechLogTab'
import PhotosTab from '../components/job/PhotosTab'
import ProposalTab from '../components/job/ProposalTab'
import POModal from '../components/job/POModal'
import ScheduleModal from '../components/job/ScheduleModal'
import NotifyModal from '../components/job/NotifyModal'
import ChangeOrderModal from '../components/job/ChangeOrderModal'
import AIATab from '../components/job/AIATab'
import BillingsTab from '../components/job/BillingsTab'
import { JOB_STATUSES } from './Jobs'
import { renderHtmlToPdf } from '../components/proposal/RichTextEditor'

const AUTO_CHECK_TYPES = [
  { type: 'proposal_signed', label: 'Proposal signed', icon: '✍️' },
  { type: 'po_generated', label: 'Materials ordered (PO generated)', icon: '📦' },
  { type: 'parts_received', label: 'Materials received', icon: '✅' },
  { type: 'invoice_sent', label: 'Invoice sent', icon: '🧾' },
  { type: 'payment_received', label: 'Payment received', icon: '💰' },
  { type: 'email_sent', label: 'Client notified', icon: '✉️' },
  { type: 'scheduled', label: 'Job scheduled', icon: '📅' },
  { type: 'photos_uploaded', label: 'Site photos uploaded', icon: '📷' },
]

const MANUAL_DEFAULTS = [
  'Site walk completed',
  'Permits obtained',
  'Installation complete',
  'System tested & signed off',
  'Punch list cleared',
  'As-built documentation complete',
]

const STATUS_COLORS = {
  'Pending':          'bg-fp-inset text-fp-muted',
  'Scheduled':        'bg-purple-500/20 text-purple-400',
  'In Progress':      'bg-green-500/20 text-green-400',
  'Waiting on Parts': 'bg-orange-500/20 text-orange-400',
  'Punch List':       'bg-cyan-500/20 text-cyan-400',
  'On Hold':          'bg-yellow-500/20 text-yellow-400',
  'Completed':        'bg-blue-500/20 text-blue-400',
  'Cancelled':        'bg-red-500/20 text-red-400',
}

const fmt = (n) => (n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })


export default function JobDetail({ isAdmin, featureProposals = true, featureCRM = false, featurePurchaseOrders = true, featureInvoices = true, featureInventory = false, role = 'admin', isPM = false, isTechnician = false }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const { profile } = useProfile()
  const { canWrite } = usePermissions()
  const pdfStriped = (profile?.organizations?.pdf_table_style || 'striped') === 'striped'
  const [job, setJob] = useState(null)
  const [editingJobName, setEditingJobName] = useState(false)
  const [jobNameDraft, setJobNameDraft] = useState('')
  const [editingJobNumber, setEditingJobNumber] = useState(false)
  const [jobNumberDraft, setJobNumberDraft] = useState('')
  const [proposal, setProposal] = useState(null)
  const [lineItems, setLineItems] = useState([])
  const [checklist, setChecklist] = useState([])
  const [changeOrders, setChangeOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState('checklist')
  const [jobStages, setJobStages] = useState(JOB_STATUSES.map(s => ({ key: s.key, name: s.key, color: s.color })))
  const [moreOpen, setMoreOpen] = useState(false)
  const [techPickerOpen, setTechPickerOpen] = useState(false)
  const moreRef = useRef(null)
  const [savingStatus, setSavingStatus] = useState(false)
  const [orgProfiles, setOrgProfiles] = useState([])
  const [orgTimezone, setOrgTimezone] = useState('America/Chicago')
  // Freeform PO line items (from purchase_order_line_items where job_id = id)
  const [freeformPOItems, setFreeformPOItems] = useState([])
  const [proposalSections, setProposalSections] = useState([])
  const [proposalLocations, setProposalLocations] = useState([])
  const [laborRates, setLaborRates] = useState([])

  // Bulk BOM edit
  const [editingBOM, setEditingBOM] = useState(false)
  const [editLines, setEditLines] = useState([])
  const [selectedLines, setSelectedLines] = useState(new Set())
  const [bulkField, setBulkField] = useState('')
  const [bulkValue, setBulkValue] = useState('')
  const [savingBOM, setSavingBOM] = useState(false)
  const [vendors, setVendors] = useState([])

  // PO generation
  const [selectedForPO, setSelectedForPO] = useState(new Set())
  const [showPOModal, setShowPOModal] = useState(false)
  const [poVendorEmail, setPOVendorEmail] = useState('')
  const [poNumber, setPONumber] = useState('')
  const [poAutoNumber, setPOAutoNumber] = useState(true)
  const [poSendMode, setPoSendMode] = useState('download') // 'download' | 'email'
  const [generatingPO, setGeneratingPO] = useState(false)

  // Change order modal
  const [showCOModal, setShowCOModal] = useState(false)
  const [coForm, setCoForm] = useState({ name: '', description: '', line_items: [], labor_items: [], tax_percent: 0 })
  const [savingCO, setSavingCO] = useState(false)
  const [editingCOId, setEditingCOId] = useState(null)

  // Checklist add
  const [newCheckItem, setNewCheckItem] = useState('')
  const [savingCheck, setSavingCheck] = useState(false)

  const [jobInvoices, setJobInvoices] = useState([])

  // Tech daily logs
  const [techLogs, setTechLogs] = useState([])

  // Site photos
  const [photos, setPhotos] = useState([])
  const [showPhotosModal, setShowPhotosModal] = useState(false)
  const [uploadingPhoto, setUploadingPhoto] = useState(false)
  const [photoCategory, setPhotoCategory] = useState('Other')

  // Notify customer prompt
  const [showNotifyModal, setShowNotifyModal] = useState(false)
  const [notifyMessage, setNotifyMessage] = useState('')
  const [sendingNotify, setSendingNotify] = useState(false)

  const [showSignaturePad, setShowSignaturePad] = useState(false)
  const [savingSignature,  setSavingSignature]  = useState(false)

  // Schedule tech modal
  const [showScheduleModal, setShowScheduleModal] = useState(false)
  const [schedTechId, setSchedTechId] = useState('')
  const [schedDate, setSchedDate] = useState('')
  const [schedHours, setSchedHours] = useState('4')
  const [savingSchedule, setSavingSchedule] = useState(false)
  const [jobSchedules, setJobSchedules] = useState([])

  useEffect(() => { if (profile?.org_id) fetchAll() }, [id, profile?.org_id])
  useEffect(() => {
    const handler = (e) => { if (moreRef.current && !moreRef.current.contains(e.target)) setMoreOpen(false) }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const fetchAll = async () => {
    const { data: jobData } = await supabase
      .from('jobs')
      .select('*, clients(company, email, client_name), profiles!jobs_assigned_pm_fkey(full_name, email)')
      .eq('id', id)
      .single()
    setJob(jobData)

    if (profile?.org_id) {
      const { data: profilesData } = await supabase
        .from('profiles')
        .select('id, full_name, email, role, labor_role')
        .eq('org_id', profile.org_id)
        .order('full_name')
      setOrgProfiles(profilesData || [])
      const { data: orgData } = await supabase.from('organizations').select('timezone').eq('id', profile.org_id).single()
      setOrgTimezone(orgData?.timezone || 'America/Chicago')
      const { data: stagesData } = await supabase.from('job_stages').select('*').eq('org_id', profile.org_id).order('position')
      if (stagesData && stagesData.length > 0) setJobStages(stagesData.map(s => ({ ...s, key: s.name })))
    }

    if (jobData?.proposal_id) {
      const { data: propData } = await supabase
        .from('proposals')
        .select('id, proposal_name, proposal_value, total_your_cost, total_gross_margin_percent, status, client_email, scope_of_work, labor_items, quote_number, user_id, collaborator_ids, team_roles')
        .eq('id', jobData.proposal_id)
        .single()
      setProposal(propData)

      const { data: sectionsData } = await supabase
        .from('proposal_sections')
        .select('id, name, include_labor, labor_items, proposal_location_id')
        .eq('proposal_id', jobData.proposal_id)
        .order('position')
      setProposalSections(sectionsData || [])

      const { data: locData } = await supabase
        .from('proposal_locations')
        .select('id, name, address, city, state')
        .eq('proposal_id', jobData.proposal_id)
        .order('sort_order', { ascending: true })
      setProposalLocations(locData || [])

      const { data: lineData } = await supabase
        .from('bom_line_items')
        .select('*')
        .eq('proposal_id', jobData.proposal_id)
      setLineItems(lineData || [])
      setEditLines(lineData || [])

      const { data: invData } = await supabase
        .from('invoices')
        .select('id, invoice_number, status, total, balance_due, amount_paid, due_date, created_at, description')
        .eq('proposal_id', jobData.proposal_id)
        .order('created_at', { ascending: true })
      setJobInvoices(invData || [])

      if (profile?.org_id) {
        const { data: vendorData } = await supabase
          .from('vendors')
          .select('id, vendor_name, default_markup_percent, contact_email')
          .eq('org_id', profile.org_id)
          .eq('active', true)
          .order('vendor_name')
        setVendors(vendorData || [])
      }
    }

    setFreeformPOItems([])

    // Fetch checklist
    const { data: checkData } = await supabase
      .from('job_checklist_items')
      .select('*')
      .eq('job_id', id)
      .order('sort_order', { ascending: true })

    if (checkData && checkData.length > 0) {
      setChecklist(checkData)
    } else {
      await createDefaultChecklist(id, profile?.org_id)
      const { data: freshCheck } = await supabase
        .from('job_checklist_items')
        .select('*')
        .eq('job_id', id)
        .order('sort_order', { ascending: true })
      setChecklist(freshCheck || [])
    }

    // Fetch change orders
    const { data: coData } = await supabase
      .from('change_orders')
      .select('*')
      .eq('job_id', id)
      .order('created_at', { ascending: false })
    setChangeOrders(coData || [])

    // Fetch tech daily logs
    const { data: logData } = await supabase
      .from('tech_daily_logs')
      .select('*, profiles(full_name, labor_role)')
      .eq('job_id', id)
      .order('log_date', { ascending: false })
    setTechLogs(logData || [])

    if (profile?.org_id) {
      const { data: ratesData } = await supabase
        .from('labor_rates')
        .select('role, cost_per_hour')
        .eq('org_id', profile.org_id)
        .order('sort_order')
      setLaborRates(ratesData || [])
    }

    await autoCheckItems(id, jobData)

    // Fetch existing tech schedules for this job
    const { data: schedData } = await supabase
      .from('job_tech_schedules')
      .select('*, profiles(full_name)')
      .eq('job_id', id)
      .gte('date', new Date().toISOString().split('T')[0])
      .order('date', { ascending: true })
    setJobSchedules(schedData || [])

    // Fetch job photos
    const { data: photoData } = await supabase
      .from('job_photos')
      .select('*')
      .eq('job_id', id)
      .order('created_at', { ascending: true })

    // Generate R2 signed URLs
    const { getR2Url, BUCKETS } = await import('../r2')
    const photosWithUrls = await Promise.all((photoData || []).map(async (photo) => {
      if (photo.url?.startsWith('http')) return photo // old Supabase URL
      const signedUrl = await getR2Url(photo.storage_path, 60 * 60 * 24, BUCKETS.PHOTOS)
      return { ...photo, url: signedUrl || photo.url }
    }))
    setPhotos(photosWithUrls)

    setLoading(false)
  }

  const createDefaultChecklist = async (jobId, orgId) => {
    const items = [
      ...AUTO_CHECK_TYPES.map((a, i) => ({
        job_id: jobId, org_id: orgId, label: a.label,
        is_auto: true, auto_check_type: a.type,
        completed: false, sort_order: i
      })),
      ...MANUAL_DEFAULTS.map((label, i) => ({
        job_id: jobId, org_id: orgId, label,
        is_auto: false, auto_check_type: null,
        completed: false, sort_order: AUTO_CHECK_TYPES.length + i
      }))
    ]
    await supabase.from('job_checklist_items').insert(items)
  }

  const autoCheckItems = async (jobId, jobData) => {
    if (!jobData?.proposal_id) return
    const checks = {}
    const { data: allBomItems } = await supabase.from('bom_line_items').select('po_status').eq('proposal_id', jobData.proposal_id)
    const orderedItems = (allBomItems || []).filter(l => l.po_status === 'PO Sent' || l.po_status === 'Received')
    checks['po_generated'] = (allBomItems || []).length > 0 && orderedItems.length === (allBomItems || []).length
    const { data: bomItems } = await supabase.from('bom_line_items').select('po_status').eq('proposal_id', jobData.proposal_id)
    const hasPOs = (bomItems || []).some(l => l.po_status === 'PO Sent')
    checks['parts_received'] = hasPOs && (bomItems || []).every(l => !l.po_status || l.po_status === 'Received')
    const { data: invoices } = await supabase.from('invoices').select('id, status, total').eq('proposal_id', jobData.proposal_id)
    checks['invoice_sent'] = (invoices || []).some(i => i.status === 'Sent' || i.status === 'Paid')
    checks['payment_received'] = (invoices || []).some(i => i.status === 'Paid')

    // AIA jobs: don't check off until the full contract amount has been invoiced
    if (jobData.billing_type === 'AIA' && jobData.proposal_id) {
      const { data: prop } = await supabase.from('proposals').select('total_customer_value').eq('id', jobData.proposal_id).single()
      const contractSum = prop?.total_customer_value || 0
      const totalInvoiced = (invoices || []).reduce((sum, inv) => sum + (inv.total || 0), 0)
      const fullyInvoiced = contractSum > 0 && totalInvoiced >= contractSum * 0.99
      checks['invoice_sent'] = fullyInvoiced
      checks['payment_received'] = fullyInvoiced && (invoices || []).every(i => i.status === 'Paid')
    }
    const { data: photos } = await supabase.from('proposal_photos').select('id').eq('proposal_id', jobData.proposal_id)
    checks['photos_uploaded'] = (photos || []).length > 0
    const { data: activities } = await supabase.from('activities').select('type').eq('proposal_id', jobData.proposal_id)
    checks['email_sent'] = (activities || []).some(a => a.type === 'email')
    checks['scheduled'] = !!jobData.start_date

    for (const [checkType, isComplete] of Object.entries(checks)) {
      if (isComplete) {
        await supabase.from('job_checklist_items')
          .update({ completed: true, completed_at: new Date().toISOString() })
          .eq('job_id', jobId)
          .eq('auto_check_type', checkType)
          .eq('completed', false)
      }
    }
  }

  const toggleCheckItem = async (item) => {
    const newVal = !item.completed
    await supabase.from('job_checklist_items').update({
      completed: newVal,
      completed_at: newVal ? new Date().toISOString() : null,
      completed_by: profile?.id || null
    }).eq('id', item.id)
    setChecklist(prev => prev.map(c => c.id === item.id ? { ...c, completed: newVal } : c))
    if (item.auto_check_type === 'scheduled' || item.label.toLowerCase().includes('schedul')) {
      if (newVal && job?.clients?.email) {
        setNotifyMessage(`Hi ${job.clients.client_name || job.clients.company},\n\nYour job has been scheduled. Our team will be on site as planned. Please don't hesitate to reach out if you have any questions.\n\nThank you for your business.`)
        setShowNotifyModal(true)
      }
    }
  }

  const addCheckItem = async () => {
    if (!newCheckItem.trim()) return
    setSavingCheck(true)
    const { data } = await supabase.from('job_checklist_items').insert({
      job_id: id, org_id: profile?.org_id, label: newCheckItem.trim(),
      is_auto: false, completed: false, sort_order: checklist.length
    }).select().single()
    if (data) setChecklist(prev => [...prev, data])
    setNewCheckItem('')
    setSavingCheck(false)
  }

  const deleteCheckItem = async (itemId) => {
    await supabase.from('job_checklist_items').delete().eq('id', itemId)
    setChecklist(prev => prev.filter(c => c.id !== itemId))
  }

  const updateJobStatus = async (status) => {
    setSavingStatus(true)
    await supabase.from('jobs').update({ status }).eq('id', id)
    setJob(prev => ({ ...prev, status }))
    setSavingStatus(false)
  }

  const updateBillingType = async (billing_type) => {
    const { error } = await supabase.from('jobs').update({ billing_type }).eq('id', id)
    if (error) { console.error('billing_type save error:', error); alert('Could not save billing type: ' + error.message); return }
    setJob(prev => ({ ...prev, billing_type }))
  }

  const updateJobDates = async (field, value) => {
    await supabase.from('jobs').update({ [field]: value || null }).eq('id', id)
    setJob(prev => ({ ...prev, [field]: value }))
    if (field === 'start_date' && value && job?.clients?.email) {
      setNotifyMessage(`Hi ${job.clients.client_name || job.clients.company},\n\nYour job has been scheduled to start on ${new Date(value).toLocaleDateString()}. We look forward to working with you.\n\nPlease reach out with any questions.`)
      setShowNotifyModal(true)
    }
  }

  // Adds someone to the deal team; a role is only set if they don't already have one
  const addToProposalCollaborators = async (userId, role = null) => {
    if (!proposal?.id || !userId) return
    const { data: propData } = await supabase.from('proposals').select('user_id, collaborator_ids, team_roles').eq('id', proposal.id).single()
    if (!propData || propData.user_id === userId) return
    const existing = propData.collaborator_ids || []
    const roles = { ...(propData.team_roles || {}) }
    const needsRole = role && !roles[userId]
    if (existing.includes(userId) && !needsRole) return
    if (needsRole) roles[userId] = role
    const next = existing.includes(userId) ? existing : [...existing, userId]
    const { error } = await supabase.from('proposals').update({ collaborator_ids: next, team_roles: roles }).eq('id', proposal.id)
    if (!error) setProposal(prev => prev ? { ...prev, collaborator_ids: next, team_roles: roles } : prev)
  }

  const saveJobName = async () => {
    const trimmed = jobNameDraft.trim()
    if (!trimmed || trimmed === job?.name) { setEditingJobName(false); return }
    await supabase.from('jobs').update({ name: trimmed }).eq('id', id)
    setJob(prev => ({ ...prev, name: trimmed }))
    setEditingJobName(false)
  }

  const saveJobNumber = async () => {
    const trimmed = jobNumberDraft.trim()
    if (trimmed === (job?.job_number || '')) { setEditingJobNumber(false); return }
    await supabase.from('jobs').update({ job_number: trimmed || null }).eq('id', id)
    setJob(prev => ({ ...prev, job_number: trimmed || null }))
    setEditingJobNumber(false)
  }

  const assignPM = async (userId) => {
    await supabase.from('jobs').update({ assigned_pm: userId || null }).eq('id', id)
    const pm = orgProfiles.find(p => p.id === userId) || null
    setJob(prev => ({ ...prev, assigned_pm: userId, profiles: pm }))
    if (userId) await addToProposalCollaborators(userId, 'Project Manager')
  }

  const assignTech = async (userId) => {
    await supabase.from('jobs').update({ tech_id: userId || null }).eq('id', id)
    setJob(prev => ({ ...prev, tech_id: userId }))
    if (userId) await addToProposalCollaborators(userId)
  }

  const toggleTech = async (userId) => {
    const current = job?.tech_ids || (job?.tech_id ? [job.tech_id] : [])
    const next = current.includes(userId)
      ? current.filter(id => id !== userId)
      : [...current, userId]
    const primaryTech = next[0] || null
    await supabase.from('jobs').update({ tech_ids: next, tech_id: primaryTech }).eq('id', id)
    setJob(prev => ({ ...prev, tech_ids: next, tech_id: primaryTech }))
    if (!current.includes(userId)) await addToProposalCollaborators(userId)
  }

  const toggleLineSelect = (lineId) => {
    setSelectedLines(prev => {
      const next = new Set(prev)
      next.has(lineId) ? next.delete(lineId) : next.add(lineId)
      return next
    })
  }

  const toggleSelectAll = () => {
    if (selectedLines.size === editLines.length) {
      setSelectedLines(new Set())
    } else {
      setSelectedLines(new Set(editLines.map(l => l.id)))
    }
  }

  const applyBulkEdit = () => {
    if (!bulkField || !bulkValue || selectedLines.size === 0) return
    setEditLines(prev => prev.map(l => {
      if (!selectedLines.has(l.id)) return l
      const updated = { ...l, [bulkField]: bulkValue }
      if (bulkField === 'vendor') {
        const vendor = vendors.find(v => v.vendor_name === bulkValue)
        if (vendor?.default_markup_percent) updated.markup_percent = vendor.default_markup_percent
      }
      if (bulkField === 'markup_percent' && l.your_cost_unit) {
        updated.customer_price_unit = (parseFloat(l.your_cost_unit) * (1 + parseFloat(bulkValue) / 100)).toFixed(2)
        updated.customer_price_total = (parseFloat(updated.customer_price_unit) * parseFloat(l.quantity || 0)).toFixed(2)
      }
      return updated
    }))
    setBulkField('')
    setBulkValue('')
    setSelectedLines(new Set())
  }

  const saveBOM = async () => {
    setSavingBOM(true)
    for (const line of editLines) {
      await supabase.from('bom_line_items').update({
        item_name: line.item_name, manufacturer: line.manufacturer || null,
        part_number_sku: line.part_number_sku || null, quantity: parseFloat(line.quantity) || 0,
        unit: line.unit, category: line.category, vendor: line.vendor,
        your_cost_unit: parseFloat(line.your_cost_unit) || null,
        markup_percent: parseFloat(line.markup_percent) || null,
        customer_price_unit: parseFloat(line.customer_price_unit) || null,
        customer_price_total: (parseFloat(line.customer_price_unit) || 0) * (parseFloat(line.quantity) || 0),
        pricing_status: line.your_cost_unit ? 'Confirmed' : 'Needs Pricing',
      }).eq('id', line.id)
    }
    setLineItems([...editLines])
    setEditingBOM(false)
    setSelectedLines(new Set())
    setSavingBOM(false)
  }

  const updateEditLine = (index, field, value) => {
    setEditLines(prev => {
      const updated = [...prev]
      updated[index] = { ...updated[index], [field]: value }
      if (field === 'your_cost_unit' || field === 'markup_percent') {
        const cost = parseFloat(updated[index].your_cost_unit) || 0
        const markup = parseFloat(updated[index].markup_percent) || 0
        updated[index].customer_price_unit = (cost * (1 + markup / 100)).toFixed(2)
        updated[index].customer_price_total = (parseFloat(updated[index].customer_price_unit) * (parseFloat(updated[index].quantity) || 0)).toFixed(2)
      }
      return updated
    })
  }

  const hexToRgb = (hex) => {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
    return result ? [parseInt(result[1], 16), parseInt(result[2], 16), parseInt(result[3], 16)] : [15, 28, 46]
  }

  const downloadInstallerPDF = async () => {
    const { data: profileData } = await supabase
      .from('profiles')
      .select('company_name, logo_url, primary_color')
      .eq('id', profile.id)
      .single()
    const { default: jsPDF } = await import('jspdf')
    const { default: autoTable } = await import('jspdf-autotable')
    const rgb = hexToRgb(profileData?.primary_color || '#0F1C2E')
    const doc = new jsPDF()
    const pw = doc.internal.pageSize.getWidth()

    // Header band
    doc.setFillColor(rgb[0], rgb[1], rgb[2])
    doc.rect(0, 0, pw, 38, 'F')

    if (profileData?.logo_url) {
      try {
        const img = new Image(); img.crossOrigin = 'anonymous'; img.src = profileData.logo_url
        await new Promise(r => { img.onload = r; img.onerror = r })
        if (img.naturalWidth > 0) {
          const cv = document.createElement('canvas')
          cv.width = img.naturalWidth; cv.height = img.naturalHeight
          cv.getContext('2d').drawImage(img, 0, 0)
          const ratio = Math.min(50 / img.naturalWidth, 22 / img.naturalHeight)
          doc.addImage(cv.toDataURL('image/jpeg', 0.9), 'JPEG', 14, 8, img.naturalWidth * ratio, img.naturalHeight * ratio)
        }
      } catch { /* fall through to text */ }
    }
    if (!profileData?.logo_url) {
      doc.setTextColor(255, 255, 255); doc.setFontSize(14); doc.setFont('helvetica', 'bold')
      doc.text(profileData?.company_name || '', 14, 22)
    }

    doc.setTextColor(255, 255, 255); doc.setFontSize(14); doc.setFont('helvetica', 'bold')
    doc.text('FIELD INSTALLER COPY', pw - 14, 20, { align: 'right' })
    doc.setFontSize(9); doc.setFont('helvetica', 'normal')
    doc.text(new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }), pw - 14, 28, { align: 'right' })

    let y = 50
    doc.setTextColor(20, 20, 20); doc.setFontSize(14); doc.setFont('helvetica', 'bold')
    doc.text(proposal?.proposal_name || job?.name || 'Installer Copy', 14, y); y += 10

    if (proposal?.scope_of_work) {
      doc.setFontSize(9); doc.setFont('helvetica', 'bold'); doc.setTextColor(100, 100, 100)
      doc.text('SCOPE OF WORK', 14, y); y += 5
      doc.setTextColor(40, 40, 40)
      const isHtml = /<[a-z][\s\S]*>/i.test(proposal.scope_of_work)
      const sowText = isHtml ? proposal.scope_of_work : proposal.scope_of_work.replace(/^\*\*Scope of Work\*\*\s*/i, '').replace(/\*\*(.*?)\*\*/g, '$1').trim()
      const ph = doc.internal.pageSize.getHeight()
      y = renderHtmlToPdf(doc, sowText, { x: 14, startY: y, maxWidth: pw - 28, fontSize: 9, lineH: 4.5, pageH: ph, font: 'helvetica' })
      y += 8
    }

    const tableItems = lineItems.map(i => [
      i.quantity || 1,
      i.item_name || '—',
      i.part_number || '—',
      i.manufacturer || '—',
      i.category || '—',
    ])

    if (tableItems.length > 0) {
      doc.setFontSize(9); doc.setFont('helvetica', 'bold'); doc.setTextColor(100, 100, 100)
      doc.text('MATERIALS', 14, y); y += 4
      autoTable(doc, {
        startY: y,
        head: [['Qty', 'Description', 'Part Number', 'Manufacturer', 'Category']],
        body: tableItems,
        styles: { fontSize: 8, cellPadding: 2.5 },
        headStyles: { fillColor: rgb, textColor: [255, 255, 255], fontStyle: 'bold' },
        columnStyles: { 0: { cellWidth: 12 }, 2: { cellWidth: 34 }, 3: { cellWidth: 34 } },
        margin: { left: 14, right: 14 },
      })
    }

    await savePdf(doc, `${proposal?.proposal_name || job?.name || 'Job'} - Installer Copy.pdf`)
  }

  const handleSignatureConfirm = async (dataUrl, signerName) => {
    setSavingSignature(true)
    const now = new Date().toISOString()
    await supabase.from('jobs').update({
      completion_signature_data: dataUrl,
      completion_signed_by:      signerName || null,
      completion_signed_at:      now,
    }).eq('id', job.id)
    setJob(prev => ({ ...prev, completion_signature_data: dataUrl, completion_signed_by: signerName || null, completion_signed_at: now }))
    setSavingSignature(false)
    setShowSignaturePad(false)
  }

  const generatePO = async () => {
    if (selectedForPO.size === 0) return
    setGeneratingPO(true)
    try {
      let finalPONumber = poNumber.trim()
      if (poAutoNumber || !finalPONumber) {
        const { data: rpcNum, error: rpcErr } = await supabase.rpc('get_next_po_number', { org_id_input: profile.org_id })
        if (rpcErr) throw new Error('PO number RPC: ' + rpcErr.message)
        finalPONumber = rpcNum || `PO-${Date.now()}`
      }
      const selectedItems = lineItems.filter(l => selectedForPO.has(l.id))
      const vendorNames = [...new Set(selectedItems.map(i => i.vendor).filter(Boolean))].join(', ')
      const poTotal = selectedItems.reduce((sum, i) => sum + ((i.your_cost_unit || 0) * (i.quantity || 0)), 0)
      const { data: profileData } = await supabase
        .from('profiles')
        .select('company_name, logo_url, primary_color, bill_to_address, bill_to_city, bill_to_state, bill_to_zip, ship_to_address, ship_to_city, ship_to_state, ship_to_zip')
        .eq('id', profile.id).single()
      const { default: jsPDF } = await import('jspdf')
      const { default: autoTable } = await import('jspdf-autotable')
      const primaryRgb = hexToRgb(profileData?.primary_color || '#0F1C2E')
      const doc = new jsPDF()
      const pageWidth = doc.internal.pageSize.getWidth()

      // Logo (left) — no colored background
      const maxLogoW = 60, maxLogoH = 30
      let logoBottom = 14
      if (profileData?.logo_url) {
        try {
          const img = new Image()
          img.crossOrigin = 'anonymous'
          img.src = profileData.logo_url
          await new Promise(resolve => { img.onload = resolve; img.onerror = resolve })
          if (img.naturalWidth > 0) {
            const canvas = document.createElement('canvas')
            canvas.width = img.naturalWidth; canvas.height = img.naturalHeight
            canvas.getContext('2d').drawImage(img, 0, 0)
            const dataUrl = canvas.toDataURL('image/png')
            const ratio = Math.min(maxLogoW / img.naturalWidth, maxLogoH / img.naturalHeight)
            const w = img.naturalWidth * ratio, h = img.naturalHeight * ratio
            doc.addImage(dataUrl, 'PNG', 14, 12, w, h)
            logoBottom = 12 + h
          } else { throw new Error('load failed') }
        } catch {
          doc.setTextColor(30, 30, 30); doc.setFontSize(16); doc.setFont('helvetica', 'bold')
          doc.text(profileData?.company_name || 'ForgePt.', 14, 24)
          logoBottom = 28
        }
      } else {
        doc.setTextColor(30, 30, 30); doc.setFontSize(16); doc.setFont('helvetica', 'bold')
        doc.text(profileData?.company_name || 'ForgePt.', 14, 24)
        logoBottom = 28
      }

      // PO title (right)
      doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
      doc.setFontSize(18); doc.setFont('helvetica', 'bold')
      doc.text('PURCHASE ORDER', pageWidth - 14, 22, { align: 'right' })
      doc.setFontSize(10); doc.setFont('helvetica', 'normal'); doc.setTextColor(80, 80, 80)
      doc.text(finalPONumber, pageWidth - 14, 30, { align: 'right' })

      // Thin accent rule below header
      const headerBottom = Math.max(logoBottom, 34) + 4
      doc.setDrawColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
      doc.setLineWidth(0.8)
      doc.line(14, headerBottom, pageWidth - 14, headerBottom)
      doc.setLineWidth(0.2)

      doc.setTextColor(60, 60, 60); doc.setFontSize(9); doc.setFont('helvetica', 'normal')
      doc.text(`Date: ${new Date().toLocaleDateString()}`, 14, headerBottom + 8)
      doc.text(`Project: ${job?.name || ''}`, 14, headerBottom + 15)

      const addrY = headerBottom + 25
      const billLines = [profileData?.company_name || '', profileData?.bill_to_address || '', [profileData?.bill_to_city, profileData?.bill_to_state, profileData?.bill_to_zip].filter(Boolean).join(', ')].filter(Boolean)
      const shipLines = [profileData?.company_name || '', profileData?.ship_to_address || '', [profileData?.ship_to_city, profileData?.ship_to_state, profileData?.ship_to_zip].filter(Boolean).join(', ')].filter(Boolean)
      const col2 = pageWidth / 2 - 10, col3 = pageWidth / 2 + 30
      doc.setFontSize(8); doc.setFont('helvetica', 'bold'); doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
      doc.text('VENDOR', 14, addrY); doc.text('BILL TO', col2, addrY); doc.text('SHIP TO', col3, addrY)
      doc.setFont('helvetica', 'normal'); doc.setTextColor(40, 40, 40); doc.setFontSize(9)
      doc.text(vendorNames || '—', 14, addrY + 6)
      billLines.forEach((line, i) => doc.text(line, col2, addrY + 6 + i * 6))
      shipLines.forEach((line, i) => doc.text(line, col3, addrY + 6 + i * 6))
      const tableStart = addrY + 6 + Math.max(billLines.length, shipLines.length) * 6 + 8
      doc.setDrawColor(220, 220, 220)
      doc.line(14, tableStart - 2, pageWidth - 14, tableStart - 2)
      autoTable(doc, {
        startY: tableStart,
        head: [['Item', 'Part #', 'Qty', 'Unit', 'Unit Cost', 'Total']],
        body: selectedItems.map(item => [item.item_name, item.part_number_sku || '—', item.quantity, item.unit || 'ea', `$${(item.your_cost_unit || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`, `$${((item.your_cost_unit || 0) * (item.quantity || 0)).toLocaleString('en-US', { minimumFractionDigits: 2 })}`]),
        foot: [['', '', '', '', 'Total', `$${poTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`]],
        headStyles: { fillColor: primaryRgb, textColor: [255, 255, 255] },
        footStyles: { fillColor: primaryRgb, textColor: [255, 255, 255], fontStyle: 'bold' },
        theme: pdfStriped ? 'striped' : 'plain',
        alternateRowStyles: pdfStriped ? { fillColor: [245, 245, 245] } : { fillColor: [255, 255, 255] },
        styles: { fontSize: 9 }, showFoot: 'lastPage'
      })
      const { error: poInsertError } = await supabase.from('purchase_orders').insert({
        po_number: finalPONumber, proposal_id: job?.proposal_id || null, job_id: id,
        org_id: profile.org_id, vendor_name: vendorNames || null, status: 'Sent', total_amount: poTotal
      })
      if (poInsertError) throw new Error(poInsertError.message)
      for (const item of selectedItems) {
        await supabase.from('bom_line_items').update({ po_number: finalPONumber, po_status: 'PO Sent' }).eq('id', item.id)
      }
      setLineItems(prev => prev.map(l => selectedForPO.has(l.id) ? { ...l, po_number: finalPONumber, po_status: 'PO Sent' } : l))
      setSelectedForPO(new Set())
      setShowPOModal(false)
      setPoSendMode('download')
      if (poSendMode === 'email' && poVendorEmail) {
        const pdfBase64 = doc.output('datauristring').split(',')[1]
        const { error: emailErr } = await supabase.functions.invoke('send-po', {
          body: {
            poNumber: finalPONumber,
            vendorEmail: poVendorEmail,
            vendorName: vendorNames,
            projectLabel: job?.name || '',
            companyName: profileData?.company_name || '',
            pdfBase64,
          }
        })
        if (emailErr) throw new Error('Email failed: ' + emailErr.message)
      } else {
        await savePdf(doc, `${finalPONumber}.pdf`)
      }
    } catch (err) { alert('Error generating PO: ' + err.message) }
    setGeneratingPO(false)
  }

  const exportCostReport = async () => {
    const { default: jsPDF } = await import('jspdf')
    const { default: autoTable } = await import('jspdf-autotable')
    const { data: profileData } = await supabase.from('profiles').select('company_name, logo_url, primary_color').eq('id', profile.id).single()
    const primaryRgb = hexToRgb(profileData?.primary_color || '#0F1C2E')
    const doc = new jsPDF()
    const pageWidth = doc.internal.pageSize.getWidth()

    const isCrLarge = (profile?.organizations?.pdf_header_style || 'compact') === 'large'
    const crHdrH = isCrLarge ? 60 : 38
    const crLogoMaxW = isCrLarge ? 80 : 50
    const crLogoMaxH = isCrLarge ? 44 : 26
    doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
    doc.rect(0, 0, pageWidth, crHdrH, 'F')
    if (profileData?.logo_url) {
      try {
        const img = new Image()
        img.crossOrigin = 'anonymous'
        img.src = profileData.logo_url
        await new Promise(resolve => { img.onload = resolve; img.onerror = resolve })
        if (img.naturalWidth > 0) {
          const canvas = document.createElement('canvas')
          canvas.width = img.naturalWidth; canvas.height = img.naturalHeight
          canvas.getContext('2d').drawImage(img, 0, 0)
          const dataUrl = canvas.toDataURL('image/jpeg', 0.9)
          const ratio = Math.min(crLogoMaxW / img.naturalWidth, crLogoMaxH / img.naturalHeight)
          doc.addImage(dataUrl, 'JPEG', 14, 8 + (crLogoMaxH - img.naturalHeight * ratio) / 2, img.naturalWidth * ratio, img.naturalHeight * ratio)
        } else { throw new Error() }
      } catch {
        doc.setTextColor(255, 255, 255); doc.setFontSize(18); doc.setFont('helvetica', 'bold')
        doc.text('Job Cost Report', 14, crHdrH / 2 - 3)
        doc.setFontSize(10); doc.setFont('helvetica', 'normal')
        doc.text(`Generated ${new Date().toLocaleDateString()}`, 14, crHdrH / 2 + 6)
      }
    } else {
      doc.setTextColor(255, 255, 255); doc.setFontSize(18); doc.setFont('helvetica', 'bold')
      doc.text('Job Cost Report', 14, crHdrH / 2 - 3)
      doc.setFontSize(10); doc.setFont('helvetica', 'normal')
      doc.text(`Generated ${new Date().toLocaleDateString()}`, 14, crHdrH / 2 + 6)
    }
    doc.setTextColor(255, 255, 255); doc.setFontSize(16); doc.setFont('helvetica', 'bold')
    doc.text('Job Cost Report', pageWidth - 14, crHdrH / 2 - 3, { align: 'right' })
    doc.setFontSize(9); doc.setFont('helvetica', 'normal')
    doc.text(`Generated ${new Date().toLocaleDateString()}`, pageWidth - 14, crHdrH / 2 + 6, { align: 'right' })

    doc.setTextColor(0, 0, 0); doc.setFontSize(10); doc.setFont('helvetica', 'normal')
    doc.text(`Job: ${job?.name || ''}`, 14, crHdrH + 10)
    if (job?.job_number) doc.text(`Job #: ${job.job_number}`, 14, crHdrH + 17)
    if (job?.clients?.company) doc.text(`Client: ${job.clients.company}`, 14, crHdrH + 24)
    if (proposal?.quote_number) doc.text(`Quote #: ${proposal.quote_number}`, pageWidth / 2, crHdrH + 10)
    if (job?.start_date) doc.text(`Start: ${new Date(job.start_date).toLocaleDateString()}`, pageWidth / 2, crHdrH + 17)

    const usedByItemId = {}
    techLogs.forEach(log => {
      if (!log.materials_used) return
      try {
        const parsed = JSON.parse(log.materials_used)
        if (Array.isArray(parsed)) parsed.forEach(m => {
          usedByItemId[m.id] = (usedByItemId[m.id] || 0) + (parseFloat(m.qty) || 0)
        })
      } catch {}
    })

    const quotedMaterials = lineItems.reduce((sum, i) => sum + (i.customer_price_total || 0), 0)
    const quotedLabor = (proposal?.labor_items || []).reduce((sum, l) => sum + (parseFloat(l.customer_price) || 0), 0)
    const costMaterials = lineItems.reduce((sum, i) => sum + ((i.your_cost_unit || 0) * (i.quantity || 0)), 0)
    const costLabor = (proposal?.labor_items || []).reduce((sum, l) => sum + ((parseFloat(l.your_cost) || 0) * (parseFloat(l.quantity) || 0)), 0)
    const approvedCOs = changeOrders.filter(c => c.status === 'Approved').reduce((sum, c) => sum + (c.amount || 0), 0)
    const costCOs = changeOrders.filter(c => c.status === 'Approved').reduce((sum, co) => {
      if (co.your_cost != null) return sum + parseFloat(co.your_cost)
      const matCost = (co.line_items || []).reduce((s, l) => s + ((parseFloat(l.your_cost_unit) || 0) * (parseFloat(l.quantity) || 0)), 0)
      const labCost = (co.labor_items || []).reduce((s, l) => s + ((parseFloat(l.your_cost) || 0) * (parseFloat(l.quantity) || 0)), 0)
      return sum + matCost + labCost
    }, 0)
    const freeformPOCost = freeformPOItems.reduce((sum, l) => sum + (l.total || 0), 0)
    const totalRevenue = quotedMaterials + quotedLabor + approvedCOs
    const totalCost = costMaterials + costLabor + costCOs + freeformPOCost
    const grossMargin = totalRevenue > 0 ? ((totalRevenue - totalCost) / totalRevenue * 100).toFixed(1) : '0.0'
    const hoursLogged = techLogs.reduce((sum, l) => sum + (l.hours_worked || 0), 0)
    const estimatedHours = (proposal?.labor_items || []).reduce((sum, l) => sum + (parseFloat(l.quantity) || 0), 0)

    let y = crHdrH + 32
    const boxW = (pageWidth - 28 - 9) / 4
    const summaryBoxes = [
      { label: 'Contract Value', value: `$${totalRevenue.toLocaleString('en-US', { minimumFractionDigits: 2 })}` },
      { label: 'Total Cost', value: `$${totalCost.toLocaleString('en-US', { minimumFractionDigits: 2 })}` },
      { label: 'Gross Margin', value: `${grossMargin}%` },
      { label: 'Hours Logged', value: `${hoursLogged.toFixed(1)} / ${estimatedHours > 0 ? estimatedHours.toFixed(1) : '—'} est` },
    ]
    summaryBoxes.forEach((box, i) => {
      const x = 14 + i * (boxW + 3)
      doc.setFillColor(15, 28, 46); doc.rect(x, y, boxW, 26, 'F')
      doc.setFontSize(7); doc.setFont('helvetica', 'normal'); doc.setTextColor(160, 175, 195)
      doc.text(box.label.toUpperCase(), x + 5, y + 8)
      doc.setFontSize(12); doc.setFont('helvetica', 'bold'); doc.setTextColor(255, 255, 255)
      doc.text(box.value, x + 5, y + 20)
    })
    y += 34

    const pdfRows = [
      ['Materials', `$${quotedMaterials.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, `$${costMaterials.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, `$${(quotedMaterials - costMaterials).toLocaleString('en-US', { minimumFractionDigits: 2 })}`, quotedMaterials > 0 ? `${((quotedMaterials - costMaterials) / quotedMaterials * 100).toFixed(1)}%` : '—'],
      ['Labor', `$${quotedLabor.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, `$${costLabor.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, `$${(quotedLabor - costLabor).toLocaleString('en-US', { minimumFractionDigits: 2 })}`, quotedLabor > 0 ? `${((quotedLabor - costLabor) / quotedLabor * 100).toFixed(1)}%` : '—'],
      ...(approvedCOs > 0 ? [['Change Orders (Approved)', `$${approvedCOs.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, `$${costCOs.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, `$${(approvedCOs - costCOs).toLocaleString('en-US', { minimumFractionDigits: 2 })}`, approvedCOs > 0 ? `${((approvedCOs - costCOs) / approvedCOs * 100).toFixed(1)}%` : '—']] : []),
      ...(freeformPOCost > 0 ? [['Freeform POs (Job-linked)', '—', `$${freeformPOCost.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, '—', '—']] : []),
      ['TOTAL', `$${totalRevenue.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, `$${totalCost.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, `$${(totalRevenue - totalCost).toLocaleString('en-US', { minimumFractionDigits: 2 })}`, `${grossMargin}%`],
    ]
    autoTable(doc, {
      startY: y, head: [['Category', 'Revenue (Customer)', 'Your Cost', 'Margin $', 'Margin %']],
      body: pdfRows, headStyles: { fillColor: primaryRgb, textColor: [255, 255, 255] },
      bodyStyles: { fontSize: 9 }, styles: { fontSize: 9 }
    })
    y = doc.lastAutoTable.finalY + 10

    if (lineItems.length > 0) {
      const sectionMap = Object.fromEntries((proposalSections || []).map(s => [s.id, s]))
      const locationMap = Object.fromEntries((proposalLocations || []).map(l => [l.id, l]))
      const getSectionLabel = (item) => {
        const sec = sectionMap[item.section_id]
        if (!sec) return '—'
        const loc = sec.proposal_location_id ? locationMap[sec.proposal_location_id] : null
        return loc ? `${loc.name} › ${sec.name}` : sec.name
      }
      doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]); doc.rect(14, y, 2, 10, 'F')
      doc.setFontSize(10); doc.setFont('helvetica', 'bold'); doc.setTextColor(20, 20, 30)
      doc.text('Materials — Line Item Detail', 20, y + 7); y += 14
      autoTable(doc, {
        startY: y, head: [['Item', 'Section', 'Vendor', 'Planned Qty', 'Used Qty', 'Remaining', 'Unit Cost', 'Cust. Price', 'Margin %']],
        body: lineItems.map(item => {
          const used = usedByItemId[item.id] || 0; const planned = parseFloat(item.quantity) || 0
          const remaining = planned - used; const cost = (item.your_cost_unit || 0) * planned; const revenue = item.customer_price_total || 0
          const marginPct = revenue > 0 ? `${((revenue - cost) / revenue * 100).toFixed(1)}%` : '—'
          return [item.item_name, getSectionLabel(item), item.vendor || '—', `${planned} ${item.unit || ''}`, used > 0 ? `${used} ${item.unit || ''}` : '—', used > 0 ? (remaining < 0 ? `${Math.abs(remaining).toFixed(1)} over` : `${remaining.toFixed(1)} left`) : '—', `$${(item.your_cost_unit || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`, `$${(item.customer_price_unit || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`, marginPct]
        }),
        headStyles: { fillColor: primaryRgb, textColor: [255, 255, 255] }, theme: pdfStriped ? 'striped' : 'plain', alternateRowStyles: pdfStriped ? { fillColor: [245, 245, 245] } : { fillColor: [255, 255, 255] }, styles: { fontSize: 7.5 }
      })
      y = doc.lastAutoTable.finalY + 10
    }

    const allLaborForPDF = [
      ...(proposal?.labor_items || []),
      ...(proposalSections || []).flatMap(s => (s.labor_items || []).map(l => ({ ...l, _sectionName: s.name }))),
    ]
    if (allLaborForPDF.length > 0) {
      doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]); doc.rect(14, y, 2, 10, 'F')
      doc.setFontSize(10); doc.setFont('helvetica', 'bold'); doc.setTextColor(20, 20, 30)
      doc.text('Labor — Line Item Detail', 20, y + 7); y += 14
      autoTable(doc, {
        startY: y, head: [['Role', 'Section', 'Planned Hrs', 'Total Your Cost', 'Total Cust. Price', 'Margin %']],
        body: allLaborForPDF.map(l => { const qty = parseFloat(l.quantity) || 0; const totalCost = (parseFloat(l.your_cost) || 0) * qty; const totalRev = (parseFloat(l.customer_price) || 0) * qty; return [l.role || '—', l._sectionName || '—', `${qty} ${l.unit || 'hr'}`, `$${totalCost.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, `$${totalRev.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, totalRev > 0 ? `${((totalRev - totalCost) / totalRev * 100).toFixed(1)}%` : '—'] }),
        headStyles: { fillColor: primaryRgb, textColor: [255, 255, 255] }, theme: pdfStriped ? 'striped' : 'plain', alternateRowStyles: pdfStriped ? { fillColor: [245, 245, 245] } : { fillColor: [255, 255, 255] }, styles: { fontSize: 8 }
      })
      y = doc.lastAutoTable.finalY + 10
    }

    if (freeformPOItems.length > 0) {
      doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]); doc.rect(14, y, 2, 10, 'F')
      doc.setFontSize(10); doc.setFont('helvetica', 'bold'); doc.setTextColor(20, 20, 30)
      doc.text('Freeform PO Line Items', 20, y + 7); y += 14
      autoTable(doc, {
        startY: y, head: [['PO #', 'Vendor', 'Item', 'Qty', 'Unit Cost', 'Total']],
        body: freeformPOItems.map(l => [l.purchase_orders?.po_number || '—', l.purchase_orders?.vendor_name || '—', l.item_name, `${l.quantity} ${l.unit || ''}`, `$${(l.unit_cost || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`, `$${(l.total || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`]),
        headStyles: { fillColor: primaryRgb, textColor: [255, 255, 255] }, theme: pdfStriped ? 'striped' : 'plain', alternateRowStyles: pdfStriped ? { fillColor: [245, 245, 245] } : { fillColor: [255, 255, 255] }, styles: { fontSize: 8 }
      })
      y = doc.lastAutoTable.finalY + 10
    }

    if (changeOrders.length > 0) {
      doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]); doc.rect(14, y, 2, 10, 'F')
      doc.setFontSize(10); doc.setFont('helvetica', 'bold'); doc.setTextColor(20, 20, 30)
      doc.text('Change Orders', 20, y + 7); y += 14
      autoTable(doc, {
        startY: y, head: [['Name', 'Status', 'Amount', 'Your Cost']],
        body: changeOrders.map(co => {
          const coCost = co.your_cost != null
            ? parseFloat(co.your_cost)
            : (co.line_items || []).reduce((s, l) => s + ((parseFloat(l.your_cost_unit) || 0) * (parseFloat(l.quantity) || 0)), 0) + (co.labor_items || []).reduce((s, l) => s + ((parseFloat(l.your_cost) || 0) * (parseFloat(l.quantity) || 0)), 0)
          const hasCost = co.your_cost != null || (co.line_items || []).length > 0 || (co.labor_items || []).length > 0
          return [co.name, co.status, `$${(co.amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`, hasCost ? `$${coCost.toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—']
        }),
        headStyles: { fillColor: primaryRgb, textColor: [255, 255, 255] }, theme: pdfStriped ? 'striped' : 'plain', alternateRowStyles: pdfStriped ? { fillColor: [245, 245, 245] } : { fillColor: [255, 255, 255] }, styles: { fontSize: 8 }
      })
      y = doc.lastAutoTable.finalY + 10
    }

    const pageHeight = doc.internal.pageSize.getHeight()
    doc.setFontSize(8); doc.setTextColor(150, 150, 150); doc.setFont('helvetica', 'normal')
    doc.text(`${profileData?.company_name || 'ForgePt.'} · Confidential`, pageWidth / 2, pageHeight - 10, { align: 'center' })
    await savePdf(doc, `Cost-Report-${job?.job_number || job?.name || 'job'}.pdf`)
  }

  const defaultTaxRate = parseFloat(profile?.organizations?.default_tax_rate) || 0
  const emptyCoForm = { name: '', description: '', line_items: [], labor_items: [], tax_percent: defaultTaxRate }

  const openEditCO = (co) => {
    setEditingCOId(co.id)
    setCoForm({
      name: co.name || '',
      description: co.description || '',
      line_items: co.line_items || [],
      labor_items: co.labor_items || [],
      tax_percent: co.tax_percent ?? defaultTaxRate,
      your_cost: co.your_cost ?? '',
    })
    setShowCOModal(true)
  }

  const closeCOModal = () => {
    setShowCOModal(false)
    setEditingCOId(null)
    setCoForm(emptyCoForm)
  }

  const saveChangeOrder = async () => {
    if (!coForm.name.trim()) return
    setSavingCO(true)
    const matTotal = (coForm.line_items || []).reduce((sum, l) => sum + ((parseFloat(l.customer_price_unit) || 0) * (parseFloat(l.quantity) || 0)), 0)
    const labTotal = (coForm.labor_items || []).reduce((sum, l) => sum + (parseFloat(l.customer_price) || 0), 0)
    const subtotal = matTotal + labTotal
    const taxPct = parseFloat(coForm.tax_percent) || 0
    const taxAmt = subtotal * taxPct / 100
    const total = subtotal + taxAmt
    const patch = {
      name: coForm.name, description: coForm.description || null,
      amount: total, tax_percent: taxPct,
      line_items: coForm.line_items?.length > 0 ? coForm.line_items : null,
      labor_items: coForm.labor_items?.length > 0 ? coForm.labor_items : null,
      your_cost: coForm.your_cost !== '' && coForm.your_cost != null ? parseFloat(coForm.your_cost) : null,
    }
    if (editingCOId) {
      const { data } = await supabase.from('change_orders').update(patch).eq('id', editingCOId).select().single()
      if (data) setChangeOrders(prev => prev.map(c => c.id === editingCOId ? data : c))
    } else {
      const { data } = await supabase.from('change_orders').insert({
        job_id: id, org_id: profile?.org_id, proposal_id: job?.proposal_id || null,
        ...patch, status: 'Pending'
      }).select().single()
      if (data) setChangeOrders(prev => [data, ...prev])
    }
    closeCOModal()
    setSavingCO(false)
  }

  const addManualLaborEntry = async (entry) => {
    const { profile_id: entryProfileId, ...rest } = entry
    const { data } = await supabase.from('tech_daily_logs').insert({
      job_id: id,
      org_id: profile?.org_id,
      profile_id: entryProfileId || profile?.id,
      ...rest,
    }).select('*, profiles(full_name, labor_role)').single()
    if (data) setTechLogs(prev => [data, ...prev])
  }

  const updateCOStatus = async (coId, status) => {
    await supabase.from('change_orders').update({ status }).eq('id', coId)
    setChangeOrders(prev => prev.map(c => c.id === coId ? { ...c, status } : c))
  }

  const generateCOPdf = async (co, coNumber) => {
    const { default: jsPDF } = await import('jspdf')
    const { default: autoTable } = await import('jspdf-autotable')
    const { data: profileData } = await supabase.from('profiles').select('company_name, logo_url, primary_color, phone, bill_to_address, bill_to_city, bill_to_state, bill_to_zip').eq('id', profile.id).single()
    const primaryRgb = hexToRgb(profileData?.primary_color || '#C8622A')
    const doc = new jsPDF()
    const pageWidth = doc.internal.pageSize.getWidth()
    const coLabel = `CO-${String(coNumber).padStart(3, '0')}`
    const isCoLarge = (profile?.organizations?.pdf_header_style || 'compact') === 'large'
    const coHdrH = isCoLarge ? 60 : 40
    const coLogoMaxW = isCoLarge ? 80 : 50
    const coLogoMaxH = isCoLarge ? 44 : 26

    // Header bar
    doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
    doc.rect(0, 0, pageWidth, coHdrH, 'F')

    if (profileData?.logo_url) {
      try {
        const img = new Image()
        img.crossOrigin = 'anonymous'
        img.src = profileData.logo_url
        await new Promise(resolve => { img.onload = resolve; img.onerror = resolve })
        if (img.naturalWidth > 0) {
          const canvas = document.createElement('canvas')
          canvas.width = img.naturalWidth; canvas.height = img.naturalHeight
          canvas.getContext('2d').drawImage(img, 0, 0)
          const dataUrl = canvas.toDataURL('image/jpeg', 0.9)
          const ratio = Math.min(coLogoMaxW / img.naturalWidth, coLogoMaxH / img.naturalHeight)
          doc.addImage(dataUrl, 'JPEG', 14, 8 + (coLogoMaxH - img.naturalHeight * ratio) / 2, img.naturalWidth * ratio, img.naturalHeight * ratio)
        } else { throw new Error() }
      } catch {
        doc.setTextColor(255, 255, 255); doc.setFontSize(14); doc.setFont('helvetica', 'bold')
        doc.text(profileData?.company_name || '', 14, coHdrH / 2 + 3)
      }
    } else {
      doc.setTextColor(255, 255, 255); doc.setFontSize(14); doc.setFont('helvetica', 'bold')
      doc.text(profileData?.company_name || '', 14, coHdrH / 2 + 3)
    }

    doc.setTextColor(255, 255, 255)
    doc.setFontSize(18); doc.setFont('helvetica', 'bold')
    doc.text('CHANGE ORDER', pageWidth - 14, coHdrH / 2 - 4, { align: 'right' })
    doc.setFontSize(11); doc.setFont('helvetica', 'normal')
    doc.text(`${coLabel} · ${new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`, pageWidth - 14, coHdrH / 2 + 6, { align: 'right' })

    // Job + client info
    doc.setTextColor(0, 0, 0); doc.setFontSize(10); doc.setFont('helvetica', 'normal')
    let y = coHdrH + 12
    if (job?.name) { doc.setFont('helvetica', 'bold'); doc.text('Job:', 14, y); doc.setFont('helvetica', 'normal'); doc.text(job.name, 40, y); y += 7 }
    if (job?.job_number) { doc.setFont('helvetica', 'bold'); doc.text('Job #:', 14, y); doc.setFont('helvetica', 'normal'); doc.text(job.job_number, 40, y); y += 7 }
    if (job?.clients?.company) { doc.setFont('helvetica', 'bold'); doc.text('Client:', 14, y); doc.setFont('helvetica', 'normal'); doc.text(job.clients.company, 40, y); y += 7 }
    if (proposal?.quote_number) { doc.setFont('helvetica', 'bold'); doc.text('Quote #:', 14, y); doc.setFont('helvetica', 'normal'); doc.text(String(proposal.quote_number), 40, y); y += 7 }

    // Status badge (right column)
    doc.setFillColor(co.status === 'Approved' ? 34 : co.status === 'Rejected' ? 220 : 234, co.status === 'Approved' ? 197 : co.status === 'Rejected' ? 38 : 179, co.status === 'Approved' ? 94 : co.status === 'Rejected' ? 38 : 8)
    doc.roundedRect(pageWidth - 50, coHdrH + 7, 36, 10, 2, 2, 'F')
    doc.setTextColor(255, 255, 255); doc.setFontSize(9); doc.setFont('helvetica', 'bold')
    doc.text(co.status.toUpperCase(), pageWidth - 32, coHdrH + 13.5, { align: 'center' })

    // Change order name
    y += 4
    doc.setTextColor(0, 0, 0); doc.setFontSize(13); doc.setFont('helvetica', 'bold')
    doc.text(co.name, 14, y); y += 10

    // Description of Work
    if (co.description) {
      doc.setFillColor(245, 245, 245)
      const descLines = doc.splitTextToSize(co.description, pageWidth - 28)
      const descHeight = descLines.length * 6 + 12
      doc.roundedRect(14, y - 4, pageWidth - 28, descHeight, 2, 2, 'F')
      doc.setFontSize(8); doc.setFont('helvetica', 'bold'); doc.setTextColor(120, 120, 120)
      doc.text('DESCRIPTION OF WORK', 20, y + 2)
      doc.setFontSize(10); doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 30, 30)
      doc.text(descLines, 20, y + 9)
      y += descHeight + 6
    }

    // Materials table
    const matItems = co.line_items || []
    if (matItems.length > 0) {
      doc.setFontSize(10); doc.setFont('helvetica', 'bold'); doc.setTextColor(0,0,0)
      doc.text('Materials', 14, y + 6)
      autoTable(doc, {
        startY: y + 9,
        head: [['Description', 'Qty', 'Unit', 'Unit Price', 'Total']],
        body: matItems.map(l => [
          l.item_name || '',
          l.quantity,
          l.unit,
          `$${fmt(parseFloat(l.customer_price_unit) || 0)}`,
          `$${fmt((parseFloat(l.customer_price_unit)||0)*(parseFloat(l.quantity)||0))}`,
        ]),
        headStyles: { fillColor: primaryRgb, textColor: [255,255,255], fontSize: 9 },
        bodyStyles: { fontSize: 9 },
        columnStyles: { 4: { halign: 'right' }, 3: { halign: 'right' }, 1: { halign: 'center' } },
        margin: { left: 14, right: 14 },
      })
      y = doc.lastAutoTable.finalY + 6
    }

    // Labor table
    const labItems = co.labor_items || []
    if (labItems.length > 0) {
      doc.setFontSize(10); doc.setFont('helvetica', 'bold'); doc.setTextColor(0,0,0)
      doc.text('Labor', 14, y + 6)
      autoTable(doc, {
        startY: y + 9,
        head: [['Role', 'Qty', 'Unit', 'Total']],
        body: labItems.map(l => [l.role || '', l.quantity, l.unit, `$${fmt(parseFloat(l.customer_price)||0)}`]),
        headStyles: { fillColor: primaryRgb, textColor: [255,255,255], fontSize: 9 },
        bodyStyles: { fontSize: 9 },
        columnStyles: { 3: { halign: 'right' } },
        margin: { left: 14, right: 14 },
      })
      y = doc.lastAutoTable.finalY + 6
    }

    // Totals breakdown
    const matTotal = matItems.reduce((s,l) => s+(parseFloat(l.customer_price_unit)||0)*(parseFloat(l.quantity)||0), 0)
    const labTotal = labItems.reduce((s,l) => s+(parseFloat(l.customer_price)||0), 0)
    const subtotal = matTotal + labTotal
    const taxPct = parseFloat(co.tax_percent) || 0
    const taxAmt = subtotal * taxPct / 100
    const grandTotal = subtotal + taxAmt

    const totalsX = pageWidth - 80
    const labelX = pageWidth - 42
    const valueX = pageWidth - 14

    doc.setFontSize(9); doc.setFont('helvetica', 'normal'); doc.setTextColor(100,100,100)

    if (matItems.length > 0 && labItems.length > 0) {
      doc.text('Materials:', labelX, y, { align: 'right' }); doc.text(`$${fmt(matTotal)}`, valueX, y, { align: 'right' }); y += 6
      doc.text('Labor:', labelX, y, { align: 'right' }); doc.text(`$${fmt(labTotal)}`, valueX, y, { align: 'right' }); y += 6
    }
    doc.setFont('helvetica', 'bold'); doc.setTextColor(0,0,0)
    doc.text('Subtotal:', labelX, y, { align: 'right' }); doc.text(`$${fmt(subtotal)}`, valueX, y, { align: 'right' }); y += 6

    if (taxPct > 0) {
      doc.setFont('helvetica', 'normal'); doc.setTextColor(100,100,100)
      doc.text(`Tax (${taxPct}%):`, labelX, y, { align: 'right' }); doc.text(`$${fmt(taxAmt)}`, valueX, y, { align: 'right' }); y += 8
    } else { y += 2 }

    // Grand total box
    doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
    doc.roundedRect(totalsX, y, 66, 14, 2, 2, 'F')
    doc.setTextColor(255,255,255); doc.setFontSize(10); doc.setFont('helvetica', 'bold')
    doc.text('CHANGE ORDER TOTAL', pageWidth - 47, y + 6, { align: 'center' })
    doc.setFontSize(13)
    doc.text(`$${fmt(grandTotal)}`, pageWidth - 47, y + 12.5, { align: 'center' })
    y += 22

    // Signature block
    y += 8
    doc.setDrawColor(180,180,180)
    doc.line(14, y, 100, y)
    doc.line(pageWidth - 80, y, pageWidth - 14, y)
    doc.setTextColor(120,120,120); doc.setFontSize(8); doc.setFont('helvetica', 'normal')
    doc.text('Authorized Signature', 14, y + 5)
    doc.text('Date', pageWidth - 14, y + 5, { align: 'right' })
    y += 14
    doc.line(14, y, 100, y)
    doc.setTextColor(120,120,120)
    doc.text('Printed Name & Title', 14, y + 5)

    await savePdf(doc, `${coLabel}-${(co.name || 'change-order').replace(/[^a-z0-9]/gi, '-')}.pdf`)
  }

  const saveSchedule = async () => {
    if (!schedTechId || !schedDate) return
    setSavingSchedule(true)
    await supabase.from('job_tech_schedules').insert({
      job_id: id,
      tech_id: schedTechId,
      org_id: profile?.org_id,
      date: schedDate,
      hours_allocated: parseFloat(schedHours) || 4,
    })
    // Refresh schedules
    const { data: schedData } = await supabase
      .from('job_tech_schedules')
      .select('*, profiles(full_name)')
      .eq('job_id', id)
      .gte('date', new Date().toISOString().split('T')[0])
      .order('date', { ascending: true })
    setJobSchedules(schedData || [])
    // Push to calendar (fire and forget — don't block UI)
    const newRow = schedData?.find(s => s.tech_id === schedTechId && s.date === schedDate)
    if (newRow) pushJobScheduleToCalendar(newRow)
    setSchedTechId('')
    setSchedDate('')
    setSchedHours('4')
    setShowScheduleModal(false)
    setSavingSchedule(false)
  }

  const deleteCalendarEvent = async (techId, googleEventId, microsoftEventId) => {
    if (!techId || (!googleEventId && !microsoftEventId)) return
    try {
      const { data: { session } } = await supabase.auth.getSession()
      await fetch('https://qxypaepvmtmkhbssedki.supabase.co/functions/v1/delete-calendar-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session?.access_token}` },
        body: JSON.stringify({ tech_id: techId, google_event_id: googleEventId || null, microsoft_event_id: microsoftEventId || null }),
      })
    } catch (e) { console.error('Calendar delete error:', e) }
  }

  const removeSchedule = async (scheduleId) => {
    const schedule = jobSchedules.find(s => s.id === scheduleId)
    if (schedule?.google_event_id || schedule?.microsoft_event_id) {
      deleteCalendarEvent(schedule.tech_id, schedule.google_event_id, schedule.microsoft_event_id)
    }
    await supabase.from('job_tech_schedules').delete().eq('id', scheduleId)
    setJobSchedules(prev => prev.filter(s => s.id !== scheduleId))
  }

  const pushJobScheduleToCalendar = async (scheduleRow) => {
    if (!scheduleRow?.id || !scheduleRow?.tech_id) return
    try {
      const { data: { session } } = await supabase.auth.getSession()
      await fetch('https://qxypaepvmtmkhbssedki.supabase.co/functions/v1/push-calendar-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session?.access_token}` },
        body: JSON.stringify({
          tech_id: scheduleRow.tech_id,
          title: `🔨 ${job?.name || 'Job'}`,
          description: `Job scheduled via ForgePt.\n${job?.clients?.company ? `Client: ${job.clients.company}` : ''}\nHours: ${scheduleRow.hours_allocated}`,
          date: scheduleRow.date,
          start_time: null,
          duration_hours: scheduleRow.hours_allocated,
          record_type: 'job_schedule',
          record_id: scheduleRow.id,
          existing_google_event_id: scheduleRow.google_event_id || null,
          existing_microsoft_event_id: scheduleRow.microsoft_event_id || null,
          timezone: orgTimezone,
        }),
      })
    } catch (e) { console.error('Calendar push error:', e) }
  }

  const sendNotification = async () => {
    if (!job?.clients?.email || !notifyMessage) return
    setSendingNotify(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      await fetch('https://qxypaepvmtmkhbssedki.supabase.co/functions/v1/send-followup-emails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session?.access_token}` },
        body: JSON.stringify({
          type: 'ai_email', toEmail: job.clients.email, toName: job.clients.client_name || job.clients.company,
          fromName: profile?.full_name || '', fromEmail: profile?.email || '',
          subject: `Update on your job: ${job.name}`, body: notifyMessage,
          clientId: job.client_id, orgId: job.org_id, sentBy: profile?.id
        })
      })
      await supabase.from('activities').insert({
        proposal_id: job.proposal_id, org_id: job.org_id, user_id: profile?.id,
        type: 'email', source: 'system', title: `Customer notified about job update`
      })
    } catch (e) { console.error(e) }
    setShowNotifyModal(false)
    setSendingNotify(false)
  }

  const uploadJobPhoto = async (e) => {
    const file = e.target.files[0]
    if (!file) return
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp']
    if (!allowedTypes.includes(file.type)) {
      alert('Please upload a JPEG, PNG, or WEBP image.')
      return
    }
    setUploadingPhoto(true)
    try {
      const fileExt = file.name.split('.').pop()
      const storagePath = `${profile?.org_id}/${id}/${Date.now()}.${fileExt}`
      const { uploadToR2, BUCKETS } = await import('../r2')
      await uploadToR2(storagePath, file, file.type, BUCKETS.PHOTOS)
      await supabase.from('job_photos').insert({
        job_id: id,
        org_id: profile?.org_id,
        uploaded_by: profile?.id,
        storage_path: storagePath,
        url: storagePath, // store path not URL
        category: photoCategory,
        caption: ''
      })
      await fetchAll()
    } catch (err) { alert('Error uploading photo: ' + err.message) }
    setUploadingPhoto(false)
  }

  const deleteJobPhoto = async (photoId, storagePath) => {
    if (!window.confirm('Delete this photo?')) return
    // R2 cleanup handled via maintenance — just delete DB record
    await supabase.from('job_photos').delete().eq('id', photoId)
    setPhotos(prev => prev.filter(p => p.id !== photoId))
  }

  const updateJobPhotoCaption = async (photoId, caption) => {
    await supabase.from('job_photos').update({ caption }).eq('id', photoId)
    setPhotos(prev => prev.map(p => p.id === photoId ? { ...p, caption } : p))
  }

  const downloadAllPhotos = async () => {
    if (photos.length === 0) return
    const JSZip = (await import('jszip')).default
    const zip = new JSZip()
    const folder = zip.folder(`${job?.name || 'Job'}-Photos`)

    for (const photo of photos) {
      try {
        const response = await fetch(photo.url)
        const blob = await response.blob()
        const ext = photo.storage_path.split('.').pop() || 'jpg'
        const fileName = `${photo.category}-${photo.caption || photo.id}.${ext}`
          .replace(/[^a-z0-9.\-_]/gi, '_')
        folder.file(fileName, blob)
      } catch (e) { console.error('Photo download error:', e) }
    }

    const content = await zip.generateAsync({ type: 'blob' })
    await nativeDownload(`${job?.name || 'Job'}-Photos.zip`, content, 'application/zip')
  }

  const generateFinalJobPacket = async () => {
    try {
    const { default: jsPDF } = await import('jspdf')
    const { default: autoTable } = await import('jspdf-autotable')
    const doc = new jsPDF()
    const pageWidth = doc.internal.pageSize.getWidth()
    const primaryRgb = hexToRgb(profile?.primary_color || '#0F1C2E')
    const isLargeHdr = (profile?.organizations?.pdf_header_style || 'compact') === 'large'
    const hdrH = isLargeHdr ? 60 : 40
    const hdrLogoMaxW = isLargeHdr ? 80 : 50
    const hdrLogoMaxH = isLargeHdr ? 44 : 26

    // Header
    doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
    doc.rect(0, 0, pageWidth, hdrH, 'F')

    if (profile?.logo_url) {
      try {
        const img = new Image()
        img.crossOrigin = 'anonymous'
        img.src = profile.logo_url
        await new Promise(resolve => { img.onload = resolve; img.onerror = resolve })
        if (img.naturalWidth > 0) {
          const canvas = document.createElement('canvas')
          canvas.width = img.naturalWidth; canvas.height = img.naturalHeight
          canvas.getContext('2d').drawImage(img, 0, 0)
          const dataUrl = canvas.toDataURL('image/jpeg', 0.9)
          const ratio = Math.min(hdrLogoMaxW / img.naturalWidth, hdrLogoMaxH / img.naturalHeight)
          doc.addImage(dataUrl, 'JPEG', 14, 8 + (hdrLogoMaxH - img.naturalHeight * ratio) / 2, img.naturalWidth * ratio, img.naturalHeight * ratio)
        } else { throw new Error('load failed') }
      } catch {
        doc.setTextColor(255, 255, 255); doc.setFontSize(20); doc.setFont('helvetica', 'bold')
        doc.text(profile?.company_name || 'ForgePt.', 14, hdrH / 2 + 3)
      }
    } else {
      doc.setTextColor(255, 255, 255); doc.setFontSize(20); doc.setFont('helvetica', 'bold')
      doc.text(profile?.company_name || 'ForgePt.', 14, hdrH / 2 + 3)
    }

    doc.setTextColor(255, 255, 255); doc.setFontSize(14); doc.setFont('helvetica', 'bold')
    doc.text('Job Completion Packet', pageWidth - 14, hdrH / 2 - 4, { align: 'right' })
    doc.setFontSize(9); doc.setFont('helvetica', 'normal')
    doc.text(new Date().toLocaleDateString(), pageWidth - 14, hdrH / 2 + 6, { align: 'right' })

    // Job details
    let y = hdrH + 12
    doc.setTextColor(0, 0, 0)
    doc.setFontSize(16)
    doc.setFont('helvetica', 'bold')
    doc.text(job?.name || '', 14, y)
    y += 8
    doc.setFontSize(10)
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(100, 100, 100)
    if (job?.clients?.company) { doc.text(`Client: ${job.clients.company}`, 14, y); y += 6 }
    if (job?.job_number) { doc.text(`Job #: ${job.job_number}`, 14, y); y += 6 }
    if (proposal?.quote_number) { doc.text(`Quote #: ${proposal.quote_number}`, 14, y); y += 6 }
    if (job?.start_date) { doc.text(`Start Date: ${new Date(job.start_date).toLocaleDateString()}`, 14, y); y += 6 }
    if (job?.end_date) { doc.text(`Completion Date: ${new Date(job.end_date).toLocaleDateString()}`, 14, y); y += 6 }
    y += 4

    // Divider
    doc.setDrawColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
    doc.line(14, y, pageWidth - 14, y)
    y += 8

    // Scope of Work
    if (proposal?.scope_of_work) {
      doc.setFontSize(12)
      doc.setFont('helvetica', 'bold')
      doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
      doc.text('Scope of Work', 14, y)
      y += 6
      doc.setFontSize(9)
      doc.setFont('helvetica', 'normal')
      doc.setTextColor(60, 60, 60)
      const sowLines = doc.splitTextToSize(proposal.scope_of_work, pageWidth - 28)
      const pageHeight = doc.internal.pageSize.getHeight()
      for (const line of sowLines) {
        if (y > pageHeight - 20) { doc.addPage(); y = 20 }
        doc.text(line, 14, y)
        y += 5
      }
      y += 6
    }

    // Approved Change Orders
    const approvedCOs = changeOrders.filter(c => c.status === 'Approved')
    if (approvedCOs.length > 0) {
      if (y > doc.internal.pageSize.getHeight() - 40) { doc.addPage(); y = 20 }
      doc.setDrawColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
      doc.line(14, y, pageWidth - 14, y)
      y += 8
      doc.setFontSize(12)
      doc.setFont('helvetica', 'bold')
      doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
      doc.text('Approved Change Orders', 14, y)
      y += 6
      for (const co of approvedCOs) {
        if (y > doc.internal.pageSize.getHeight() - 20) { doc.addPage(); y = 20 }
        doc.setFontSize(9)
        doc.setFont('helvetica', 'bold')
        doc.setTextColor(40, 40, 40)
        doc.text(`• ${co.name}`, 14, y)
        y += 5
        if (co.description) {
          doc.setFont('helvetica', 'normal')
          doc.setTextColor(100, 100, 100)
          const coLines = doc.splitTextToSize(co.description, pageWidth - 32)
          for (const line of coLines) {
            if (y > doc.internal.pageSize.getHeight() - 20) { doc.addPage(); y = 20 }
            doc.text(line, 20, y)
            y += 5
          }
        }
        y += 2
      }
      y += 4
    }

    // Completion Statement
    if (y > doc.internal.pageSize.getHeight() - 40) { doc.addPage(); y = 20 }
    doc.setDrawColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
    doc.line(14, y, pageWidth - 14, y)
    y += 8
    doc.setFontSize(12)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
    doc.text('Completion Statement', 14, y)
    y += 6
    doc.setFontSize(9)
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(60, 60, 60)
    const statement = `All work has been completed per the agreed scope of work for ${job?.clients?.company || 'the client'}. ${profile?.company_name || 'The contractor'} has performed all installation, testing, and commissioning as outlined in the original proposal${approvedCOs.length > 0 ? ' and approved change orders' : ''}.`
    const stLines = doc.splitTextToSize(statement, pageWidth - 28)
    for (const line of stLines) {
      if (y > doc.internal.pageSize.getHeight() - 20) { doc.addPage(); y = 20 }
      doc.text(line, 14, y)
      y += 5
    }
    y += 10

    // Signature block
    if (y > doc.internal.pageSize.getHeight() - 60) { doc.addPage(); y = 20 }
    if (job.completion_signature_data) {
      doc.addImage(job.completion_signature_data, 'PNG', 14, y, 90, 28)
      y += 30
    }
    doc.setDrawColor(180, 180, 180)
    doc.line(14, y, 110, y)
    doc.line(120, y, pageWidth - 14, y)
    y += 5
    doc.setFontSize(8)
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(100, 100, 100)
    if (job.completion_signature_data) {
      doc.text(job.completion_signed_by || 'Customer Signature', 14, y)
      doc.text(job.completion_signed_at ? new Date(job.completion_signed_at).toLocaleDateString() : '', 120, y)
    } else {
      doc.text('Client Signature', 14, y)
      doc.text('Date', 120, y)
    }

    // Site Photos organized by category
    const photoCategories = ['Before', 'During', 'After', 'Issue/Defect', 'Equipment', 'Panel/Rack', 'Cable Run', 'Other']
    for (const category of photoCategories) {
      const categoryPhotos = photos.filter(p => p.category === category)
      if (categoryPhotos.length === 0) continue

      doc.addPage()
      y = 20
      doc.setFontSize(14)
      doc.setFont('helvetica', 'bold')
      doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
      doc.text(`Site Photos — ${category}`, 14, y)
      y += 4
      doc.setDrawColor(primaryRgb[0], primaryRgb[1], primaryRgb[2])
      doc.line(14, y, pageWidth - 14, y)
      y += 8

      const photoWidth = (pageWidth - 42) / 2
      const photoHeight = 65
      let photoX = 14
      const pageHeight = doc.internal.pageSize.getHeight()

      for (let i = 0; i < categoryPhotos.length; i++) {
        try {
          const response = await fetch(categoryPhotos[i].url)
          const blob = await response.blob()
          const base64 = await new Promise(resolve => {
            const img2 = new Image()
            const _jdUrl = URL.createObjectURL(blob)
            img2.onload = () => {
              URL.revokeObjectURL(_jdUrl)
              const canvas = document.createElement('canvas')
              canvas.width = img2.naturalWidth
              canvas.height = img2.naturalHeight
              const ctx = canvas.getContext('2d')
              ctx.drawImage(img2, 0, 0)
              resolve(canvas.toDataURL('image/jpeg', 0.85))
            }
            img2.onerror = () => { URL.revokeObjectURL(_jdUrl); resolve(null) }
            img2.src = _jdUrl
          })

          if (y + photoHeight + 10 > pageHeight - 20) {
            doc.addPage()
            y = 20
            photoX = 14
          }

          doc.addImage(base64, 'JPEG', photoX, y, photoWidth, photoHeight)

          if (categoryPhotos[i].caption) {
            doc.setFontSize(7)
            doc.setFont('helvetica', 'normal')
            doc.setTextColor(80, 80, 80)
            doc.text(categoryPhotos[i].caption, photoX, y + photoHeight + 4, { maxWidth: photoWidth })
          }

          if (i % 2 === 0) {
            photoX = photoX + photoWidth + 14
          } else {
            photoX = 14
            y = y + photoHeight + 14
          }
        } catch (e) { console.error('Photo load error:', e) }
      }
    }

    // Footer
    doc.setFontSize(8)
    doc.setTextColor(150, 150, 150)
    doc.text(`${profile?.company_name || 'ForgePt.'} · Job Completion Packet`, pageWidth / 2, doc.internal.pageSize.getHeight() - 10, { align: 'center' })

    await savePdf(doc, `${job?.name || 'Job'}-Completion-Packet.pdf`)
  } catch (err) { console.error('Error generating final job packet:', err); alert('Error generating packet: ' + err.message) }
  }

  const completedCount = checklist.filter(c => c.completed).length
  const progress = checklist.length > 0 ? Math.round((completedCount / checklist.length) * 100) : 0
  const totalCOAmount = changeOrders.filter(c => c.status === 'Approved').reduce((sum, c) => sum + (c.amount || 0), 0)
  const categories = ['Electrical', 'Mechanical', 'Audio/Visual', 'Security', 'Networking', 'Material', 'Roofing Materials', 'Insulation', 'Windows & Doors', 'Flooring', 'Painting & Finishing', 'Plumbing', 'HVAC', 'Solar', 'Hardware', 'Other']
  const inputClass = "bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand"

  if (loading) return <div className="min-h-screen bg-fp-inset flex items-center justify-center"><p className="text-fp-text">Loading...</p></div>

  return (
    <div className="flex min-h-screen bg-fp-inset">
      <Sidebar isAdmin={isAdmin} featureProposals={featureProposals} featureCRM={featureCRM} featurePurchaseOrders={featurePurchaseOrders} featureInvoices={featureInvoices} featureInventory={featureInventory} role={role} isPM={isPM} isTechnician={isTechnician} />

      <div className="flex-1 p-3 lg:p-6 space-y-4 lg:space-y-6 min-w-0">

        {/* Header */}
        <div className="bg-fp-card rounded-xl p-4 lg:p-6">
          <div className="flex flex-col lg:flex-row lg:justify-between lg:items-start gap-3 mb-4">
            {/* Left — job identity */}
            <div className="min-w-0">
              <button onClick={() => navigate('/jobs')} className="text-fp-muted hover:text-fp-text text-xs mb-2 transition-colors">← Jobs</button>
              <div className="flex items-center gap-2 flex-wrap">
                {editingJobNumber ? (
                  <div className="flex items-center gap-1">
                    <input
                      autoFocus
                      type="text"
                      value={jobNumberDraft}
                      onChange={e => setJobNumberDraft(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') saveJobNumber(); if (e.key === 'Escape') setEditingJobNumber(false) }}
                      onBlur={saveJobNumber}
                      className="bg-fp-inset text-fp-muted text-sm font-mono border-b border-[#C8622A] focus:outline-none px-1 w-28"
                    />
                  </div>
                ) : (
                  <span
                    onClick={() => { setJobNumberDraft(job?.job_number || ''); setEditingJobNumber(true) }}
                    className="text-fp-muted text-sm font-mono bg-fp-inset px-2 py-0.5 rounded cursor-pointer hover:text-fp-text hover:bg-fp-hover transition-colors flex-shrink-0">
                    {job?.job_number || '+ Job #'}
                  </span>
                )}
                {editingJobName ? (
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <input
                      autoFocus
                      type="text"
                      value={jobNameDraft}
                      onChange={e => setJobNameDraft(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') saveJobName(); if (e.key === 'Escape') setEditingJobName(false) }}
                      className="bg-fp-inset text-fp-text text-lg lg:text-2xl font-bold border-b-2 border-[#C8622A] focus:outline-none px-1 min-w-0 flex-1"
                    />
                    <button onClick={saveJobName} className="text-[#C8622A] text-sm font-semibold hover:text-fp-text transition-colors flex-shrink-0">Save</button>
                    <button onClick={() => setEditingJobName(false)} className="text-fp-muted text-sm hover:text-fp-text transition-colors flex-shrink-0">Cancel</button>
                  </div>
                ) : (
                  <h2
                    onClick={() => canWrite('jobs') && (setJobNameDraft(job?.name || ''), setEditingJobName(true))}
                    className={`text-fp-text text-lg lg:text-2xl font-bold transition-colors truncate ${canWrite('jobs') ? 'cursor-pointer hover:text-fp-brand' : 'cursor-default'}`}>
                    {job?.name}
                  </h2>
                )}
              </div>
              <div className="flex items-center gap-3 mt-1 text-sm text-fp-muted flex-wrap">
                {job?.clients?.company && <span>🏢 {job.clients.company}</span>}
                {proposal?.quote_number && <span className="font-mono">#{proposal.quote_number}</span>}
              </div>
            </div>

            {/* Right — actions */}
            <div className="flex items-center gap-2 flex-wrap lg:flex-nowrap flex-shrink-0">
              {(isAdmin || isPM) && (
                <button onClick={() => setShowScheduleModal(true)}
                  className="bg-blue-600 text-fp-text px-3 py-1.5 rounded-lg text-sm font-semibold hover:bg-blue-700 transition-colors"
                  title="Schedule Tech">
                  <span className="lg:hidden">📅</span>
                  <span className="hidden lg:inline">📅 Schedule Tech</span>
                </button>
              )}
              {job?.clients?.email && (
                <button onClick={() => setShowNotifyModal(true)}
                  className="bg-fp-inset text-fp-text px-3 py-1.5 rounded-lg text-sm hover:bg-fp-hover transition-colors"
                  title="Notify Customer">
                  <span className="lg:hidden">✉️</span>
                  <span className="hidden lg:inline">✉️ Notify Customer</span>
                </button>
              )}
              <button onClick={generateFinalJobPacket}
                className="bg-fp-inset text-fp-text px-3 py-1.5 rounded-lg text-sm hover:bg-fp-hover transition-colors"
                title="Final Packet">
                <span className="lg:hidden">📄</span>
                <span className="hidden lg:inline">📄 Final Packet</span>
              </button>
              <button
                onClick={() => setShowSignaturePad(true)}
                className="px-3 py-1.5 rounded-lg text-sm font-semibold transition-colors border"
                title={job?.completion_signature_data ? 'Re-sign' : 'Get Signature'}
                style={job?.completion_signature_data
                  ? { background: '#16a34a20', color: '#16a34a', borderColor: '#16a34a40' }
                  : { background: 'transparent', color: '#C8622A', borderColor: '#C8622A60' }}>
                <span className="lg:hidden">{job?.completion_signature_data ? '✅' : '✍️'}</span>
                <span className="hidden lg:inline">{job?.completion_signature_data ? '✅ Re-sign' : '✍️ Get Signature'}</span>
              </button>
              <select value={job?.status || 'In Progress'} onChange={e => updateJobStatus(e.target.value)} disabled={savingStatus || !canWrite('jobs')}
                className="bg-fp-inset text-fp-text border border-fp-border rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-fp-brand">
                {jobStages.map(s => <option key={s.key || s.name}>{s.name || s.key}</option>)}
              </select>
            </div>
          </div>
          {job?.completion_signature_data && /^data:image\//.test(job.completion_signature_data) && (
            <div className="flex items-center gap-2 px-3 py-1.5 bg-green-500/10 border border-green-500/20 rounded-lg mb-4 w-fit">
              <img src={job.completion_signature_data} alt="signature" className="h-6 w-20 object-contain" />
              <span className="text-xs text-green-400">
                Signed{job.completion_signed_by ? ` by ${job.completion_signed_by}` : ''}
                {job.completion_signed_at ? ` · ${new Date(job.completion_signed_at).toLocaleDateString()}` : ''}
              </span>
            </div>
          )}

          {proposal && (proposal.collaborator_ids || []).length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap mb-3">
              <span className="text-fp-muted text-xs">Deal team:</span>
              {[proposal.user_id, ...(proposal.collaborator_ids || [])].map((pid, i) => {
                const person = orgProfiles.find(p => p.id === pid)
                if (!person) return null
                const role = i === 0 ? 'Rep' : proposal.team_roles?.[pid]
                return (
                  <span key={pid} className="bg-fp-inset border border-fp-border text-fp-text text-xs px-2 py-0.5 rounded-full">
                    {person.full_name}{role && <span className="text-fp-muted"> · {role}</span>}
                  </span>
                )
              })}
            </div>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
            <div className="bg-fp-inset rounded-lg p-3">
              <p className="text-fp-muted text-xs mb-1">Contract Value</p>
              <p className="text-fp-text font-bold">${fmt(proposal?.proposal_value)}</p>
            </div>
            {totalCOAmount > 0 && (
              <div className="bg-fp-inset rounded-lg p-3">
                <p className="text-fp-muted text-xs mb-1">Change Orders</p>
                <p className="text-[#C8622A] font-bold">+${fmt(totalCOAmount)}</p>
              </div>
            )}
            <div className="bg-fp-inset rounded-lg p-3">
              <p className="text-fp-muted text-xs mb-1">Margin</p>
              <p className="text-[#C8622A] font-bold">{proposal?.total_gross_margin_percent?.toFixed(1) || '—'}%</p>
            </div>
            <div className="bg-fp-inset rounded-lg p-3">
              <p className="text-fp-muted text-xs mb-1">Start Date</p>
              <input type="date" value={job?.start_date || ''} onChange={e => updateJobDates('start_date', e.target.value)}
                className="bg-transparent text-fp-text text-sm font-medium focus:outline-none cursor-pointer w-full" />
            </div>
            <div className="bg-fp-inset rounded-lg p-3">
              <p className="text-fp-muted text-xs mb-1">End Date</p>
              <input type="date" value={job?.end_date || ''} onChange={e => updateJobDates('end_date', e.target.value)}
                className="bg-transparent text-fp-text text-sm font-medium focus:outline-none cursor-pointer w-full" />
            </div>
            <div className="bg-fp-inset rounded-lg p-3">
              <p className="text-fp-muted text-xs mb-1">PM</p>
              <select value={job?.assigned_pm || ''} onChange={e => assignPM(e.target.value)}
                className="bg-transparent text-fp-text text-sm font-medium focus:outline-none cursor-pointer w-full">
                <option value="">Unassigned</option>
                {orgProfiles.map(p => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </select>
            </div>
            <div className="bg-fp-inset rounded-lg p-3 relative">
              <p className="text-fp-muted text-xs mb-1">Tech</p>
              {(() => {
                const techIds = job?.tech_ids?.length ? job.tech_ids : (job?.tech_id ? [job.tech_id] : [])
                return (
                  <>
                    <div className="flex flex-wrap gap-1 min-h-[22px]">
                      {techIds.length === 0 && (
                        <button onClick={() => setTechPickerOpen(o => !o)}
                          className="text-fp-muted text-sm hover:text-fp-text transition-colors">Unassigned</button>
                      )}
                      {techIds.map(tid => {
                        const p = orgProfiles.find(p => p.id === tid)
                        if (!p) return null
                        return (
                          <span key={tid} className="flex items-center gap-1 bg-fp-card text-fp-text text-xs px-2 py-0.5 rounded-full">
                            {p.full_name}
                            <button onClick={() => toggleTech(tid)} className="text-fp-muted hover:text-red-400 transition-colors leading-none">×</button>
                          </span>
                        )
                      })}
                      <button onClick={() => setTechPickerOpen(o => !o)}
                        className="text-fp-muted hover:text-fp-text text-xs transition-colors">
                        {techIds.length > 0 ? '+' : ''}
                      </button>
                    </div>
                    {techPickerOpen && (
                      <div className="absolute top-full right-0 sm:right-auto sm:left-0 mt-1 bg-fp-card border border-fp-border rounded-xl shadow-lg z-20 w-48 py-1 max-h-52 overflow-y-auto">
                        {orgProfiles.map(p => {
                          const checked = techIds.includes(p.id)
                          return (
                            <button key={p.id} onClick={() => { toggleTech(p.id); setTechPickerOpen(false) }}
                              className="w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-fp-inset transition-colors text-left">
                              <span className={`w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 transition-colors ${checked ? 'bg-fp-brand border-fp-brand' : 'border-fp-border'}`}>
                                {checked && <span className="text-white text-xs leading-none">✓</span>}
                              </span>
                              <span className="text-fp-text truncate">{p.full_name}</span>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </>
                )
              })()}
            </div>
            <div className="bg-fp-inset rounded-lg p-3">
              <p className="text-fp-muted text-xs mb-1">Billing</p>
              <select value={job?.billing_type || 'Lump Sum'} onChange={e => updateBillingType(e.target.value)}
                className="bg-transparent text-fp-text text-sm font-medium focus:outline-none cursor-pointer w-full">
                {['Lump Sum', 'T&M', 'AIA', 'Unit Price'].map(b => <option key={b}>{b}</option>)}
              </select>
            </div>
          </div>

          <div className="mt-4">
            <div className="flex justify-between items-center mb-1">
              <span className="text-fp-muted text-xs">Overall progress — {completedCount} of {checklist.length} complete</span>
              <span className="text-fp-muted text-xs">{progress}%</span>
            </div>
            <div className="w-full bg-fp-inset rounded-full h-2">
              <div className={`h-2 rounded-full transition-all ${progress === 100 ? 'bg-green-400' : 'bg-[#C8622A]'}`} style={{ width: `${progress}%` }} />
            </div>
          </div>
        {/* Upcoming tech schedules */}
          {jobSchedules.length > 0 && (
            <div className="mt-4 pt-4 border-t border-fp-border">
              <p className="text-fp-muted text-xs font-semibold uppercase tracking-wide mb-2">Upcoming Tech Schedule</p>
              <div className="flex flex-wrap gap-2">
                {jobSchedules.map(s => (
                  <div key={s.id} className="flex items-center gap-2 bg-blue-500/10 border border-blue-500/20 rounded-lg px-3 py-1.5 group">
                    <span className="text-blue-300 text-xs font-semibold">{s.profiles?.full_name}</span>
                    <span className="text-blue-400/70 text-xs">·</span>
                    <span className="text-blue-400/70 text-xs">{new Date(s.date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</span>
                    <span className="text-blue-400/70 text-xs">· {s.hours_allocated}h</span>
                    {(isAdmin || isPM) && (
                      <button onClick={() => removeSchedule(s.id)} className="opacity-0 group-hover:opacity-100 text-fp-muted hover:text-red-400 text-xs transition-all ml-1">✕</button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Tabs */}
        {(() => {
          const primaryTabs = [
            { key: 'checklist',  label: 'Checklist',       countLabel: `${completedCount}/${checklist.length}` },
            { key: 'pos',        label: 'Purchase Orders',  countLabel: null },
            ...(canWrite('jobs') ? [{ key: 'techlog', label: 'Tech Log', countLabel: techLogs.length > 0 ? String(techLogs.length) : null }] : []),
            { key: 'costReport', label: 'Cost Report',      countLabel: null },
          ]
          const overflowTabs = [
            { key: 'changeorders', label: 'Change Orders',    countLabel: changeOrders.length > 0 ? String(changeOrders.length) : null },
            { key: 'photos',       label: 'Photos',           countLabel: photos.length > 0 ? String(photos.length) : null },
            { key: 'proposal',     label: 'Proposal',         countLabel: null },
            ...(job?.proposal_id ? [{ key: 'billings', label: 'Billings', countLabel: jobInvoices.length > 0 ? String(jobInvoices.length) : null }] : []),
            ...(featureInventory  ? [{ key: 'fulfillment', label: 'Fulfillment', countLabel: null }] : []),
            ...(job?.billing_type === 'AIA' ? [{ key: 'aia', label: 'AIA Applications', countLabel: null }] : []),
          ]
          const allTabs = [...primaryTabs, ...overflowTabs]
          const overflowActive = overflowTabs.find(t => t.key === activeTab)
          const activeTabData = allTabs.find(t => t.key === activeTab)

          return (
            <div className="flex items-center gap-2">
              <div className="overflow-x-auto flex-1 scrollbar-none">
                <div className="flex items-center gap-2 min-w-max">
                  {primaryTabs.map(t => (
                    <button key={t.key} onClick={() => setActiveTab(t.key)}
                      className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
                        activeTab === t.key ? 'bg-fp-brand text-white' : 'bg-fp-card text-fp-muted hover:text-fp-text'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* More dropdown — outside overflow-x-auto so it isn't clipped */}
              <div ref={moreRef} className="relative shrink-0">
                <button
                  onClick={() => setMoreOpen(o => !o)}
                  className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
                    overflowActive ? 'bg-fp-brand text-white' : 'bg-fp-card text-fp-muted hover:text-fp-text'
                  }`}
                >
                  {overflowActive ? overflowActive.label : 'More'}
                  <span className="text-sm leading-none opacity-60">{moreOpen ? '−' : '+'}</span>
                </button>
                {moreOpen && (
                  <div className="absolute top-full right-0 mt-1.5 bg-fp-card border border-fp-border rounded-xl shadow-xl z-30 min-w-[200px] py-1 overflow-hidden">
                    {overflowTabs.map(t => (
                      <button key={t.key}
                        onClick={() => { setActiveTab(t.key); setMoreOpen(false) }}
                        className={`w-full text-left px-4 py-2.5 text-sm font-medium flex items-center justify-between gap-4 transition-colors ${
                          activeTab === t.key ? 'text-fp-brand bg-fp-inset' : 'text-fp-muted hover:text-fp-text hover:bg-fp-inset'
                        }`}
                      >
                        <span>{t.label}</span>
                        {t.countLabel && (
                          <span className="text-xs font-bold tabular-nums opacity-50 shrink-0">{t.countLabel}</span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {activeTabData?.countLabel && (
                <span className="text-fp-muted text-sm tabular-nums shrink-0">
                  Count: <span className="text-fp-text font-semibold">{activeTabData.countLabel}</span>
                </span>
              )}
            </div>
          )
        })()}

        {/* CHECKLIST TAB */}
        {activeTab === 'checklist' && (
          <ChecklistTab
            checklist={checklist}
            lineItems={lineItems}
            newCheckItem={newCheckItem}
            setNewCheckItem={setNewCheckItem}
            savingCheck={savingCheck}
            onToggleItem={toggleCheckItem}
            onAddItem={addCheckItem}
            onDeleteItem={deleteCheckItem}
          />
        )}

        {/* CHANGE ORDERS TAB */}
        {activeTab === 'changeorders' && (
          <ChangeOrdersTab
            changeOrders={changeOrders}
            totalCOAmount={totalCOAmount}
            onOpenCOModal={canWrite('jobs') ? () => { setEditingCOId(null); setCoForm(emptyCoForm); setShowCOModal(true) } : undefined}
            onUpdateCOStatus={canWrite('jobs') ? updateCOStatus : undefined}
            onEditCO={canWrite('jobs') ? openEditCO : undefined}
            onGeneratePDF={generateCOPdf}
          />
        )}

        {/* PURCHASE ORDERS TAB */}
        {activeTab === 'pos' && (
          <POTab
            lineItems={lineItems}
            selectedForPO={selectedForPO}
            setSelectedForPO={setSelectedForPO}
            job={job}
            onOpenPOModal={() => setShowPOModal(true)}
          canGenerate={canWrite('jobs')}
          />
        )}

        {/* FULFILLMENT TAB */}
        {activeTab === 'fulfillment' && featureInventory && (
          <FulfillmentTab
            job={job}
            lineItems={lineItems}
            orgId={profile?.org_id}
            profileId={profile?.id}
          />
        )}

        {/* COST REPORT TAB */}
        {activeTab === 'costReport' && (
          <CostReportTab
            job={job}
            proposal={proposal}
            proposalSections={proposalSections}
            proposalLocations={proposalLocations}
            lineItems={lineItems}
            freeformPOItems={freeformPOItems}
            changeOrders={changeOrders}
            techLogs={techLogs}
            checklist={checklist}
            laborRates={laborRates}
            orgProfiles={orgProfiles}
            onExportPDF={exportCostReport}
            onAddManualEntry={addManualLaborEntry}
          />
        )}

        {/* TECH LOG TAB */}
        {activeTab === 'techlog' && canWrite('jobs') && (
          <TechLogTab techLogs={techLogs} />
        )}

        {/* PHOTOS TAB */}
        {activeTab === 'photos' && (
          <PhotosTab
            photos={photos}
            photoCategory={photoCategory}
            setPhotoCategory={setPhotoCategory}
            uploadingPhoto={uploadingPhoto}
            onUpload={uploadJobPhoto}
            onDownloadAll={downloadAllPhotos}
            onUpdateCaption={updateJobPhotoCaption}
            onDelete={deleteJobPhoto}
          />
        )}

        {/* PROPOSAL TAB */}
        {activeTab === 'proposal' && (
          <ProposalTab job={job} proposal={proposal} navigate={navigate} downloadInstallerPDF={lineItems.length > 0 ? downloadInstallerPDF : undefined} />
        )}

        {/* BILLINGS TAB */}
        {activeTab === 'billings' && (
          <BillingsTab invoices={jobInvoices} proposalValue={proposal?.proposal_value} />
        )}

        {/* AIA TAB */}
        {activeTab === 'aia' && (
          <AIATab job={job} profile={profile} lineItems={lineItems} proposal={proposal} changeOrders={changeOrders} />
        )}
      </div>

      {showPOModal && (
        <POModal
          lineItems={lineItems}
          selectedForPO={selectedForPO}
          vendors={vendors}
          poVendorEmail={poVendorEmail}
          setPOVendorEmail={setPOVendorEmail}
          poNumber={poNumber}
          setPONumber={setPONumber}
          poAutoNumber={poAutoNumber}
          setPOAutoNumber={setPOAutoNumber}
          poSendMode={poSendMode}
          setPoSendMode={setPoSendMode}
          generatingPO={generatingPO}
          onGenerate={generatePO}
          onClose={() => { setShowPOModal(false); setPoSendMode('download') }}
        />
      )}

      {showScheduleModal && (
        <ScheduleModal
          job={job}
          orgProfiles={orgProfiles}
          jobSchedules={jobSchedules}
          schedTechId={schedTechId}
          setSchedTechId={setSchedTechId}
          schedDate={schedDate}
          setSchedDate={setSchedDate}
          schedHours={schedHours}
          setSchedHours={setSchedHours}
          savingSchedule={savingSchedule}
          onSave={saveSchedule}
          onRemoveSchedule={removeSchedule}
          onClose={() => setShowScheduleModal(false)}
        />
      )}

      {showNotifyModal && (
        <NotifyModal
          job={job}
          notifyMessage={notifyMessage}
          setNotifyMessage={setNotifyMessage}
          sendingNotify={sendingNotify}
          onSend={sendNotification}
          onClose={() => setShowNotifyModal(false)}
        />
      )}

      {showCOModal && (
        <ChangeOrderModal
          coForm={coForm}
          setCoForm={setCoForm}
          savingCO={savingCO}
          onSave={saveChangeOrder}
          onClose={closeCOModal}
          editingId={editingCOId}
        />
      )}

      {showSignaturePad && (
        <SignaturePad
          title={`Job Completion Sign-off${job?.job_number ? ` · ${job.job_number}` : ''}${job?.name ? ` — ${job.name}` : ''}`}
          onCancel={() => setShowSignaturePad(false)}
          onConfirm={handleSignatureConfirm}
        />
      )}
    </div>
  )
}
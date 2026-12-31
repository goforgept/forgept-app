import { useState, useEffect, useCallback, useRef } from 'react'
import PDFWorkerConstructor from 'pdfjs-dist/build/pdf.worker.min.mjs?worker'
import { useParams, useNavigate } from 'react-router-dom'
import { supabase } from '../supabase'
import { useOfflineSync } from '../offline/useOfflineSync'
import {
  cacheProposalData, getCachedProposalData,
  enqueueOp, storePendingFile, getPendingPlacements,
} from '../offline/designerOffline'
import DrawingSheet from '../components/drawing/DrawingSheet'
import SymbolPicker from '../components/drawing/SymbolPicker'
import DrawingBOMPreview from '../components/drawing/DrawingBOMPreview'
import DrawingExport from '../components/drawing/DrawingExport'
import DrawingReaderModal from '../components/proposal/DrawingReaderModal'
import SheetTab from '../components/designer/SheetTab'
import PlacementPanel from '../components/designer/PlacementPanel'
import CablePanel from '../components/designer/CablePanel'
import PathwayPanel from '../components/designer/PathwayPanel'
import RackBuilder from '../components/drawing/RackBuilder'
import SLDTab from '../components/sld/SLDTab'
import RenumberModal from '../components/designer/RenumberModal'
import SiteNotes from '../components/SiteNotes'
import { applyLabels } from '../lib/renumberDevices'

export default function Designer({ featureDrawingTool, featureDesignerOnly }) {
  const { proposalId } = useParams()
  const navigate       = useNavigate()

  const [proposal,        setProposal]        = useState(null)
  const [sheets,          setSheets]          = useState([])
  const [activeSheetId,   setActiveSheetId]   = useState(null)
  const [orgId,           setOrgId]           = useState(null)
  const [laborEnabled,         setLaborEnabled]         = useState(false)
  const [allowedManufacturers, setAllowedManufacturers] = useState(null)
  const [enabledIndustries,    setEnabledIndustries]    = useState(null)
  const [designerOnly,         setDesignerOnly]         = useState(false)
  const [laborDefaults,   setLaborDefaults]   = useState([])
  const [loading,         setLoading]         = useState(true)
  const [isOnline,        setIsOnline]        = useState(navigator.onLine)
  const [uploading,       setUploading]       = useState(false)
  const [approving,        setApproving]        = useState(false)
  const [showApproveModal, setShowApproveModal] = useState(false)
  const [approveData,      setApproveData]      = useState(null)
  const [error,           setError]           = useState(null)
  const [selectedSymbol,  setSelectedSymbol]  = useState(null)
  const [selectedPlacement, setSelectedPlacement] = useState(null)
  const [sheetPlacements,   setSheetPlacements]   = useState([])
  const [selectedCable,     setSelectedCable]     = useState(null)
  const [editingCableId,    setEditingCableId]    = useState(null)
  const [updatedCable,      setUpdatedCable]      = useState(null)
  const [deletedCableId,    setDeletedCableId]    = useState(null)
  const [selectedPathway,   setSelectedPathway]   = useState(null)
  const [deletedPathwayId,  setDeletedPathwayId]  = useState(null)
  const [activeTool,        setActiveTool]        = useState(null) // {type:'cable',cableType} | {type:'pathway',pathwayType} | {type:'room'} | null
  const [copiedPlacement,   setCopiedPlacement]   = useState(null)
  const [rooms,             setRooms]             = useState([])
  const [selectedRoom,      setSelectedRoom]      = useState(null) // room clicked on canvas
  const [placeRoomModal,    setPlaceRoomModal]    = useState(null) // { x, y, drawing_sheet_id }
  const [newRoomForm,       setNewRoomForm]       = useState({ name: '', room_type: 'mdf' })
  const [showLabels,        setShowLabels]        = useState(() => localStorage.getItem('designer_show_labels') !== 'false')
  const [industryFilter,    setIndustryFilter]    = useState('all')
  const stageRefs = useRef({}) // sheetId -> Konva stage
  const [bomRefreshKey,          setBomRefreshKey]          = useState(0)
  const [placementsRefreshKey,   setPlacementsRefreshKey]   = useState(0)
  const [showRenumber,  setShowRenumber]  = useState(false)
  const [lastRenumber,  setLastRenumber]  = useState(null) // changes from the last renumber, for Undo
  const [undoingRenumber, setUndoingRenumber] = useState(false)
  // Phones: the Designer is usable for viewing and quick edits, but built for bigger screens.
  const [showPhoneNotice, setShowPhoneNotice] = useState(() => {
    try { if (sessionStorage.getItem('designer_phone_notice') === 'hidden') return false } catch { /* storage blocked */ }
    return Math.min(window.innerWidth, window.innerHeight) < 600
  })
  const [activeTab,       setActiveTab]       = useState('canvas') // 'canvas' | 'bom' | 'racks' | 'sld' | 'notes' | 'export'
  const [showDrawingModal,    setShowDrawingModal]    = useState(false)
  const [drawingFile,         setDrawingFile]         = useState(null)
  const [drawingInstructions, setDrawingInstructions] = useState('')
  const [drawingPreview,      setDrawingPreview]      = useState([])
  const [analyzingDrawing,    setAnalyzingDrawing]    = useState(false)
  const [drawingAnalysis,     setDrawingAnalysis]     = useState(null) // stored analysis result
  const [sidebarOpen,     setSidebarOpen]     = useState(true)
  const [showFireAlarmAck, setShowFireAlarmAck] = useState(false)
  const [fireAlarmAck,    setFireAlarmAck]    = useState({
    licensed: false, liability: false, estimates: false, ahj: false
  })
  const [showRevisionModal, setShowRevisionModal] = useState(false)
  const [creatingRevision,  setCreatingRevision]  = useState(false)
  const [nicetNumber, setNicetNumber] = useState('')

  // Offline sync hook — auto-flushes queue on reconnect, exposes pending count
  const { pendingCount, isSyncing, syncError } = useOfflineSync(proposalId, {
    onSyncComplete: async ({ newSheets }) => {
      // After sync, reload so newly uploaded sheets get real IDs
      await load()
      if (newSheets?.length > 0) setActiveSheetId(newSheets[0].id)
    },
  })

  useEffect(() => {
    const up   = () => setIsOnline(true)
    const down = () => setIsOnline(false)
    window.addEventListener('online',  up)
    window.addEventListener('offline', down)
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down) }
  }, [])

  useEffect(() => {
    if (featureDrawingTool === false && !featureDesignerOnly) { navigate('/'); return }
    load()
  }, [proposalId])

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      const { data: profile }  = await supabase
        .from('profiles').select('org_id').eq('id', user.id).single()
      setOrgId(profile.org_id)

      const [{ data: org }, { data: defaults }] = await Promise.all([
        supabase.from('organizations').select('designer_labor_enabled, designer_allowed_manufacturers, designer_enabled_industries, feature_designer_only').eq('id', profile.org_id).single(),
        supabase.from('designer_labor_defaults').select('category, labor_role, hours_per_unit').eq('org_id', profile.org_id),
      ])
      setLaborEnabled(org?.designer_labor_enabled ?? false)
      setAllowedManufacturers(org?.designer_allowed_manufacturers || null)
      setEnabledIndustries(org?.designer_enabled_industries?.length ? org.designer_enabled_industries : null)
      setDesignerOnly(org?.feature_designer_only || false)
      setLaborDefaults(defaults || [])

      let proposal = null
      if (proposalId && proposalId !== 'new') {
        const { data: p } = await supabase
          .from('proposals')
          .select('id, proposal_name, company, client_name, status, industry, client_id, location_id')
          .eq('id', proposalId).single()
        proposal = p
        setProposal(p)

        if (p?.industry === 'fire_alarm') {
          const ackKey = `fire_alarm_ack_${proposalId}`
          if (!sessionStorage.getItem(ackKey)) setShowFireAlarmAck(true)
        }
      }

      // Clean up orphaned pending sheets older than 5 minutes
      await supabase
        .from('drawing_sheets')
        .delete()
        .eq('proposal_id', proposalId)
        .eq('storage_path', 'pending')
        .lt('created_at', new Date(Date.now() - 5 * 60 * 1000).toISOString())

      const { data: sheetData } = await supabase
        .from('drawing_sheets').select('*')
        .eq('proposal_id', proposalId)
        .order('sort_order', { ascending: true })

      setSheets(sheetData || [])
      if (sheetData?.length > 0) {
        setActiveSheetId(sheetData[0].id)
        // Restore persisted AI analysis if present on any sheet
        const sheetWithSummary = sheetData.find(s => s.ai_summary)
        if (sheetWithSummary?.ai_summary) setDrawingAnalysis(sheetWithSummary.ai_summary)
      }

      const { data: roomData } = await supabase
        .from('rooms').select('*').eq('proposal_id', proposalId).order('sort_order')
      setRooms(roomData || [])

      // Cache everything so the designer is accessible offline
      await cacheProposalData(proposalId, {
        proposal, sheets: sheetData || [], orgId: profile.org_id,
        org: { laborEnabled: org?.designer_labor_enabled, allowedManufacturers: org?.designer_allowed_manufacturers, enabledIndustries: org?.designer_enabled_industries },
      })
    } catch (err) {
      // If we're offline, try serving from the local cache
      if (!navigator.onLine) {
        const cached = await getCachedProposalData(proposalId)
        if (cached) {
          setOrgId(cached.orgId)
          setProposal(cached.proposal)
          setLaborEnabled(cached.org?.laborEnabled ?? false)
          setAllowedManufacturers(cached.org?.allowedManufacturers || null)
          setEnabledIndustries(cached.org?.enabledIndustries?.length ? cached.org.enabledIndustries : null)

          // Merge DB-cached sheets with any locally queued (offline-uploaded) sheets
          const pendingSheets = await buildPendingSheets(proposalId, cached.orgId)
          const allSheets     = [...(cached.sheets || []), ...pendingSheets]
          setSheets(allSheets)
          if (allSheets.length > 0) setActiveSheetId(allSheets[0].id)
          setLoading(false)
          return
        }
      }
      setError('Failed to load project.')
      console.error(err)
    } finally {
      setLoading(false)
    }
  }

  /** Reconstruct offline-uploaded sheets from the queue for display while offline. */
  const buildPendingSheets = async (pid, oid) => {
    const { getPendingOps } = await import('../offline/designerOffline')
    const ops = await getPendingOps(pid)
    return ops
      .filter(op => op.type === 'upload_sheet')
      .map(op => ({
        id:           op.payload.localId,
        proposal_id:  pid,
        org_id:       oid,
        name:         op.payload.name,
        storage_path: `offline_pending:${op.payload.localId}`,  // marker for DrawingSheet
        page_number:  op.payload.pageNumber,
        sort_order:   op.payload.sortOrder,
        _fileId:      op.payload.fileId,
        _contentType: op.payload.contentType,
      }))
  }

  const handleUpload = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const allowed = ['application/pdf', 'image/png', 'image/jpeg']
    if (!allowed.includes(file.type)) { setError('Please upload a PDF, PNG, or JPG.'); return }
    if (!orgId) { setError('Please wait for the page to finish loading.'); return }
    setUploading(true)
    setError(null)

    try {
      const isPDF      = file.type === 'application/pdf'
      const ext        = file.name.split('.').pop().toLowerCase()
      const baseName   = file.name.replace(/\.[^/.]+$/, '')
      const fileBytes  = await file.arrayBuffer()
      let   numPages   = 1

      if (isPDF) {
        const pdfjsLib = await import('pdfjs-dist')
        if (!pdfjsLib.GlobalWorkerOptions.workerPort) pdfjsLib.GlobalWorkerOptions.workerPort = new PDFWorkerConstructor()
        const pdf  = await pdfjsLib.getDocument({ data: fileBytes }).promise
        numPages   = pdf.numPages
      }

      const cleanName = baseName
        .replace(/^\d{4}-\d{2}-\d{2}[_\s-]*/g, '')
        .replace(/\s*[\(\[].+[\)\]]/g, '')
        .trim()
        .slice(0, 40)

      // ── Offline path ────────────────────────────────────────────────────────
      if (!isOnline) {
        const fileId = crypto.randomUUID()
        await storePendingFile(fileId, fileBytes)

        const newSheets = []
        for (let i = 1; i <= numPages; i++) {
          const localId   = `OFFLINE_${crypto.randomUUID()}`
          const sheetName = numPages > 1 ? `${cleanName} — P${i}` : cleanName

          await enqueueOp(proposalId, {
            type: 'upload_sheet',
            payload: { localId, orgId, name: sheetName, fileId, contentType: file.type, ext, pageNumber: i, sortOrder: sheets.length + i - 1 },
          })

          newSheets.push({
            id:           localId,
            proposal_id:  proposalId,
            org_id:       orgId,
            name:         sheetName,
            storage_path: `offline_pending:${localId}`,
            page_number:  i,
            sort_order:   sheets.length + i - 1,
            _fileId:      fileId,
            _contentType: file.type,
          })
        }

        setSheets(prev => [...prev, ...newSheets])
        setActiveSheetId(newSheets[0].id)
        setUploading(false)
        e.target.value = ''
        return
      }

      // ── Online path ─────────────────────────────────────────────────────────
      const tempId      = crypto.randomUUID()
      const storagePath = `${orgId}/${proposalId}/${tempId}.${ext}`
      const { uploadToR2 } = await import('../r2')
      await uploadToR2(storagePath, file, file.type)

      let firstId = null
      for (let i = 1; i <= numPages; i++) {
        const sheetName = numPages > 1 ? `${cleanName} — P${i}` : cleanName
        const { data: sheet, error: insertErr } = await supabase
          .from('drawing_sheets')
          .insert({ org_id: orgId, proposal_id: proposalId, name: sheetName, storage_path: storagePath, page_number: i, sort_order: sheets.length + i - 1, last_activity_at: new Date().toISOString() })
          .select().single()
        if (insertErr) throw insertErr
        if (i === 1) firstId = sheet.id
      }

      await load()
      if (firstId) setActiveSheetId(firstId)
    } catch (err) {
      setError('Upload failed. Please try again.')
      console.error(err)
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  const handleAddBlankSheet = async () => {
    const { data: sheet } = await supabase
      .from('drawing_sheets')
      .insert({ org_id: orgId, proposal_id: proposalId, name: `Floor ${sheets.length + 1}`, storage_path: 'blank', sort_order: sheets.length })
      .select().single()
    await load()
    if (sheet) setActiveSheetId(sheet.id)
  }

  const handleAddSitemapSheet = async () => {
    const { data: sheet } = await supabase
      .from('drawing_sheets')
      .insert({ org_id: orgId, proposal_id: proposalId, name: 'Site Map', storage_path: 'sitemap', map_zoom: 18, sort_order: sheets.length })
      .select().single()
    await load()
    if (sheet) setActiveSheetId(sheet.id)
  }

  const handleSheetUpdate = (sheetId, updates) => {
    setSheets(prev => prev.map(s => s.id === sheetId ? { ...s, ...updates } : s))
  }

  const handleNotesSheetAdded = async () => {
    const { data: sheetData } = await supabase
      .from('drawing_sheets').select('*')
      .eq('proposal_id', proposalId)
      .order('sort_order', { ascending: true })
    setSheets(sheetData || [])
  }

  const handleDeleteSheet = async (sheetId) => {
    if (!window.confirm('Delete this floor plan and all device placements on it?')) return
    try {
      const sheet = sheets.find(s => s.id === sheetId)
      await supabase.from('drawing_sheets').delete().eq('id', sheetId)

      // Only delete from storage if NO other sheets share the same storage_path
      if (sheet?.storage_path && !['pending', 'blank'].includes(sheet.storage_path)) {
        const othersUsingFile = sheets.filter(s => 
          s.id !== sheetId && s.storage_path === sheet.storage_path
        )
        if (othersUsingFile.length === 0) {
          // R2 deletion — skip for now, files cleaned up via maintenance
        }
      }

      const nextSheet = sheets.find(s => s.id !== sheetId)
      setActiveSheetId(nextSheet?.id || null)
      setSheets(prev => prev.filter(s => s.id !== sheetId))
    } catch (err) {
      setError('Failed to delete sheet.')
    }
  }

  const handleRenameSheet = async (sheetId, newName) => {
    if (!newName?.trim()) return
    await supabase.from('drawing_sheets').update({ name: newName.trim() }).eq('id', sheetId)
    await load()
  }

  const handleReorderSheet = async (sheetId, dir) => {
    const idx = sheets.findIndex(s => s.id === sheetId)
    const swapIdx = idx + dir
    if (swapIdx < 0 || swapIdx >= sheets.length) return
    const a = sheets[idx], b = sheets[swapIdx]
    // Swap sort_order values
    await supabase.from('drawing_sheets').update({ sort_order: b.sort_order }).eq('id', a.id)
    await supabase.from('drawing_sheets').update({ sort_order: a.sort_order }).eq('id', b.id)
    await load()
  }

  const createRevision = async () => {
    if (!proposal || !proposalId) return
    setCreatingRevision(true)
    try {
      const originalId = proposal.original_proposal_id || proposalId

      // Find highest revision number in the chain
      const { data: siblings } = await supabase
        .from('proposals')
        .select('revision_number')
        .or(`id.eq.${originalId},original_proposal_id.eq.${originalId}`)
        .order('revision_number', { ascending: false })
        .limit(1)
      const nextRevNum = (siblings?.[0]?.revision_number || 1) + 1

      // Duplicate proposal row
      const { id: _id, created_at, archived_at, ...fields } = proposal
      const { data: newProposal, error: propErr } = await supabase
        .from('proposals')
        .insert({ ...fields, status: 'Draft', revision_number: nextRevNum, original_proposal_id: originalId, is_current_revision: true })
        .select().single()
      if (propErr || !newProposal) throw propErr || new Error('Failed to create revision')

      // Copy BOM line items
      const { data: lineItems } = await supabase.from('bom_line_items').select('*').eq('proposal_id', proposalId)
      if (lineItems?.length) {
        await supabase.from('bom_line_items').insert(
          lineItems.map(({ id: _, created_at: __, ...li }) => ({ ...li, proposal_id: newProposal.id }))
        )
      }

      // Copy proposal sections
      const { data: sects } = await supabase.from('proposal_sections').select('*').eq('proposal_id', proposalId)
      if (sects?.length) {
        await supabase.from('proposal_sections').insert(
          sects.map(({ id: _, ...s }) => ({ ...s, proposal_id: newProposal.id }))
        )
      }

      // Copy drawing sheets (floor plan references, no placements — clean canvas for revision)
      const { data: dSheets } = await supabase.from('drawing_sheets').select('*').eq('proposal_id', proposalId)
      if (dSheets?.length) {
        await supabase.from('drawing_sheets').insert(
          dSheets.map(({ id: _, created_at: __, ...ds }) => ({ ...ds, proposal_id: newProposal.id, status: 'draft' }))
        )
      }

      // Mark current proposal as no longer the current revision
      await supabase.from('proposals').update({ is_current_revision: false }).eq('id', proposalId)

      setShowRevisionModal(false)
      navigate(`/designer/${newProposal.id}`)
    } catch (err) {
      setError('Failed to create revision: ' + err.message)
    } finally {
      setCreatingRevision(false)
    }
  }

  const handleApprove = async (skipRevisionCheck = false) => {
    // If all sheets already approved, ask if they want a new revision first
    if (allApproved && !skipRevisionCheck) {
      setShowRevisionModal(true)
      return
    }
    try {
    const sheetIds = sheets.map(s => s.id)
    const [{ data: placementData }, { data: cableData }, { data: riseData }] = await Promise.all([
      supabase.from('drawing_placements')
        .select('*, global_products(name, part_number, manufacturer, category, accessories), placement_components(*)')
        .in('drawing_sheet_id', sheetIds)
        .or('site_condition.is.null,site_condition.eq.new,site_condition.eq.replace'),
      supabase.from('cable_runs').select('cable_type, total_footage').in('drawing_sheet_id', sheetIds),
      supabase.from('vertical_rises').select('cable_type, total_footage').eq('proposal_id', proposalId),
    ])

    const deviceMap = {}
    ;(placementData || []).forEach(p => {
      const gp  = p.global_products
      const key = p.part_number_override || gp?.part_number || 'unknown'
      if (!deviceMap[key]) deviceMap[key] = {
        part_number:  p.part_number_override || gp?.part_number,
        name:         p.description_override || gp?.name,
        manufacturer: p.manufacturer_override || gp?.manufacturer,
        category:     gp?.category,
        qty:          0,
        is_generic:   !p.part_number_override && gp?.manufacturer === 'Generic',
      }
      deviceMap[key].qty += p.quantity || 1

      // placement_components (hardware attached to this device)
      ;(p.placement_components || []).forEach(c => {
        const cKey = c.part_number || c.name || 'unknown_component'
        if (!deviceMap[cKey]) deviceMap[cKey] = {
          part_number:  c.part_number || null,
          name:         c.name,
          manufacturer: c.manufacturer || null,
          category:     c.component_type,
          qty:          0,
          is_generic:   !c.part_number,
        }
        deviceMap[cKey].qty += c.quantity || 1
      })
    })

    const cableMap = {}
    ;[...(cableData || []), ...(riseData || [])].forEach(r => {
      const t = r.cable_type || 'Unknown'
      if (!cableMap[t]) cableMap[t] = 0
      cableMap[t] += r.total_footage || 0
    })

    setApproveData({
      devices:    Object.values(deviceMap).sort((a, b) => (a.category || '').localeCompare(b.category || '')),
      cables:     Object.entries(cableMap),
      hasGenerics: Object.values(deviceMap).some(d => d.is_generic),
    })
    setShowApproveModal(true)
    } catch (err) {
      console.error('handleApprove error:', err)
      alert('Failed to load preview: ' + err.message)
    }
  }
  const handleApproveConfirm = async () => {
    setApproving(true)
    setError(null)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      const { error } = await supabase.rpc('sync_drawing_to_bom', {
        p_proposal_id: proposalId,
        p_approved_by: user.id,
      })
      if (error) throw error
      setShowApproveModal(false)
      await load()
      setActiveTab('canvas')
    } catch (err) {
      setError('Approval failed. Please try again.')
      console.error(err)
    } finally {
      setApproving(false)
    }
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
        body: JSON.stringify({ fileBase64, mediaType: drawingFile.type, instructions: drawingInstructions || '', industry: proposal?.industry || '' })
      })
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      setDrawingPreview(data.items || [])
    } catch (err) { alert('Error analyzing drawing: ' + err.message) }
    setAnalyzingDrawing(false)
  }

  const applyDrawingAnalysis = async () => {
    if (drawingPreview.length === 0) return
    const summary = { items: drawingPreview, analyzedAt: new Date().toISOString(), fileName: drawingFile?.name || 'Drawing' }
    setDrawingAnalysis(summary)
    // Persist to the first sheet so it survives refresh
    const targetSheetId = activeSheetId || sheets[0]?.id
    if (targetSheetId) {
      await supabase.from('drawing_sheets').update({ ai_summary: summary }).eq('id', targetSheetId)
    }
    setShowDrawingModal(false)
    setDrawingFile(null)
    setDrawingInstructions('')
    setDrawingPreview([])
    setActiveTab('bom')
  }

  const handleFireAlarmAckConfirm = () => {
    if (!Object.values(fireAlarmAck).every(Boolean)) {
      alert('Please acknowledge all items before continuing.')
      return
    }
    sessionStorage.setItem(`fire_alarm_ack_${proposalId}`, '1')
    setShowFireAlarmAck(false)
  }

  const activeSheet = sheets.find(s => s.id === activeSheetId) || null
  const allApproved = sheets.length > 0 && sheets.every(s => s.status === 'approved')
  const anyDraft    = sheets.some(s => s.status === 'draft')

  // ── Fire alarm acknowledgment modal ────────────────────────────────────────
  if (showFireAlarmAck) return (
    <div className="min-h-screen bg-[#0F1C2E] flex items-center justify-center p-4">
      <div className="bg-[#1a2d45] border border-[#2a3d55] rounded-2xl p-8 max-w-lg w-full">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-xl bg-yellow-500/10 border border-yellow-500/20 flex items-center justify-center">
            <svg className="w-5 h-5 text-yellow-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/>
            </svg>
          </div>
          <div>
            <h2 className="text-white font-bold text-lg">Fire Alarm Design Acknowledgment</h2>
            <p className="text-[#8A9AB0] text-xs">Please read carefully before continuing</p>
          </div>
        </div>
        <p className="text-[#8A9AB0] text-sm mb-6">
          ForgePt Designer is a design aid tool only. Fire alarm designs involve life safety systems
          governed by NFPA 72 and local codes.
        </p>
        <div className="space-y-4 mb-6">
          {[
            { key: 'licensed',  label: 'All designs must be verified by a licensed NICET certified fire alarm technician or licensed engineer before installation.' },
            { key: 'liability', label: 'ForgePt accepts no liability for calculation accuracy or code compliance.' },
            { key: 'estimates', label: 'All calculations are estimates for design purposes only and must be independently verified before installation.' },
            { key: 'ahj',       label: 'AHJ requirements vary by jurisdiction and must be confirmed locally before submitting drawings.' },
          ].map(item => (
            <label key={item.key} className="flex items-start gap-3 cursor-pointer">
              <input type="checkbox" checked={fireAlarmAck[item.key]}
                onChange={e => setFireAlarmAck(prev => ({ ...prev, [item.key]: e.target.checked }))}
                className="mt-0.5 accent-[#C8622A] w-4 h-4 flex-shrink-0" />
              <span className="text-sm text-[#8A9AB0]">{item.label}</span>
            </label>
          ))}
        </div>
        <div className="mb-6">
          <label className="text-[#8A9AB0] text-xs mb-1 block">NICET Certification Number (optional)</label>
          <input type="text" placeholder="e.g. 123456" value={nicetNumber}
            onChange={e => setNicetNumber(e.target.value)}
            className="w-full bg-[#0F1C2E] text-white border border-[#2a3d55] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#C8622A]" />
        </div>
        <div className="flex gap-3">
          <button onClick={() => navigate(-1)}
            className="flex-1 px-4 py-2 bg-[#0F1C2E] text-[#8A9AB0] text-sm font-semibold rounded-lg border border-[#2a3d55] hover:text-white transition-colors">
            Cancel
          </button>
          <button onClick={handleFireAlarmAckConfirm}
            disabled={!Object.values(fireAlarmAck).every(Boolean)}
            className={`flex-1 px-4 py-2 text-sm font-semibold rounded-lg transition-colors ${
              Object.values(fireAlarmAck).every(Boolean)
                ? 'bg-[#C8622A] text-white hover:bg-[#b5571f]'
                : 'bg-[#2a3d55] text-[#8A9AB0] cursor-not-allowed'
            }`}>
            I Acknowledge &amp; Continue
          </button>
        </div>
      </div>
    </div>
  )

  // ── Loading ────────────────────────────────────────────────────────────────
  if (loading) return (
    <div className="min-h-screen bg-[#0F1C2E] flex items-center justify-center">
      <div className="flex flex-col items-center gap-3">
        <svg className="w-8 h-8 animate-spin text-[#C8622A]" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
        </svg>
        <span className="text-[#8A9AB0] text-sm">Loading Designer...</span>
      </div>
    </div>
  )

  // ── Main layout ────────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col h-screen bg-[#0F1C2E] overflow-hidden">

      {/* ── Header ── */}
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#2a3d55] bg-[#1a2d45] flex-shrink-0">
        {/* Left */}
        <div className="flex items-center gap-3 min-w-0">
          <button onClick={() => navigate(-1)}
            className="flex items-center gap-1.5 text-[#8A9AB0] hover:text-white text-sm transition-colors flex-shrink-0">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7"/>
            </svg>
            Back
          </button>
          <span className="text-[#2a3d55]">|</span>
          <span className="text-white font-semibold text-sm truncate">
            {proposal?.proposal_name || proposal?.company || 'Designer'}
          </span>
          {proposal?.company && proposal?.proposal_name && (
            <span className="text-[#8A9AB0] text-xs hidden md:block truncate">{proposal.company}</span>
          )}
        </div>

        {/* Center branding */}
        <div className="flex items-center gap-2 flex-shrink-0">
          <span className="text-[#C8622A]">📐</span>
          <span className="text-white font-bold text-sm hidden md:block">ForgePt Designer</span>
        </div>

        {/* Right — tab switcher + actions */}
        <div className="flex items-center gap-2 flex-shrink-0">
          {proposal?.industry === 'fire_alarm' && (
            <span className="text-xs bg-yellow-900/40 text-yellow-400 border border-yellow-800/40 px-2 py-1 rounded-lg hidden md:block">
              ⚠ Design Aid Only
            </span>
          )}

          {/* Tab switcher */}
          <div className="flex items-center gap-0.5 bg-[#0F1C2E] rounded-lg p-0.5">
            {[
              { id: 'canvas', label: 'Drawing' },
              { id: 'racks',  label: 'Rooms & Racks' },
              { id: 'sld',    label: 'Single Line' },
              { id: 'bom',    label: 'BOM & Summary' },
              { id: 'notes',  label: 'Site Notes' },
            ].map(tab => (
              <button key={tab.id} onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                  activeTab === tab.id ? 'bg-[#C8622A] text-white' : 'text-[#8A9AB0] hover:text-white'
                }`}>
                {tab.label}
              </button>
            ))}
          </div>

          {/* Export icon button */}
          <button onClick={() => setActiveTab('export')}
            title="Export"
            className={`w-8 h-8 flex items-center justify-center rounded-lg border transition-colors ${
              activeTab === 'export'
                ? 'border-[#C8622A]/40 bg-[#C8622A]/10 text-[#C8622A]'
                : 'border-[#2a3d55] text-[#8A9AB0] hover:text-white'
            }`}>
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3M3 17V7a2 2 0 012-2h6l2 2h6a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>
            </svg>
          </button>

          {/* Sign out — shown for designer-only users who have no sidebar */}
          {featureDesignerOnly && !featureDrawingTool && (
            <button
              onClick={async () => { sessionStorage.removeItem('orgType'); await supabase.auth.signOut() }}
              className="w-8 h-8 flex items-center justify-center rounded-lg border border-[#2a3d55] text-[#8A9AB0] hover:text-white hover:border-[#C8622A]/40 transition-colors"
              title="Sign out">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"/>
              </svg>
            </button>
          )}

          {/* Symbol picker toggle */}
          {activeTab === 'canvas' && sheets.length > 0 && (
            <button onClick={() => setSidebarOpen(s => !s)}
              className={`w-8 h-8 flex items-center justify-center rounded-lg border transition-colors ${
                sidebarOpen
                  ? 'border-[#C8622A]/40 bg-[#C8622A]/10 text-[#C8622A]'
                  : 'border-[#2a3d55] text-[#8A9AB0] hover:text-white'
              }`}
              title="Toggle symbol picker">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h7"/>
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* ── Phone notice ── */}
      {showPhoneNotice && (
        <div className="px-4 py-2 bg-[#C8622A]/10 border-b border-[#C8622A]/30 text-xs text-[#e8a07a] flex items-center justify-between gap-3 flex-shrink-0">
          <span>The Designer works best on an iPad or computer. On a phone you can view drawings and make quick edits.</span>
          <button onClick={() => {
            setShowPhoneNotice(false)
            try { sessionStorage.setItem('designer_phone_notice', 'hidden') } catch { /* storage blocked */ }
          }} className="text-[#8A9AB0] hover:text-white flex-shrink-0" title="Dismiss">✕</button>
        </div>
      )}

      {/* ── Error banner ── */}
      {error && (
        <div className="px-4 py-2 bg-red-900/30 border-b border-red-800/40 text-xs text-red-400 flex items-center justify-between flex-shrink-0">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="underline ml-2">Dismiss</button>
        </div>
      )}

      {/* ── Sheet tabs ── */}
      <div className="flex items-center gap-1 px-3 py-1.5 border-b border-[#2a3d55] bg-[#0F1C2E] overflow-x-auto flex-shrink-0">
        {sheets.map((sheet, si) => (
          <SheetTab key={sheet.id} sheet={sheet}
            isActive={sheet.id === activeSheetId}
            onSelect={() => { setActiveSheetId(sheet.id); setSelectedPlacement(null) }}
            onRename={(name) => handleRenameSheet(sheet.id, name)}
            onDelete={() => handleDeleteSheet(sheet.id)}
            canMoveLeft={si > 0}
            canMoveRight={si < sheets.length - 1}
            onMoveLeft={() => handleReorderSheet(sheet.id, -1)}
            onMoveRight={() => handleReorderSheet(sheet.id, 1)} />
        ))}

        {/* Upload (works online and offline) */}
        <label className={`flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-dashed transition-colors whitespace-nowrap ${uploading ? 'opacity-40 pointer-events-none cursor-not-allowed border-[#2a3d55] text-[#8A9AB0]' : 'border-[#2a3d55] text-[#8A9AB0] hover:border-[#C8622A] hover:text-[#C8622A] cursor-pointer'}`}>
          {uploading
            ? <><svg className="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/></svg>Saving…</>
            : <><svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4"/></svg>{isOnline ? 'Upload Floor Plan' : 'Upload (saves offline)'}</>
          }
          <input type="file" accept=".pdf,.png,.jpg,.jpeg" className="hidden" onChange={handleUpload} disabled={uploading} />
        </label>

        {/* Pending sync badge */}
        {(pendingCount > 0 || isSyncing) && (
          <div className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border whitespace-nowrap ${isSyncing ? 'border-blue-500/40 text-blue-400 bg-blue-900/20' : 'border-yellow-500/40 text-yellow-400 bg-yellow-900/20'}`}>
            {isSyncing
              ? <><svg className="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/></svg>Syncing…</>
              : <>{pendingCount} pending sync</>
            }
          </div>
        )}

        {/* Blank canvas */}
        <button onClick={handleAddBlankSheet}
          className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-dashed border-[#2a3d55] text-[#8A9AB0] hover:border-[#C8622A] hover:text-[#C8622A] transition-colors whitespace-nowrap">
          <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/>
          </svg>
          Blank Canvas
        </button>

        {/* Site Map sheet */}
        <button onClick={handleAddSitemapSheet}
          className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-dashed border-[#2a3d55] text-[#8A9AB0] hover:border-[#C8622A] hover:text-[#C8622A] transition-colors whitespace-nowrap">
          🛰 Site Map
        </button>
      </div>

      {/* ── Main content area ── */}
      <div className="flex-1 overflow-hidden flex min-h-0">

        {/* Canvas tab */}
        {activeTab === 'canvas' && (
          <>
            {sheets.length === 0 ? (
              /* Empty state */
              <div className="flex-1 flex flex-col items-center justify-center gap-6 p-12 text-center">
                <div className="w-20 h-20 rounded-2xl bg-[#1a2d45] flex items-center justify-center">
                  <span className="text-4xl">📐</span>
                </div>
                <div>
                  <p className="text-white text-lg font-semibold">Start your floor plan</p>
                  <p className="text-[#8A9AB0] text-sm mt-2 max-w-sm">
                    Upload a PDF or image floor plan, or start with a blank canvas.
                  </p>
                </div>
                <div className="flex items-center gap-3 flex-wrap justify-center">
                  <label className="px-5 py-2.5 text-white text-sm font-semibold rounded-lg transition-colors bg-[#C8622A] hover:bg-[#b5571f] cursor-pointer">
                    📄 {isOnline ? 'Upload Floor Plan' : 'Upload (saves offline)'}
                    <input type="file" accept=".pdf,.png,.jpg,.jpeg" className="hidden" onChange={handleUpload} />
                  </label>
                  <button onClick={handleAddBlankSheet}
                    className="px-5 py-2.5 bg-[#1a2d45] text-white text-sm font-semibold rounded-lg border border-[#2a3d55] hover:border-[#C8622A] transition-colors">
                    🗒 Blank Canvas
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Symbol picker sidebar */}
                {sidebarOpen && (
                  <div className="w-60 border-r border-[#2a3d55] flex-shrink-0 overflow-y-auto min-h-0 h-full">
                    <SymbolPicker
                      selectedSymbol={selectedSymbol}
                      onSelect={(sym) => {
                        setSelectedSymbol(sym)
                        if (sym) setActiveTool(null)
                      }}
                      orgId={orgId}
                      allowedManufacturers={allowedManufacturers}
                      enabledIndustries={enabledIndustries}
                      activeTool={activeTool}
                      onToolSelect={(tool) => {
                        setActiveTool(tool)
                        if (tool) {
                          setSelectedSymbol(null)
                          setSelectedPlacement(null)
                          setSelectedCable(null)
                          setSelectedPathway(null)
                        }
                      }}
                    />
                  </div>
                )}

                {/* Canvas + right panel */}
                <div className="flex-1 flex overflow-hidden min-w-0">
                  {/* Drawing canvas */}
                  <div className="flex-1 overflow-hidden min-w-0">
                    {activeSheet && (
                      <DrawingSheet
                        key={activeSheet.id}
                        sheet={activeSheet}
                        orgId={orgId}
                        isOnline={isOnline}
                        selectedSymbol={selectedSymbol}
                        onPlacementChange={() => {}}
                        onPlacementsChange={setSheetPlacements}
                        onPlacementSelect={(p) => { setSelectedPlacement(p); setSelectedCable(null) }}
                        onPlacementUpdate={setSelectedPlacement}
                        updatedPlacement={selectedPlacement}
                        openPlacementId={selectedPlacement?.id ?? null}
                        activeTool={activeTool}
                        onToolSelect={(tool) => setActiveTool(tool)}
                        onCableSelect={(c) => { setSelectedCable(c); setSelectedPlacement(null); setEditingCableId(null); setSelectedPathway(null) }}
                        editingCableId={editingCableId}
                        onEditingCableDone={() => setEditingCableId(null)}
                        updatedCable={updatedCable}
                        deletedCableId={deletedCableId}
                        onPathwaySelect={(p) => { setSelectedPathway(p); setSelectedPlacement(null); setSelectedCable(null) }}
                        deletedPathwayId={deletedPathwayId}
                        copiedPlacement={copiedPlacement}
                        onCopyPlacement={(p) => setCopiedPlacement(p)}
                        onStageReady={(stage) => { stageRefs.current[activeSheetId] = stage }}
                        allSheetIds={sheets.map(s => s.id)}
                        showLabels={showLabels}
                        placementsRefreshKey={placementsRefreshKey}
                        onToggleLabels={(val) => {
                          setShowLabels(val)
                          localStorage.setItem('designer_show_labels', val)
                        }}
                        rooms={rooms}
                        onRoomClick={(room) => { setSelectedRoom(room); setSelectedPlacement(null); setSelectedCable(null) }}
                        onRoomPlace={(pos) => { setPlaceRoomModal(pos); setNewRoomForm({ name: '', room_type: pos.room_type || 'mdf' }) }}
                        onRoomMove={async (id, x, y) => {
                          await supabase.from('rooms').update({ x, y }).eq('id', id)
                          setRooms(prev => prev.map(r => r.id === id ? { ...r, x, y } : r))
                        }}
                        onSheetUpdate={handleSheetUpdate}
                        onRenumber={() => setShowRenumber(true)}
                      />
                    )}
                  </div>

                  {/* Right panel — selected placement, cable, or pathway */}

                  {(selectedPlacement || selectedCable || selectedPathway) && (
                    <div className="w-64 border-l border-[#2a3d55] flex-shrink-0 overflow-y-auto bg-[#0F1C2E]">
                      {selectedPlacement && (
                        <PlacementPanel
                          placement={selectedPlacement}
                          onClose={() => setSelectedPlacement(null)}
                          onUpdate={(updated) => setSelectedPlacement(updated)}
                          onSaved={() => { setBomRefreshKey(k => k + 1); setPlacementsRefreshKey(k => k + 1) }}
                          sheets={sheets}
                          currentSheetId={activeSheetId}
                          proposalId={proposalId}
                          allSheetIds={sheets.map(s => s.id)}
                          laborEnabled={laborEnabled}
                          laborDefaults={laborDefaults}
                          sheetPlacements={sheetPlacements}
                        />
                      )}
                      {selectedCable && (
                        <CablePanel
                          cable={selectedCable}
                          onClose={() => setSelectedCable(null)}
                          onUpdate={(updated) => { setSelectedCable(updated); setUpdatedCable(updated) }}
                          onEditPoints={() => {
                            setEditingCableId(selectedCable?.id)
                            setSelectedCable(null)
                          }}
                          onDelete={() => {
                            setDeletedCableId(selectedCable?.id)
                            setSelectedCable(null)
                          }}
                        />
                      )}
                      {selectedPathway && (
                        <PathwayPanel
                          pathway={selectedPathway}
                          onClose={() => setSelectedPathway(null)}
                          onUpdate={(updated) => setSelectedPathway(updated)}
                          onDelete={() => {
                            setDeletedPathwayId(selectedPathway?.id)
                            setSelectedPathway(null)
                          }}
                        />
                      )}
                    </div>
                  )}
                  </div>
              </>
            )}
          </>
        )}

        {/* Room rack builder modal — opens when a room marker is clicked on canvas */}
        {selectedRoom && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center"
            style={{ background: 'rgba(0,0,0,0.7)' }}
            onClick={() => setSelectedRoom(null)}
          >
            <div
              className="flex flex-col rounded-2xl shadow-2xl overflow-hidden"
              style={{ width: '88vw', height: '88vh', background: '#080e18', border: '1px solid #1e3048' }}
              onClick={e => e.stopPropagation()}
            >
              {/* Modal header */}
              <div className="flex items-center justify-between px-5 py-3 border-b flex-shrink-0" style={{ borderColor: '#162030' }}>
                <div className="flex items-center gap-3 min-w-0">
                  {(() => {
                    const COLORS = { mdf: '#C8622A', idf: '#3b82f6', headend: '#10b981', electrical: '#f59e0b', server: '#a855f7', closet: '#06b6d4', av: '#8b5cf6', other: '#64748b' }
                    const LABELS = { mdf: 'MDF', idf: 'IDF', headend: 'Headend', electrical: 'Electrical', server: 'Server Room', closet: 'Wiring Closet', av: 'AV Room', other: 'Other' }
                    const col = COLORS[selectedRoom.room_type] || '#64748b'
                    return <span className="text-xs font-bold px-2.5 py-1 rounded-lg flex-shrink-0" style={{ background: col + '22', color: col }}>{LABELS[selectedRoom.room_type] || selectedRoom.room_type}</span>
                  })()}
                  {/* Inline name editor */}
                  <input
                    key={selectedRoom.id}
                    defaultValue={selectedRoom.name}
                    className="bg-transparent text-white font-bold text-base focus:outline-none border-b border-transparent focus:border-[#C8622A] transition-colors min-w-0 truncate"
                    style={{ maxWidth: 220 }}
                    onBlur={async e => {
                      const name = e.target.value.trim()
                      if (!name || name === selectedRoom.name) return
                      await supabase.from('rooms').update({ name }).eq('id', selectedRoom.id)
                      setRooms(prev => prev.map(r => r.id === selectedRoom.id ? { ...r, name } : r))
                      setSelectedRoom(prev => ({ ...prev, name }))
                    }}
                    onKeyDown={e => { if (e.key === 'Enter') e.target.blur() }}
                  />
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  {/* Size control */}
                  <div className="flex items-center gap-1 px-2 py-1 rounded-lg" style={{ background: '#162030' }}>
                    <span className="text-[10px] text-[#4a6080] mr-1">Size</span>
                    <button
                      onClick={async () => {
                        const next = Math.max(0.5, Math.round(((selectedRoom.label_scale || 1) - 0.25) * 100) / 100)
                        await supabase.from('rooms').update({ label_scale: next }).eq('id', selectedRoom.id)
                        setRooms(prev => prev.map(r => r.id === selectedRoom.id ? { ...r, label_scale: next } : r))
                        setSelectedRoom(prev => ({ ...prev, label_scale: next }))
                      }}
                      className="w-6 h-6 flex items-center justify-center rounded text-sm font-bold transition-colors hover:text-white"
                      style={{ color: '#4a6080' }}
                    >−</button>
                    <span className="text-xs text-white font-semibold w-8 text-center" style={{ fontVariantNumeric: 'tabular-nums' }}>
                      {((selectedRoom.label_scale || 1) * 100).toFixed(0)}%
                    </span>
                    <button
                      onClick={async () => {
                        const next = Math.min(4, Math.round(((selectedRoom.label_scale || 1) + 0.25) * 100) / 100)
                        await supabase.from('rooms').update({ label_scale: next }).eq('id', selectedRoom.id)
                        setRooms(prev => prev.map(r => r.id === selectedRoom.id ? { ...r, label_scale: next } : r))
                        setSelectedRoom(prev => ({ ...prev, label_scale: next }))
                      }}
                      className="w-6 h-6 flex items-center justify-center rounded text-sm font-bold transition-colors hover:text-white"
                      style={{ color: '#4a6080' }}
                    >+</button>
                  </div>
                  <button
                    onClick={async () => {
                      if (!window.confirm(`Delete "${selectedRoom.name}" and all its racks?`)) return
                      await supabase.from('rooms').delete().eq('id', selectedRoom.id)
                      setRooms(prev => prev.filter(r => r.id !== selectedRoom.id))
                      setSelectedRoom(null)
                    }}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors hover:bg-red-900/20 hover:text-red-400"
                    style={{ color: '#4a6080', background: '#162030' }}
                    title="Delete this room"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/>
                    </svg>
                    Delete Room
                  </button>
                  <button
                    onClick={() => setSelectedRoom(null)}
                    className="w-7 h-7 flex items-center justify-center rounded-lg transition-colors hover:text-white text-xs"
                    style={{ color: '#4a6080', background: '#162030' }}
                  >✕</button>
                </div>
              </div>
              {/* RackBuilder fills remaining space */}
              <div className="flex-1 overflow-hidden">
                <RackBuilder
                  proposalId={proposalId}
                  orgId={orgId}
                  lockedRoomId={selectedRoom.id}
                  sheetPlacements={sheetPlacements}
                />
              </div>
            </div>
          </div>
        )}

        {/* Renumber devices */}
        {showRenumber && (
          <RenumberModal
            sheets={sheets}
            selectedPlacementId={selectedPlacement?.id && !String(selectedPlacement.id).startsWith('PEND_') ? selectedPlacement.id : null}
            onClose={() => setShowRenumber(false)}
            onApplied={(changes) => {
              setLastRenumber(changes)
              const mine = selectedPlacement && changes.find(c => c.id === selectedPlacement.id)
              if (mine) setSelectedPlacement(p => ({ ...p, device_address: mine.to }))
              setPlacementsRefreshKey(k => k + 1)
              setBomRefreshKey(k => k + 1)
            }}
          />
        )}
        {lastRenumber && (
          <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 bg-[#1a2d45] border border-[#2a3d55] rounded-xl px-4 py-2.5 shadow-lg text-sm">
            <span className="text-white">Renumbered {lastRenumber.length} device{lastRenumber.length === 1 ? '' : 's'}</span>
            <button disabled={undoingRenumber} onClick={async () => {
              setUndoingRenumber(true)
              const failed = await applyLabels(lastRenumber.map(c => ({ id: c.id, to: c.from })))
              setUndoingRenumber(false)
              if (failed) { setError(`${failed} devices couldn't be changed back. Try Undo again.`); return }
              const mine = selectedPlacement && lastRenumber.find(c => c.id === selectedPlacement.id)
              if (mine) setSelectedPlacement(p => ({ ...p, device_address: mine.from }))
              setLastRenumber(null)
              setPlacementsRefreshKey(k => k + 1)
              setBomRefreshKey(k => k + 1)
            }} className="text-[#C8622A] font-semibold hover:underline disabled:opacity-50">
              {undoingRenumber ? 'Undoing…' : 'Undo'}
            </button>
            <button onClick={() => setLastRenumber(null)} className="text-[#8A9AB0] hover:text-white" title="Dismiss">✕</button>
          </div>
        )}

        {/* Place-room modal */}
        {placeRoomModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.6)' }}
            onClick={() => setPlaceRoomModal(null)}>
            <div className="rounded-2xl p-5 w-80 shadow-2xl space-y-3"
              style={{ background: '#0d1927', border: '1px solid #1e3048' }}
              onClick={e => e.stopPropagation()}>
              <p className="text-white font-bold text-sm">Name this room</p>
              <input
                autoFocus
                placeholder="Room name (e.g. MDF, IDF-1, Headend)"
                value={newRoomForm.name}
                onChange={e => setNewRoomForm(p => ({ ...p, name: e.target.value }))}
                onKeyDown={async e => {
                  if (e.key !== 'Enter' || !newRoomForm.name.trim()) return
                  const { data } = await supabase.from('rooms').insert([{
                    proposal_id: proposalId, org_id: orgId,
                    name: newRoomForm.name.trim(), room_type: newRoomForm.room_type,
                    drawing_sheet_id: placeRoomModal.drawing_sheet_id,
                    x: placeRoomModal.x, y: placeRoomModal.y, sort_order: rooms.length,
                  }]).select().single()
                  if (data) { setRooms(prev => [...prev, data]); setActiveTool(null) }
                  setPlaceRoomModal(null)
                }}
                className="w-full text-sm rounded-xl px-4 py-2.5 focus:outline-none"
                style={{ background: '#0a1220', border: '1px solid #1e3048', color: '#fff' }}
              />
              <select
                value={newRoomForm.room_type}
                onChange={e => setNewRoomForm(p => ({ ...p, room_type: e.target.value }))}
                className="w-full text-sm rounded-xl px-4 py-2.5 focus:outline-none"
                style={{ background: '#0a1220', border: '1px solid #1e3048', color: '#8A9AB0' }}
              >
                {[
                  { value: 'mdf', label: 'MDF' },
                  { value: 'idf', label: 'IDF' },
                  { value: 'headend', label: 'Headend' },
                  { value: 'electrical', label: 'Electrical Room' },
                  { value: 'server', label: 'Server Room' },
                  { value: 'closet', label: 'Wiring Closet' },
                  { value: 'av', label: 'AV Rack Room' },
                  { value: 'other', label: 'Other' },
                ].map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
              <div className="flex gap-2">
                <button onClick={() => setPlaceRoomModal(null)} className="flex-1 py-2 text-xs rounded-lg transition-colors" style={{ background: '#162030', color: '#8A9AB0' }}>Cancel</button>
                <button
                  disabled={!newRoomForm.name.trim()}
                  onClick={async () => {
                    const { data } = await supabase.from('rooms').insert([{
                      proposal_id: proposalId, org_id: orgId,
                      name: newRoomForm.name.trim(), room_type: newRoomForm.room_type,
                      drawing_sheet_id: placeRoomModal.drawing_sheet_id,
                      x: placeRoomModal.x, y: placeRoomModal.y, sort_order: rooms.length,
                    }]).select().single()
                    if (data) { setRooms(prev => [...prev, data]); setActiveTool(null) }
                    setPlaceRoomModal(null)
                  }}
                  className="flex-1 py-2 text-xs font-bold rounded-lg transition-colors disabled:opacity-40"
                  style={{ background: '#C8622A', color: '#fff' }}
                >Place Room</button>
              </div>
            </div>
          </div>
        )}

        {/* Rooms & Racks tab */}
        {activeTab === 'racks' && (
          <div className="flex-1 overflow-hidden">
            <RackBuilder proposalId={proposalId} orgId={orgId} />
          </div>
        )}

        {/* Single Line Diagram tab */}
        {activeTab === 'sld' && (
          <SLDTab proposalId={proposalId} orgId={orgId} />
        )}

        {/* Site Notes tab (internal) */}
        {activeTab === 'notes' && (
          <div className="flex-1 overflow-auto p-4">
            <div className="max-w-3xl mx-auto">
              {isOnline
                ? <SiteNotes proposalId={proposalId} />
                : <p className="text-[#8A9AB0] text-sm">Site Notes need a connection. Reconnect to view or add notes.</p>}
            </div>
          </div>
        )}

        {/* BOM & Summary tab */}
        {activeTab === 'bom' && (
          <div className="flex-1 overflow-auto">

            {/* Drawing Analysis Section */}
            <div className="border-b border-[#2a3d55]">
              <div className="flex items-center justify-between px-4 py-2.5 bg-[#1a2d45]">
                <p className="text-[#C8622A] text-xs font-semibold uppercase tracking-wide">Drawing Analysis</p>
                <button onClick={() => setShowDrawingModal(true)}
                  className="flex items-center gap-1.5 text-xs font-medium px-3 py-1 rounded-lg bg-[#0F1C2E] border border-[#2a3d55] text-[#8A9AB0] hover:text-white hover:border-[#C8622A]/40 transition-colors">
                  <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4"/>
                  </svg>
                  {drawingAnalysis ? 'Re-analyze' : 'Analyze Drawing'}
                </button>
              </div>

              {!drawingAnalysis ? (
                <div className="px-4 py-6 text-center">
                  <p className="text-sm text-white font-medium mb-1">No drawing analyzed yet</p>
                  <p className="text-xs text-[#8A9AB0]">Upload a floor plan and AI will count devices to guide your placement.</p>
                </div>
              ) : (
                <div className="px-4 py-3 space-y-1">
                  <p className="text-[#8A9AB0] text-xs mb-2">
                    From <span className="text-white">{drawingAnalysis.fileName}</span> · {new Date(drawingAnalysis.analyzedAt).toLocaleDateString()}
                  </p>
                  {(() => {
                    const grouped = drawingAnalysis.items.reduce((acc, item) => {
                      const key = item.category || 'Other'
                      if (!acc[key]) acc[key] = { count: 0, items: [] }
                      acc[key].count += item.quantity
                      acc[key].items.push(item)
                      return acc
                    }, {})
                    return Object.entries(grouped).map(([category, { count, items }]) => (
                      <div key={category} className="bg-[#0F1C2E] rounded-lg p-3">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-white text-xs font-semibold">{category}</span>
                          <span className="text-[#C8622A] text-xs font-bold">{count} found</span>
                        </div>
                        <div className="space-y-0.5">
                          {items.map((item, i) => (
                            <div key={i} className="flex items-start justify-between gap-2">
                              <span className="text-[#8A9AB0] text-xs">{item.item_name}</span>
                              <span className="text-[#8A9AB0] text-xs flex-shrink-0">× {item.quantity}</span>
                            </div>
                          ))}
                        </div>
                        {items.some(i => i.notes) && (
                          <p className="text-[#4a5a6a] text-xs mt-1.5 italic">{items.find(i => i.notes)?.notes}</p>
                        )}
                      </div>
                    ))
                  })()}
                </div>
              )}
            </div>

            <DrawingBOMPreview
              proposalId={proposalId}
              orgId={orgId}
              sheets={sheets}
              refreshKey={bomRefreshKey}
            />
          </div>
        )}

        {/* Export tab */}
        {activeTab === 'export' && (
          <div className="flex-1 overflow-auto">
            <DrawingExport
              proposalId={proposalId}
              orgId={orgId}
              sheets={sheets}
              proposal={proposal}
              stageRefs={stageRefs}
              onNotesSheetAdded={handleNotesSheetAdded}
            />
          </div>
        )}
      </div>

      {/* ── Footer — approve button ── */}
      {sheets.length > 0 && (
        <div className="flex items-center justify-between px-4 py-2.5 border-t border-[#2a3d55] bg-[#1a2d45] flex-shrink-0">
          <div className="text-xs text-[#8A9AB0]">
            {anyDraft
              ? `${sheets.filter(s => s.status === 'draft').length} sheet(s) pending approval`
              : 'All sheets approved'}
          </div>
          {designerOnly ? (
            <div className="flex items-center gap-3">
              <div className="text-right">
                <p className="text-xs text-[#8A9AB0] leading-tight">
                  <span className="font-semibold text-[#C8622A]">Upgrade to ForgePt Full Suite</span> to approve drawings,
                </p>
                <p className="text-xs text-[#8A9AB0] leading-tight">generate proposals, and push your BOM automatically.</p>
              </div>
              <a href="mailto:hello@goforgept.com?subject=Upgrade%20to%20Full%20Suite"
                className="whitespace-nowrap px-4 py-1.5 text-sm font-semibold rounded-lg bg-[#C8622A] text-white hover:bg-[#b5571f] transition-colors">
                Contact Us
              </a>
            </div>
          ) : (
            <button onClick={handleApprove} disabled={approving || sheets.length === 0}
              className={`px-4 py-1.5 text-sm font-semibold rounded-lg transition-colors ${
                approving || sheets.length === 0
                  ? 'bg-[#2a3d55] text-[#8A9AB0] cursor-not-allowed'
                  : 'bg-[#C8622A] text-white hover:bg-[#b5571f]'
              }`}>
              {approving ? 'Pushing to BOM...' : allApproved ? 'Re-approve & Sync BOM' : 'Approve & Push to BOM'}
            </button>
          )}
        </div>
      )}

      {/* ── Revision choice modal ── */}
      {showRevisionModal && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
          <div className="bg-[#1a2d45] border border-[#2a3d55] rounded-2xl w-full max-w-md shadow-2xl p-6">
            <h2 className="text-white font-bold text-lg mb-1">This design was already approved</h2>
            <p className="text-[#8A9AB0] text-sm mb-6">
              Would you like to create a new revision of this proposal, or update the BOM on the current one?
            </p>
            <div className="space-y-3 mb-6">
              <button
                onClick={createRevision}
                disabled={creatingRevision}
                className="w-full flex items-start gap-3 px-4 py-3.5 bg-blue-900/20 border border-blue-500/30 rounded-xl text-left hover:bg-blue-900/30 transition-colors disabled:opacity-50"
              >
                <div className="w-8 h-8 rounded-lg bg-blue-500/20 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <svg className="w-4 h-4 text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"/>
                  </svg>
                </div>
                <div>
                  <p className="text-blue-400 font-semibold text-sm">{creatingRevision ? 'Creating revision...' : 'Create New Revision'}</p>
                  <p className="text-[#8A9AB0] text-xs mt-0.5">Duplicates the proposal with a new revision number. Floor plans copy over, placements start fresh. Original is preserved.</p>
                </div>
              </button>
              <button
                onClick={() => { setShowRevisionModal(false); handleApprove(true) }}
                className="w-full flex items-start gap-3 px-4 py-3.5 bg-[#0F1C2E] border border-[#2a3d55] rounded-xl text-left hover:border-[#C8622A]/40 transition-colors"
              >
                <div className="w-8 h-8 rounded-lg bg-[#C8622A]/10 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <svg className="w-4 h-4 text-[#C8622A]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/>
                  </svg>
                </div>
                <div>
                  <p className="text-white font-semibold text-sm">Update Current BOM</p>
                  <p className="text-[#8A9AB0] text-xs mt-0.5">Replaces the existing drawing-sourced BOM items on this proposal. No new revision created.</p>
                </div>
              </button>
            </div>
            <button onClick={() => setShowRevisionModal(false)} className="w-full text-center text-[#8A9AB0] hover:text-white text-sm transition-colors">
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* ── Pre-approval BOM Review Modal ── */}
      {/* Drawing Reader Modal */}
      {showDrawingModal && (
        <DrawingReaderModal
          drawingFile={drawingFile}
          setDrawingFile={setDrawingFile}
          drawingInstructions={drawingInstructions}
          setDrawingInstructions={setDrawingInstructions}
          drawingPreview={drawingPreview}
          setDrawingPreview={setDrawingPreview}
          analyzingDrawing={analyzingDrawing}
          onAnalyze={analyzeDrawing}
          onApply={applyDrawingAnalysis}
          applyLabel={drawingPreview.length > 0 ? `Save Analysis (${drawingPreview.length} device types) →` : undefined}
          onClose={() => { setShowDrawingModal(false); setDrawingFile(null); setDrawingInstructions(''); setDrawingPreview([]) }}
        />
      )}

      {showApproveModal && approveData && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
          <div className="bg-[#1a2d45] border border-[#2a3d55] rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl">

            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#2a3d55] flex-shrink-0">
              <div>
                <h2 className="text-white font-bold text-lg">Review Before Approving</h2>
                <p className="text-[#8A9AB0] text-xs mt-0.5">
                  This will push to the proposal BOM and replace any previously drawing-sourced items
                </p>
              </div>
              <button onClick={() => setShowApproveModal(false)} className="text-[#8A9AB0] hover:text-white transition-colors">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12"/>
                </svg>
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-5">

              {/* Generic warning */}
              {approveData.hasGenerics && (
                <div className="flex items-start gap-3 bg-yellow-900/20 border border-yellow-800/40 rounded-xl p-4">
                  <svg className="w-4 h-4 text-yellow-400 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/>
                  </svg>
                  <div>
                    <p className="text-yellow-400 text-sm font-semibold">Generic devices detected</p>
                    <p className="text-yellow-400/70 text-xs mt-0.5">
                      Some devices are still using generic symbols. You can still approve — they'll appear as unpriced items in the BOM. Fill in real part numbers for accurate pricing.
                    </p>
                  </div>
                </div>
              )}

              {/* Devices */}
              <div>
                <p className="text-[#C8622A] text-xs font-semibold uppercase tracking-wide mb-2">
                  Devices & Equipment ({approveData.devices.reduce((s, d) => s + d.qty, 0)} total)
                </p>
                <div className="bg-[#0F1C2E] rounded-xl overflow-hidden border border-[#2a3d55]">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#2a3d55]">
                        <th className="text-left px-4 py-2 font-medium text-[#8A9AB0]">Part Number</th>
                        <th className="text-left px-4 py-2 font-medium text-[#8A9AB0]">Name</th>
                        <th className="text-left px-4 py-2 font-medium text-[#8A9AB0]">Manufacturer</th>
                        <th className="text-left px-4 py-2 font-medium text-[#8A9AB0]">Category</th>
                        <th className="text-center px-4 py-2 font-medium text-[#8A9AB0]">Qty</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2a3d55]/50">
                      {approveData.devices.map((d, i) => (
                        <tr key={i} className={d.is_generic ? 'bg-yellow-900/10' : ''}>
                          <td className="px-4 py-2 font-mono text-[#C8622A]">{d.part_number}</td>
                          <td className="px-4 py-2 text-white">{d.name}</td>
                          <td className="px-4 py-2 text-[#8A9AB0]">{d.manufacturer}</td>
                          <td className="px-4 py-2">
                            <span className="px-2 py-0.5 rounded-full bg-[#2a3d55] text-[#8A9AB0]">{d.category}</span>
                          </td>
                          <td className="px-4 py-2 text-center text-white font-semibold">{d.qty}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Cable summary */}
              {approveData.cables.length > 0 && (
                <div>
                  <p className="text-[#C8622A] text-xs font-semibold uppercase tracking-wide mb-2">Cable Summary</p>
                  <div className="bg-[#0F1C2E] rounded-xl border border-[#2a3d55] divide-y divide-[#2a3d55]/50">
                    {approveData.cables.map(([type, footage]) => (
                      <div key={type} className="flex items-center justify-between px-4 py-2 text-xs">
                        <span className="text-white">{type}</span>
                        <span className="text-[#C8622A] font-bold font-mono">{Math.round(footage)}ft</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Summary stats */}
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-[#0F1C2E] rounded-xl p-3 border border-[#2a3d55] text-center">
                  <p className="text-[#C8622A] text-xl font-bold">{sheets.length}</p>
                  <p className="text-[#8A9AB0] text-xs">Sheets</p>
                </div>
                <div className="bg-[#0F1C2E] rounded-xl p-3 border border-[#2a3d55] text-center">
                  <p className="text-[#C8622A] text-xl font-bold">{approveData.devices.reduce((s, d) => s + d.qty, 0)}</p>
                  <p className="text-[#8A9AB0] text-xs">Devices</p>
                </div>
                <div className="bg-[#0F1C2E] rounded-xl p-3 border border-[#2a3d55] text-center">
                  <p className="text-[#C8622A] text-xl font-bold">{Math.round(approveData.cables.reduce((s, [, f]) => s + f, 0))}ft</p>
                  <p className="text-[#8A9AB0] text-xs">Total Cable</p>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between px-6 py-4 border-t border-[#2a3d55] flex-shrink-0">
              <button onClick={() => setShowApproveModal(false)}
                className="px-4 py-2 text-sm text-[#8A9AB0] hover:text-white transition-colors">
                Cancel — keep editing
              </button>
              <button onClick={handleApproveConfirm} disabled={approving}
                className={`flex items-center gap-2 px-6 py-2.5 text-sm font-semibold rounded-lg transition-colors ${
                  approving ? 'bg-[#2a3d55] text-[#8A9AB0] cursor-not-allowed' : 'bg-[#C8622A] text-white hover:bg-[#b5571f]'
                }`}>
                {approving ? (
                  <>
                    <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
                    </svg>
                    Pushing to BOM...
                  </>
                ) : (
                  <>
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7"/>
                    </svg>
                    Confirm & Push to BOM
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}


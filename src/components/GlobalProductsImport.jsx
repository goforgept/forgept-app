import { useState, useRef, useCallback } from 'react'
import * as XLSX from 'xlsx'
import { nativeDownload } from '../nativeDownload'
import { supabase } from '../supabase'

// ─── Element type → ForgePt category mapping ──────────────────────────────────
const ELEMENT_TYPE_MAP = {
  'Fixed Camera Element Profile Template':   { industry: 'security', defaultCategory: 'Dome Camera' },
  'PTZ Camera Element Profile Template':     { industry: 'security', defaultCategory: 'PTZ Camera' },
  'Dome Camera Element Profile Template':    { industry: 'security', defaultCategory: 'Dome Camera' },
  'Bullet Camera Element Profile Template':  { industry: 'security', defaultCategory: 'Bullet Camera' },
  'Multi Sensor Camera Element Profile Template': { industry: 'security', defaultCategory: 'Multi Sensor Camera', preserveCategory: true },
  'Multi-Lens Camera Element Profile Template':   { industry: 'security', defaultCategory: 'Multi Sensor Camera', preserveCategory: true },
  'Access Reader Element Profile Template':             { industry: 'security', defaultCategory: 'Access Reader' },
  'Access Control Element Profile Template':            { industry: 'security', defaultCategory: 'Access Control Door' },
  'Access Control Enclosure Element Profile Template':  { industry: 'security', defaultCategory: 'Access Control Enclosure' },
  'Controller Element Profile Template':                { industry: 'security', defaultCategory: 'Controller' },
  'Video Intercom Element Profile Template': { industry: 'security', defaultCategory: 'Intercom' },
  'Intercom Element Profile Template':       { industry: 'security', defaultCategory: 'Intercom' },
  'Motion Sensor Element Profile Template':  { industry: 'security', defaultCategory: 'Motion Sensor' },
  'Vape Sensor Element Profile Template':    { industry: 'security', defaultCategory: 'Sensor' },
  'Sensor Element Profile Template':         { industry: 'security', defaultCategory: 'Sensor' },
  'NVR Element Profile Template':            { industry: 'security', defaultCategory: 'NVR' },
  'Speaker Element Profile Template':        { industry: 'av',       defaultCategory: 'Ceiling Speaker' },
  'Display Element Profile Template':        { industry: 'av',       defaultCategory: 'Display' },
  'Switch Element Profile Template':         { industry: 'low_voltage', defaultCategory: 'Network' },
  'Wireless Lock Element Profile Template':  { industry: 'security', defaultCategory: 'Wireless Lock' },
  // Intrusion detection
  'PIR Detector Element Profile Template':          { industry: 'security', defaultCategory: 'PIR Detector' },
  'PIR Sensor Element Profile Template':            { industry: 'security', defaultCategory: 'PIR Detector' },
  'Dual Tech Detector Element Profile Template':    { industry: 'security', defaultCategory: 'Dual Tech Detector' },
  'Door Contact Element Profile Template':          { industry: 'security', defaultCategory: 'Door Contact' },
  'Glass Break Element Profile Template':           { industry: 'security', defaultCategory: 'Glass Break' },
  'Glass Break Detector Element Profile Template':  { industry: 'security', defaultCategory: 'Glass Break' },
  'Alarm Panel Element Profile Template':           { industry: 'security', defaultCategory: 'Alarm Panel' },
  'Alarm Keypad Element Profile Template':          { industry: 'security', defaultCategory: 'Alarm Keypad' },
  'Keypad Element Profile Template':                { industry: 'security', defaultCategory: 'Alarm Keypad' },
  'Interior Siren Element Profile Template':        { industry: 'security', defaultCategory: 'Interior Siren' },
  'Exterior Siren Element Profile Template':        { industry: 'security', defaultCategory: 'Exterior Siren' },
  'Siren Element Profile Template':                 { industry: 'security', defaultCategory: 'Interior Siren' },
  'Panic Button Element Profile Template':          { industry: 'security', defaultCategory: 'Panic Button' },
  'Shock Sensor Element Profile Template':          { industry: 'security', defaultCategory: 'Shock Sensor' },
  'Door Operator Element Profile Template':         { industry: 'security', defaultCategory: 'Door Operator' },
  'Automatic Door Element Profile Template':        { industry: 'security', defaultCategory: 'Door Operator' },
  'Door Opener Element Profile Template':           { industry: 'security', defaultCategory: 'Door Operator' },
  // Fire Alarm
  'Smoke Detector Element Profile Template':        { industry: 'fire_alarm', defaultCategory: 'Smoke Detector' },
  'Heat Detector Element Profile Template':         { industry: 'fire_alarm', defaultCategory: 'Heat Detector' },
  'Duct Detector Element Profile Template':         { industry: 'fire_alarm', defaultCategory: 'Smoke Detector' },
  'Horn Strobe Element Profile Template':           { industry: 'fire_alarm', defaultCategory: 'Horn Strobe' },
  'Strobe Element Profile Template':                { industry: 'fire_alarm', defaultCategory: 'Horn Strobe' },
  'Pull Station Element Profile Template':          { industry: 'fire_alarm', defaultCategory: 'Pull Station' },
  'Manual Pull Station Element Profile Template':   { industry: 'fire_alarm', defaultCategory: 'Pull Station' },
  'FACP Element Profile Template':                  { industry: 'fire_alarm', defaultCategory: 'FACP' },
  'Fire Alarm Control Panel Element Profile Template': { industry: 'fire_alarm', defaultCategory: 'FACP' },
  'Fire Alarm Panel Element Profile Template':      { industry: 'fire_alarm', defaultCategory: 'FACP' },
  'Notification Appliance Element Profile Template': { industry: 'fire_alarm', defaultCategory: 'Horn Strobe' },
  'Horn Element Profile Template':                   { industry: 'fire_alarm', defaultCategory: 'Horn' },
  'Bell Element Profile Template':                   { industry: 'fire_alarm', defaultCategory: 'Bell' },
  'CO Detector Element Profile Template':            { industry: 'fire_alarm', defaultCategory: 'CO Detector' },
  'Carbon Monoxide Detector Element Profile Template': { industry: 'fire_alarm', defaultCategory: 'CO Detector' },
  'Beam Detector Element Profile Template':          { industry: 'fire_alarm', defaultCategory: 'Beam Detector' },
  'Annunciator Element Profile Template':            { industry: 'fire_alarm', defaultCategory: 'Annunciator' },
  'Monitor Module Element Profile Template':         { industry: 'fire_alarm', defaultCategory: 'Monitor Module' },
  'Control Module Element Profile Template':         { industry: 'fire_alarm', defaultCategory: 'Control Module' },
  'Door Holder Element Profile Template':            { industry: 'fire_alarm', defaultCategory: 'Door Holder' },
  'Air Sampling Element Profile Template':           { industry: 'fire_alarm', defaultCategory: 'Air Sampling' },
  'Suppression Panel Element Profile Template':      { industry: 'fire_alarm', defaultCategory: 'Suppression Panel' },
  // New security video types
  'Turret Camera Element Profile Template':          { industry: 'security', defaultCategory: 'Turret Camera' },
  'Video Encoder Element Profile Template':          { industry: 'security', defaultCategory: 'Video Encoder' },
  'Cabinet System Element Profile Template':         { industry: 'security', defaultCategory: 'Cabinet System' },
  'Cabinet Solar System Element Profile Template':   { industry: 'security', defaultCategory: 'Cabinet Solar System' },
  // IR Illuminator
  'IR Illuminator Element Profile Template':        { industry: 'security', defaultCategory: 'IR Illuminator' },
  'Infrared Illuminator Element Profile Template':  { industry: 'security', defaultCategory: 'IR Illuminator' },
  'Illuminator Element Profile Template':           { industry: 'security', defaultCategory: 'IR Illuminator' },
  // ACS Expansion
  'ACS Expansion Module Element Profile Template':  { industry: 'security', defaultCategory: 'Controller' },
  // Server / workstation types
  'Server Element Profile Template':       { industry: 'security', defaultCategory: 'NVR' },
  'Workstation Element Profile Template':  { industry: 'security', defaultCategory: 'Workstation' },
  'Thin Client Element Profile Template':  { industry: 'security', defaultCategory: 'Thin Client' },
  'Thick Client Element Profile Template': { industry: 'security', defaultCategory: 'Thick Client' },
  'Badging Station Element Profile Template': { industry: 'security', defaultCategory: 'Badging Station' },
}

// Camera style → category override
const STYLE_CATEGORY_MAP = {
  'Bullet':  'Bullet Camera',
  'Dome':    'Dome Camera',
  'Wedge':   'Dome Camera',
  'PTZ':     'PTZ Camera',
  'Turret':  'Turret Camera',
  'Box':     'Bullet Camera',
  'Covert':  'Dome Camera',
  'Fisheye':       'Fisheye Camera',
  'Multi-Sensor':        'Multi Sensor Camera',
  'Multi Sensor':        'Multi Sensor Camera',
  'Multi-image sensor':  'Multi Sensor Camera',
  'Multi-Image Sensor':  'Multi Sensor Camera',
  'Panoramic':           'Multi Sensor Camera',
  'Other':   'Dome Camera',
}

// ─── Parse System Surveyor Excel ──────────────────────────────────────────────
async function parseSystemSurveyorFile(file) {
  const ExcelJS   = (await import('exceljs')).default
  const buffer    = await file.arrayBuffer()
  const workbook  = new ExcelJS.Workbook()
  await workbook.xlsx.load(buffer)
  const ws        = workbook.worksheets[0]
  const rawRows   = []
  ws.eachRow({ includeEmpty: true }, (row) => {
    const values = []
    for (let i = 1; i <= Math.max(row.cellCount, row.actualCellCount); i++) {
      const cell = row.getCell(i)
      let val = cell.value
      if (val == null) val = null
      else if (typeof val === 'object' && val.richText) val = val.richText.map(r => r.text).join('')
      else if (typeof val === 'object' && val.result !== undefined) val = val.result
      else if (typeof val === 'object' && val.text) val = val.text
      values.push(val)
    }
    rawRows.push(values)
  })

  // Search first 10 rows for the element type label instead of assuming a fixed cell
  let elementType = ''
  outer: for (let ri = 0; ri < Math.min(rawRows.length, 10); ri++) {
    const row = rawRows[ri] || []
    for (let ci = 0; ci < row.length; ci++) {
      const v = String(row[ci] || '').trim()
      if (v.includes('Element Profile Template')) {
        elementType = v
        break outer
      }
    }
  }
  if (!elementType) elementType = String(rawRows[0]?.[3] || '').trim()

  // Debug: find which row has the model numbers
  // Model numbers start at col index 4 in row 3 (0-indexed)
  // But xlsx library may shift cols — find by looking for 'Component Model #'
  let modelRowIdx   = 2  // default row 3
  let labelColIdx   = 3  // default col D
  let productColStart = 4 // default col E

  // Find the label column by searching for known labels — never change modelRowIdx (always row 3 = index 2)
  for (let ri = 0; ri < Math.min(rawRows.length, 15); ri++) {
    const row = rawRows[ri] || []
    for (let ci = 0; ci < row.length; ci++) {
      const v = String(row[ci] || '').trim()
      if (v === 'Component Manufacturer' || v === 'Component Model #' || v === 'Descriptive Label') {
        labelColIdx     = ci
        productColStart = ci + 1
      }
    }
  }

  // Get model numbers from row 3 (index 2), cols after label col
  const modelRow    = rawRows[modelRowIdx] || []
  const productCols = []
  for (let i = productColStart; i < modelRow.length; i++) {
    const v = modelRow[i]
    const s = String(v || '').trim()
    if (s && s !== 'None' && s !== 'Fixed Camera Element Attributes' && 
        s !== 'Vape Sensor Element Attributes' && !s.includes('Element Attributes')) {
      productCols.push({ colIdx: i, model: s })
    }
  }

  // Build label -> values map (lowercase keys for case-insensitive lookup)
  const labelMap = {}
  for (const row of rawRows.slice(3)) {
    if (!row || row.length <= labelColIdx) continue
    const label = String(row[labelColIdx] || '').trim().toLowerCase()
    if (!label || label === 'none') continue
    labelMap[label] = row.slice(productColStart)
  }

  // Also index by col A label (some rows use col A)
  for (const row of rawRows.slice(3)) {
    if (!row) continue
    const labelA = String(row[0] || '').trim().toLowerCase()
    if (labelA && labelA !== 'none' && !labelMap[labelA]) {
      labelMap[labelA] = row.slice(productColStart)
    }
  }

  // Helper — get value for a specific product column (case-insensitive label lookup)
  const getVal = (label, offset) => {
    const vals = labelMap[label.toLowerCase()] || []
    const v    = vals[offset]
    return v && String(v).trim() && String(v).toLowerCase() !== 'none' ? String(v).trim() : null
  }

  // Extract products
  const products = []
  for (const { colIdx, model } of productCols) {
    const offset = colIdx - productColStart
    const mfr    = getVal('Component Manufacturer', offset)
    if (!mfr) continue  // skip empty columns

    const partNum = getVal('Component Model #', offset) || model
        const style   = getVal('Camera Style', offset) || getVal('Camera Type', offset)
    const fovAngle = getVal('AOC Angle', offset)



    const intExt  = getVal('Interior or Exterior?', offset)
    const hasIR   = getVal('      Embedded Infra-red (IR)', offset) === 'YES'

    // Determine category — exact match first, then fuzzy, then keyword fallback
    let mapping = ELEMENT_TYPE_MAP[elementType]
    if (!mapping && elementType) {
      const etLower = elementType.toLowerCase()
      for (const [key, val] of Object.entries(ELEMENT_TYPE_MAP)) {
        if (etLower.includes(key.toLowerCase()) || key.toLowerCase().includes(etLower)) {
          mapping = val
          break
        }
      }
    }

    let category = mapping?.defaultCategory || null
    const isCameraType = !!category?.toLowerCase().includes('camera')

    // Case-insensitive style map lookup
    const styleKey = style
      ? Object.keys(STYLE_CATEGORY_MAP).find(k => k.toLowerCase() === style.toLowerCase())
      : null


    // Apply camera style override — but not for element types with a definitive category
    if (isCameraType && styleKey && !mapping?.preserveCategory) {
      category = STYLE_CATEGORY_MAP[styleKey]
    }

    // Keyword-based fallback when element type didn't match anything
    if (!category) {
      const etLower = elementType.toLowerCase()
      if (styleKey)                                          category = STYLE_CATEGORY_MAP[styleKey]
      else if (etLower.includes('ptz'))                      category = 'PTZ Camera'
      else if (etLower.includes('enclosure'))                 category = 'Access Control Enclosure'
      else if (etLower.includes('access control'))           category = 'Access Control Door'
      else if (etLower.includes('access reader') ||
               etLower.includes('reader'))                   category = 'Access Reader'
      else if (etLower.includes('sensor'))                   category = 'Sensor'
      else if (etLower.includes('intercom'))                 category = 'Intercom'
      else if (etLower.includes('nvr'))                      category = 'NVR'
      else if (etLower.includes('controller'))               category = 'Controller'
      else if (etLower.includes('lock'))                     category = 'Wireless Lock'
      else if (etLower.includes('multi sensor') ||
               etLower.includes('multisensor') ||
               etLower.includes('multi-sensor') ||
               etLower.includes('multi-lens') ||
               etLower.includes('multi lens'))               category = 'Multi Sensor Camera'
      else if (etLower.includes('fisheye'))                  category = 'Fisheye Camera'
      else if (etLower.includes('pir') || etLower.includes('passive infrared')) category = 'PIR Detector'
      else if (etLower.includes('dual tech'))                category = 'Dual Tech Detector'
      else if (etLower.includes('door contact') || etLower.includes('contact sensor')) category = 'Door Contact'
      else if (etLower.includes('glass break'))              category = 'Glass Break'
      else if (etLower.includes('keypad'))                   category = 'Alarm Keypad'
      else if (etLower.includes('alarm panel') || etLower.includes('alarm control')) category = 'Alarm Panel'
      else if (etLower.includes('siren') || etLower.includes('sounder')) category = 'Interior Siren'
      else if (etLower.includes('panic'))                    category = 'Panic Button'
      else if (etLower.includes('shock'))                    category = 'Shock Sensor'
      else if (etLower.includes('door operator') || etLower.includes('automatic door') || etLower.includes('door opener')) category = 'Door Operator'
      else if (etLower.includes('illuminator') || etLower.includes('ir illuminator') || etLower.includes('infrared illuminator')) category = 'IR Illuminator'
      else if (etLower.includes('turret'))                  category = 'Turret Camera'
      else if (etLower.includes('video encoder') || etLower.includes('encoder')) category = 'Video Encoder'
      else if (etLower.includes('cabinet solar'))           category = 'Cabinet Solar System'
      else if (etLower.includes('cabinet'))                 category = 'Cabinet System'
      else if (etLower.includes('smoke') || etLower.includes('duct detector')) category = 'Smoke Detector'
      else if (etLower.includes('heat detector'))           category = 'Heat Detector'
      else if (etLower.includes('co detector') || etLower.includes('carbon monoxide')) category = 'CO Detector'
      else if (etLower.includes('beam detector'))           category = 'Beam Detector'
      else if (etLower.includes('annunciator'))             category = 'Annunciator'
      else if (etLower.includes('monitor module'))          category = 'Monitor Module'
      else if (etLower.includes('control module'))          category = 'Control Module'
      else if (etLower.includes('door holder'))             category = 'Door Holder'
      else if (etLower.includes('air sampling'))            category = 'Air Sampling'
      else if (etLower.includes('suppression'))             category = 'Suppression Panel'
      else if (etLower.includes('horn strobe') || etLower.includes('notification appliance')) category = 'Horn Strobe'
      else if (etLower.includes('horn'))                    category = 'Horn'
      else if (etLower.includes('bell'))                    category = 'Bell'
      else if (etLower.includes('detector'))                category = 'PIR Detector'
      else if (etLower.includes('camera') ||
               etLower.includes('fixed') ||
               etLower.includes('dome') ||
               etLower.includes('bullet'))                   category = 'Dome Camera'
      else                                                   category = 'Dome Camera'
    }


    // Determine industry
    const industry = ELEMENT_TYPE_MAP[elementType]?.industry || 'security'

    // Build specs
    const specs = {}
    if (fovAngle) specs.fov_angle = parseFloat(fovAngle)
    if (hasIR)    specs.has_ir    = true
    if (intExt)   specs.location  = intExt

    // IR range defaults by category if not specified
    const irRangeStr = getVal('IR Range', offset) || getVal('IR Distance', offset) || getVal('Night Vision Range', offset)
    if (irRangeStr) {
      specs.ir_range = parseFloat(irRangeStr)
    } else if (hasIR) {
      // Default IR ranges by camera type
      if (category === 'PTZ Camera')         specs.ir_range = 200
      else if (category === 'Bullet Camera') specs.ir_range = 100
      else if (category === 'LPR Camera')    specs.ir_range = 150
      else                                   specs.ir_range = 60  // dome default
    } else {
      specs.ir_range = 30 // no IR — short range
    }
    const lensDetail    = getVal('Lens Detail', offset)
    const installNotes  = getVal('Installation Notes', offset) || getVal('Installation Considerations', offset)
    const mountHeight   = getVal('Mount Height to Center Line (ft above floor)', offset)

    if (lensDetail)   specs.lens_detail   = lensDetail
    if (installNotes) specs.install_notes = installNotes
    if (mountHeight)  specs.mount_height  = parseFloat(mountHeight)

    const descLabel = getVal('Descriptive Label', offset) || getVal('Product Description', offset) || getVal('Description', offset) || getVal('Name', offset)

    products.push({
      industry,
      manufacturer: mfr,
      category,
      name:         model || `${mfr} ${partNum}`,
      description:  descLabel || null,
      part_number:  partNum,
      is_basic:     false,
      is_active:    true,
      specs:        Object.keys(specs).length > 0 ? specs : null,
    })
  }

  return { elementType, products: dedupeByPartNumber(products) }
}

// ─── Parse ForgePt CSV template ───────────────────────────────────────────────
async function parseForgePtCSV(file) {
  const text = await file.text()
  const lines = text.split('\n').filter(l => l.trim())
  if (lines.length < 2) throw new Error('CSV appears empty')

  const headers = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''))
  const rows = lines.slice(1)
    .filter(line => !line.startsWith('EXAMPLE-') && !line.startsWith('#'))
    .map(parseCSVLine)
  return { elementType: 'ForgePt CSV Template', products: buildTemplateProducts(headers, rows) }
}

// ─── Parse ForgePt template saved as .xlsx ────────────────────────────────────
// Returns null when the workbook isn't in ForgePt template format, so the caller
// can fall back to the System Surveyor parser.
async function parseForgePtXlsx(file) {
  const ExcelJS  = (await import('exceljs')).default
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await file.arrayBuffer())

  const cellText = (v) => {
    if (v == null) return ''
    if (typeof v === 'object') {
      if (v.richText) return v.richText.map(r => r.text).join('')
      if (v.result !== undefined) return v.result == null ? '' : String(v.result)
      if (v.text) return String(v.text)
      return ''
    }
    return String(v)
  }
  const isTemplateHeader = (h) => {
    const lower = h.map(x => x.toLowerCase())
    return ['part number', 'manufacturer', 'category'].every(k => lower.some(x => x.includes(k)))
  }

  const sheets = [...workbook.worksheets].sort((a, b) => (b.name === 'Products') - (a.name === 'Products'))
  for (const ws of sheets) {
    const header = []
    ws.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => { header[col - 1] = cellText(cell.value).trim() })
    if (!isTemplateHeader(header)) continue

    const rows = []
    ws.eachRow((row, rowNum) => {
      if (rowNum === 1) return
      const vals = header.map((_, i) => cellText(row.getCell(i + 1).value))
      if (vals[0]?.startsWith('EXAMPLE-')) return
      rows.push(vals)
    })
    return { elementType: 'ForgePt Template (.xlsx)', products: buildTemplateProducts(header, rows) }
  }
  return null
}

function buildTemplateProducts(headers, rows) {
  const products = []

  for (const vals of rows) {
    if (vals.length < 2) continue

    const get = (name) => {
      const idx = headers.findIndex(h => h.toLowerCase().includes(name.toLowerCase()))
      return idx >= 0 ? (vals[idx] || '').trim() : ''
    }

    const partNum = get('Part Number')
    const mfr     = get('Manufacturer')
    if (!partNum || !mfr) continue

    const fovStr = get('FOV Angle')
    const specs  = {}
    if (fovStr) specs.fov_angle = parseFloat(fovStr)
    const irStr = get('IR Range')
    if (irStr)  specs.ir_range  = parseFloat(irStr)
    const wattsStr = get('Watts')
    if (wattsStr) specs.power_watts = parseFloat(wattsStr)

    const installNotes = get('Installation Notes')
    if (installNotes) specs.install_notes = installNotes

    products.push({
      industry:     guessIndustry(get('Category')),
      manufacturer: mfr,
      category:     get('Category') || 'Dome Camera',
      name:         get('Product Name') || `${mfr} ${partNum}`,
      description:  get('Description') || null,
      part_number:  partNum,
      is_basic:     false,
      is_active:    true,
      specs:        Object.keys(specs).length > 0 ? specs : null,
    })
  }

  return dedupeByPartNumber(products)
}

function parseCSVLine(line) {
  const result = []
  let current  = ''
  let inQuotes = false
  for (const ch of line) {
    if (ch === '"') { inQuotes = !inQuotes }
    else if (ch === ',' && !inQuotes) { result.push(current); current = '' }
    else { current += ch }
  }
  result.push(current)
  return result
}

function guessIndustry(category) {
  const cat = (category || '').toLowerCase()
  if (['camera', 'reader', 'controller', 'nvr', 'sensor', 'intercom', 'lock', 'motion',
       'keypad', 'alarm', 'contact', 'siren', 'panic', 'detector', 'glass break', 'shock',
       'door operator', 'door opener', 'automatic door'].some(k => cat.includes(k))) return 'security'
  if (['speaker', 'display', 'projector', 'amplifier', 'dsp', 'ceiling speaker', 'subwoofer', 'microphone', 'audio'].some(k => cat.includes(k))) return 'av'
  if (['switch', 'patch', 'fiber', 'data', 'ups', 'rack', 'wireless ap'].some(k => cat.includes(k))) return 'low_voltage'
  if (['outlet', 'panel', 'conduit', 'lighting'].some(k => cat.includes(k))) return 'electrical'
  if (['diffuser', 'thermostat', 'vav'].some(k => cat.includes(k))) return 'hvac'
  if (['turret', 'cabinet', 'solar cabinet', 'encoder'].some(k => cat.includes(k))) return 'security'
  if (['smoke', 'heat', 'horn', 'strobe', 'bell', 'pull', 'facp', 'duct', 'co detector', 'beam', 'annunciator', 'monitor module', 'control module', 'door holder', 'air sampling', 'suppression'].some(k => cat.includes(k))) return 'fire_alarm'
  return 'security'
}

function dedupeByPartNumber(products) {
  const seen = new Set()
  return products.filter(p => {
    if (seen.has(p.part_number)) return false
    seen.add(p.part_number)
    return true
  })
}

// ─── GlobalProductsImport component ──────────────────────────────────────────
const ALL_CATEGORIES = [
  // Security — Cameras
  'Dome Camera','Bullet Camera','PTZ Camera','Fisheye Camera','Multi Sensor Camera','Indoor Camera',
  'Turret Camera','LPR Camera','Multi-Lens Camera',
  'Box Camera','Modular Camera','Thermal Camera','Explosion-Protected Camera','Body Worn Camera',
  // Security — Access Control
  'Access Control Enclosure','Access Reader','Access Control Door','Controller','Intercom','Wireless Lock','Door Operator',
  // Security — Intrusion
  'PIR Detector','Door Contact','Glass Break','Alarm Keypad','Alarm Panel','Interior Siren',
  'Exterior Siren','Panic Button','Shock Sensor','Dual Tech Detector','Motion Sensor',
  // Security — Video
  'NVR','Video Encoder','Video Decoder','Cabinet System','Cabinet Solar System','Security Radar',
  // AV
  'Projector','Projection Screen','Ceiling Speaker','Subwoofer','Microphone','Wireless Mic',
  'Touch Panel','Control Processor','Video Conference','Media Player','HDMI Extender',
  'AV Receiver','Digital Signage','Display','Document Camera','Streaming Encoder','Wall Plate','Clock',
  'Speaker','Amplifier','Audio Interface',
  // Fire Alarm
  'Smoke Detector','Heat Detector','Horn Strobe','Horn','Strobe','Bell',
  'Pull Station','Duct Detector','CO Detector','Beam Detector',
  'Annunciator','Monitor Module','Control Module','Door Holder',
  'Air Sampling','Suppression Panel','FACP',
  'Waterflow Switch','Tamper Switch','Mass Notification Speaker',
  'Firefighter Phone','Firefighter Phone Jack',
  // Workstations / clients
  'Workstation','Thin Client','Thick Client','Badging Station','KVM',
  // Healthcare / emergency communication
  'Nurse Call Controller','Patient Station','Staff Station','Dome Light','Pull Cord Station','Corridor Light',
  'Code Blue Phone','Code Blue Light','Code Blue Panel',
  'Area of Rescue Station','Area of Rescue Remote Master','Area of Rescue Annunciator',
  // Other
  'Network','Sensor','Power Supply','UPS','Rack','Panel',
].sort()

export default function GlobalProductsImport({ onClose, onImported }) {
  const fileRef = useRef(null)
  const [step,       setStep]       = useState('upload') // upload | preview | importing | done
  const [parsed,     setParsed]     = useState(null)
  const [error,      setError]      = useState(null)
  const [importing,  setImporting]  = useState(false)
  const [progress,   setProgress]   = useState(0)
  const [edits,      setEdits]      = useState({}) // part_number → field overrides
  const [imported,   setImported]   = useState(0)
  const [skipped,    setSkipped]    = useState(0)
  const [selected,   setSelected]   = useState(new Set())
  const [fileType,   setFileType]   = useState(null) // 'ss' | 'csv'
  const [isDragging, setIsDragging] = useState(false)

  const patchEdit = (partNumber, field, value) =>
    setEdits(prev => ({ ...prev, [partNumber]: { ...(prev[partNumber] || {}), [field]: value } }))

  const getField = (p, field) => edits[p.part_number]?.[field] ?? p[field]

  const processFile = useCallback(async (file) => {
    if (!file) return
    setError(null)
    setParsed(null)

    try {
      const isCSV = file.name.toLowerCase().endsWith('.csv')
      // A .xlsx can be either the ForgePt template or a System Surveyor export.
      const template = isCSV ? null : await parseForgePtXlsx(file).catch(() => null)
      setFileType(isCSV || template ? 'csv' : 'ss')
      const result = isCSV ? await parseForgePtCSV(file) : (template || await parseSystemSurveyorFile(file))

      if (result.products.length === 0) {
        setError('No products found in this file. Make sure it is a valid System Surveyor Element Profile or ForgePt CSV template.')
        return
      }

      setParsed(result)
      setSelected(new Set(result.products.map(p => p.part_number)))
      setEdits({})
      setStep('preview')
    } catch (err) {
      setError(`Failed to parse file: ${err.message}`)
    }
  }, [])

  const handleFile = useCallback(async (e) => {
    await processFile(e.target.files?.[0])
    e.target.value = ''
  }, [processFile])

  const handleDrop = useCallback(async (e) => {
    e.preventDefault()
    setIsDragging(false)
    await processFile(e.dataTransfer.files?.[0])
  }, [processFile])

  const handleDragOver = useCallback((e) => {
    e.preventDefault()
    setIsDragging(true)
  }, [])

  const handleDragLeave = useCallback((e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setIsDragging(false)
  }, [])

  const handleImport = async () => {
    if (!parsed) return
    setImporting(true)
    setStep('importing')
    setProgress(0)

    const toImport = parsed.products
      .filter(p => selected.has(p.part_number))
      .map(p => {
        const override = edits[p.part_number] || {}
        return { ...p, ...override, part_number: p.part_number.toUpperCase().trim() }
      })
    let importedCount = 0
    let skippedCount  = 0
    const BATCH = 50

    for (let i = 0; i < toImport.length; i += BATCH) {
      const batch = toImport.slice(i, i + BATCH)
      const { data, error } = await supabase
        .from('global_products')
        .upsert(batch, { onConflict: 'part_number' })
        .select('id')

            if (error) {
        console.error('Batch import error:', error)
        console.error('Error details:', JSON.stringify(error))
        console.error('Batch sample:', batch[0])
        skippedCount += batch.length
      } else {
        importedCount += data?.length || batch.length
      }


      setProgress(Math.round(((i + BATCH) / toImport.length) * 100))
    }

    setImported(importedCount)
    setSkipped(skippedCount)
    setImporting(false)
    setStep('done')
    onImported?.()
  }

  const toggleAll = () => {
    if (selected.size === parsed?.products.length) {
      setSelected(new Set())
    } else {
      setSelected(new Set(parsed.products.map(p => p.part_number)))
    }
  }

  const toggleOne = (partNum) => {
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(partNum)) next.delete(partNum)
      else next.add(partNum)
      return next
    })
  }

  const inputClass = "bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand"

  const [exporting, setExporting] = useState(false)
  const [exportMfr, setExportMfr] = useState('__all__')
  const [mfrList, setMfrList] = useState([])
  const [showExportPicker, setShowExportPicker] = useState(false)

  const openExportPicker = async () => {
    if (mfrList.length === 0) {
      const { data } = await supabase
        .from('global_products')
        .select('manufacturer')
        .order('manufacturer', { ascending: true })
      const unique = [...new Set((data || []).map(p => p.manufacturer).filter(Boolean))]
      setMfrList(unique)
    }
    setShowExportPicker(true)
  }

  const exportExisting = async () => {
    setExporting(true)
    setShowExportPicker(false)
    try {
      let query = supabase
        .from('global_products')
        .select('part_number, name, category, manufacturer, description, specs, is_active')
        .order('name', { ascending: true })
      if (exportMfr !== '__all__') query = query.eq('manufacturer', exportMfr)

      const { data, error } = await query
      if (error) throw error

      const headers = ['Part Number','Product Name','Category','Manufacturer','Description','FOV Angle (degrees)','IR Range (feet)','Watts','Installation Notes','Active']
      const toRows = (items) => items.map(p => [
        p.part_number || '',
        p.name || '',
        p.category || '',
        p.manufacturer || '',
        p.description || '',
        p.specs?.fov_angle ?? '',
        p.specs?.ir_range ?? '',
        p.specs?.power_watts ?? '',
        p.specs?.installation_notes ?? '',
        p.is_active !== false ? 'Yes' : 'No',
      ])
      const colWidths = [{ wch: 18 },{ wch: 28 },{ wch: 22 },{ wch: 18 },{ wch: 40 },{ wch: 16 },{ wch: 14 },{ wch: 8 },{ wch: 30 },{ wch: 8 }]

      const wb = XLSX.utils.book_new()

      if (exportMfr === '__all__') {
        // One sheet per manufacturer
        const byMfr = {}
        for (const p of (data || [])) {
          const m = p.manufacturer || 'Unknown'
          if (!byMfr[m]) byMfr[m] = []
          byMfr[m].push(p)
        }
        for (const [mfr, items] of Object.entries(byMfr)) {
          const ws = XLSX.utils.aoa_to_sheet([headers, ...toRows(items)])
          ws['!cols'] = colWidths
          // Sheet names max 31 chars, no special chars
          const sheetName = mfr.replace(/[:\\/?*[\]]/g, '').slice(0, 31)
          XLSX.utils.book_append_sheet(wb, ws, sheetName)
        }
      } else {
        const ws = XLSX.utils.aoa_to_sheet([headers, ...toRows(data || [])])
        ws['!cols'] = colWidths
        XLSX.utils.book_append_sheet(wb, ws, exportMfr.replace(/[:\\/?*[\]]/g, '').slice(0, 31))
      }

      const safeName = exportMfr === '__all__' ? 'all_manufacturers' : exportMfr.replace(/[^a-z0-9]/gi, '_').toLowerCase()
      const filename = `forgept_products_${safeName}_${new Date().toISOString().slice(0,10)}.xlsx`
      const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
      const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      await nativeDownload(filename, blob, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    } catch (err) {
      console.error('Export error:', err)
    }
    setExporting(false)
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
      <div className="bg-fp-card border border-fp-border rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-fp-border flex-shrink-0">
          <div>
            <h2 className="text-fp-text font-bold text-lg">Import Manufacturer Products</h2>
            <p className="text-fp-muted text-xs mt-0.5">
              System Surveyor Element Profile (.xlsx) or ForgePt CSV template (.csv)
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="relative">
              <button
                onClick={openExportPicker}
                disabled={exporting}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-fp-inset text-fp-muted hover:text-fp-text text-xs font-medium rounded-lg border border-fp-border hover:border-fp-brand transition-colors disabled:opacity-50"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/>
                </svg>
                {exporting ? 'Exporting…' : 'Export'}
              </button>
              {showExportPicker && (
                <div className="absolute right-0 top-full mt-1 w-64 bg-fp-card border border-fp-border rounded-xl shadow-xl z-50 p-3 space-y-2">
                  <p className="text-fp-text text-xs font-semibold">Export by Manufacturer</p>
                  <select
                    value={exportMfr}
                    onChange={e => setExportMfr(e.target.value)}
                    className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:border-fp-brand"
                  >
                    <option value="__all__">All Manufacturers (one sheet each)</option>
                    {mfrList.map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                  <div className="flex gap-2 pt-1">
                    <button onClick={exportExisting} className="flex-1 py-1.5 bg-fp-brand text-white text-xs font-semibold rounded-lg hover:bg-[#b5571f] transition-colors">
                      Download
                    </button>
                    <button onClick={() => setShowExportPicker(false)} className="flex-1 py-1.5 bg-fp-inset text-fp-muted text-xs rounded-lg hover:text-fp-text transition-colors">
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
            <button onClick={onClose} className="text-fp-muted hover:text-fp-text transition-colors">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12"/>
              </svg>
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto">

          {/* ── Upload step ── */}
          {step === 'upload' && (
            <div className="p-6 space-y-6">

              {/* Drop zone */}
              <div
                onDrop={handleDrop}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onClick={() => fileRef.current?.click()}
                className={`relative flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed py-10 cursor-pointer transition-colors ${
                  isDragging
                    ? 'border-fp-brand bg-fp-brand/10'
                    : 'border-fp-border bg-fp-inset hover:border-fp-brand/50 hover:bg-fp-inset/80'
                }`}
              >
                <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleFile}/>
                <svg className={`w-8 h-8 transition-colors ${isDragging ? 'text-fp-brand' : 'text-fp-muted'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/>
                </svg>
                <div className="text-center">
                  <p className="text-fp-text text-sm font-medium">Drop your file here</p>
                  <p className="text-fp-muted text-xs mt-0.5">or click to browse — .xlsx and .csv supported</p>
                </div>
              </div>

              {/* Format options */}
              <div className="grid grid-cols-2 gap-4">
                {/* System Surveyor */}
                <div className="bg-fp-inset border border-fp-border rounded-xl p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-lg">📊</span>
                    <p className="text-fp-text font-semibold text-sm">System Surveyor Format</p>
                  </div>
                  <p className="text-fp-muted text-xs mb-3">
                    Upload any manufacturer's Element Profile Excel file downloaded from System Surveyor's website.
                    Automatically extracts part numbers, FOV angles, and specifications.
                  </p>
                  <label className="flex items-center gap-2 px-3 py-2 bg-fp-brand text-white text-xs font-semibold rounded-lg cursor-pointer hover:bg-[#b5571f] transition-colors">
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/>
                    </svg>
                    Upload .xlsx File
                    <input type="file" accept=".xlsx,.xls" className="hidden" onChange={handleFile}/>
                  </label>
                </div>

                {/* ForgePt CSV */}
                <div className="bg-fp-inset border border-fp-border rounded-xl p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-lg">📋</span>
                    <p className="text-fp-text font-semibold text-sm">ForgePt CSV Template</p>
                  </div>
                  <p className="text-fp-muted text-xs mb-3">
                    Download our Excel template with built-in instructions and a full list of valid categories. Fill in your products and upload the file when ready.
                  </p>
                  <div className="flex gap-2">
                    <a
                      href="#"
                      download="forgept_product_import_template.xlsx"
                      className="flex items-center gap-1.5 px-3 py-2 bg-fp-inset text-fp-muted text-xs font-medium rounded-lg hover:text-fp-text transition-colors"
                      onClick={async (e) => {
                        e.preventDefault()

                        const VALID_CATEGORIES = [
                          'Access Control Door','Access Control Enclosure','Access Reader','Air Sampling','Alarm Keypad','Alarm Panel',
                          'Amplifier','Annunciator','Area of Rescue Annunciator','Area of Rescue Remote Master','Area of Rescue Station',
                          'Audio Interface','Badging Station','Beam Detector','Bell','Body Worn Camera','Box Camera','Bullet Camera',
                          'Cabinet Solar System','Cabinet System','Cable Tray','Ceiling Speaker','CO Detector','Code Blue Light','Code Blue Panel','Code Blue Phone',
                          'Control Module','Controller','Corridor Light','Data Drop',
                          'Display','Dome Camera','Dome Light','Door Contact','Door Holder','Door Operator','DSP','Duct Detector','Dual Tech Detector',
                          'Explosion-Protected Camera','Exterior Siren','FACP','Firefighter Phone','Firefighter Phone Jack','Fisheye Camera',
                          'Glass Break','Guard Tour','Heat Detector','Horn','Horn Strobe',
                          'Intercom','Interior Siren','IR Illuminator',
                          'KVM','LPR Camera','Lighting',
                          'Mass Notification Speaker','Microphone','Modular Camera','Monitor Module','Motion Sensor','Multi-Lens Camera','Multi Sensor Camera',
                          'Network','Nurse Call Controller','NVR',
                          'Outlet','Panel','Panic Button','Patch Panel','Patient Station','PIR Detector',
                          'PTZ Camera','Pull Cord Station','Pull Station',
                          'Rack','Rack Server','Security Radar','Sensor','Server','Shock Sensor','Smoke Detector','Speaker','Staff Station','Strobe','Suppression Panel',
                          'Tamper Switch','Thermal Camera','Thermostat','Thick Client','Thin Client','Turret Camera',
                          'UPS','Video Decoder','Video Encoder','Waterflow Switch','Wireless Lock','Workstation',
                          'Other'
                        ]

                        const wb = XLSX.utils.book_new()

                        // ── Sheet 1: Instructions ──────────────────────────
                        const instrRows = [
                          ['ForgePt Product Import Template'],
                          [''],
                          ['HOW TO USE THIS TEMPLATE'],
                          ['1. Go to the "Products" sheet (tab at the bottom).'],
                          ['2. Delete the example rows (rows starting with EXAMPLE-).'],
                          ['3. Fill in your products — one product per row.'],
                          ['4. Save the file as .xlsx or .csv, then upload it in ForgePt.'],
                          [''],
                          ['COLUMN GUIDE'],
                          ['Part Number', '(Required) Your internal part number or SKU. Must be unique per manufacturer.'],
                          ['Product Name', '(Required) The full product name as it should appear in proposals.'],
                          ['Category', '(Required) Must exactly match one of the valid categories listed on the "Valid Categories" sheet.'],
                          ['Manufacturer', '(Required) The manufacturer name (e.g. Axis, Hanwha, Bosch).'],
                          ['Description', '(Optional) A short product description shown in proposals and purchase orders.'],
                          ['FOV Angle (degrees)', '(Optional) Field of view in degrees. Used for camera products.'],
                          ['IR Range (feet)', '(Optional) Infrared range in feet. Used for cameras with IR.'],
                          ['Watts', '(Optional) Power consumption in watts. Used for load calculations.'],
                          ['Installation Notes', '(Optional) Internal notes for estimators (not shown to customers).'],
                          [''],
                          ['TIPS'],
                          ['• Category must match exactly — see the "Valid Categories" sheet for the full list.'],
                          ['• Rows with a missing Part Number or Manufacturer will be skipped.'],
                          ['• You can import multiple manufacturers in one file.'],
                          ['• Existing products with the same Part Number + Manufacturer will be updated.'],
                        ]
                        const wsInstr = XLSX.utils.aoa_to_sheet(instrRows)
                        wsInstr['!cols'] = [{ wch: 28 }, { wch: 80 }]
                        XLSX.utils.book_append_sheet(wb, wsInstr, 'Instructions')

                        // ── Sheet 2: Products ──────────────────────────────
                        const headers = ['Part Number','Product Name','Category','Manufacturer','Description','FOV Angle (degrees)','IR Range (feet)','Watts','Installation Notes']
                        const examples = [
                          ['EXAMPLE-CAM-001','Dome Camera 2MP','Dome Camera','Example Corp','2MP IR dome, indoor/outdoor',90,98,7.5,'PoE required'],
                          ['EXAMPLE-CAM-002','Bullet Camera 4MP','Bullet Camera','Example Corp','4MP varifocal bullet',70,164,12,'PoE or 12VDC'],
                          ['EXAMPLE-CAM-003','PTZ Camera 4K','PTZ Camera','Example Corp','4K 36x optical zoom PTZ',null,492,25,'PoE+ required'],
                          ['EXAMPLE-CAM-004','IR Illuminator 100ft','IR Illuminator','Example Corp','850nm IR illuminator, 100ft range',null,100,12,'12VDC'],
                          ['EXAMPLE-ACC-001','Mullion Card Reader','Access Reader','Example Corp','Multi-format RFID reader',null,null,3,''],
                          ['EXAMPLE-ACC-002','2-Door Controller','Access Control Door','Example Corp','2-door access controller',null,null,15,''],
                          ['EXAMPLE-INT-001','PIR Ceiling Mount','PIR Detector','Example Corp','360° ceiling PIR',null,null,1,''],
                          ['EXAMPLE-FA-001','Addressable Smoke','Smoke Detector','Example Corp','Addressable photoelectric smoke detector',null,null,1,''],
                          ['EXAMPLE-FA-002','Horn Strobe Red','Horn Strobe','Example Corp','Wall mount horn strobe, red',null,null,0.5,''],
                          ['EXAMPLE-NVR-001','16ch 4K NVR','NVR','Example Corp','16-channel 4K H.265 NVR, 8TB',null,null,65,''],
                          ['EXAMPLE-AV-001','8in Ceiling Speaker','Speaker','Example Corp','8-inch 2-way ceiling speaker',null,null,70,''],
                        ]
                        const wsData = XLSX.utils.aoa_to_sheet([headers, ...examples])
                        wsData['!cols'] = [{ wch: 18 },{ wch: 26 },{ wch: 22 },{ wch: 16 },{ wch: 40 },{ wch: 18 },{ wch: 16 },{ wch: 8 },{ wch: 28 }]
                        XLSX.utils.book_append_sheet(wb, wsData, 'Products')

                        // ── Sheet 3: Valid Categories ──────────────────────
                        const catRows = [['Valid Categories'], [''], ...VALID_CATEGORIES.map(c => [c])]
                        const wsCats = XLSX.utils.aoa_to_sheet(catRows)
                        wsCats['!cols'] = [{ wch: 36 }]
                        XLSX.utils.book_append_sheet(wb, wsCats, 'Valid Categories')

                        const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
                        const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
                        await nativeDownload('forgept_product_import_template.xlsx', blob, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
                      }}
                    >
                      <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/>
                      </svg>
                      Download Excel Template
                    </a>
                    <label className="flex items-center gap-1.5 px-3 py-2 bg-fp-brand text-white text-xs font-semibold rounded-lg cursor-pointer hover:bg-[#b5571f] transition-colors">
                      <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/>
                      </svg>
                      Upload CSV
                      <input type="file" accept=".csv" className="hidden" onChange={handleFile}/>
                    </label>
                  </div>
                </div>
              </div>

              {error && (
                <div className="bg-red-900/20 border border-red-800/40 rounded-lg p-4 text-red-400 text-sm">
                  {error}
                </div>
              )}

              {/* Supported manufacturers note */}
              <div className="bg-fp-inset rounded-xl p-4 border border-fp-border">
                <p className="text-fp-muted text-xs font-semibold uppercase tracking-wide mb-2">System Surveyor Files Available From</p>
                <div className="flex flex-wrap gap-2 text-xs text-fp-muted">
                  {['Axis', 'Hikvision', 'Pelco', 'Hanwha', 'Bosch', 'Avigilon', 'Verkada',
                    'HID', 'Allegion', 'ASSA ABLOY', 'Lenel', 'Software House',
                    'Triton Sensors', 'Verkada', 'Motorola', 'Genetec'].map(m => (
                    <span key={m} className="px-2 py-1 bg-fp-card rounded border border-fp-border">{m}</span>
                  ))}
                  <span className="px-2 py-1 bg-fp-card rounded border border-fp-border">+ hundreds more</span>
                </div>
              </div>
            </div>
          )}

          {/* ── Preview step ── */}
          {step === 'preview' && parsed && (
            <div className="flex flex-col h-full">
              {/* Summary */}
              <div className="px-6 py-3 border-b border-fp-border bg-fp-inset flex items-center gap-6 text-xs flex-shrink-0">
                <div>
                  <span className="text-fp-muted">File type</span>
                  <span className="ml-2 text-fp-text font-medium">{fileType === 'csv' ? 'ForgePt CSV' : 'System Surveyor'}</span>
                </div>
                <div>
                  <span className="text-fp-muted">Element</span>
                  <span className="ml-2 text-fp-text font-medium">{parsed.elementType}</span>
                </div>
                <div>
                  <span className="text-fp-muted">Products found</span>
                  <span className="ml-2 text-fp-brand font-bold">{parsed.products.length}</span>
                </div>
                <div>
                  <span className="text-fp-muted">Selected</span>
                  <span className="ml-2 text-fp-text font-bold">{selected.size}</span>
                </div>
                <button onClick={toggleAll} className="text-fp-brand hover:text-fp-text transition-colors ml-auto">
                  {selected.size === parsed.products.length ? 'Deselect All' : 'Select All'}
                </button>
              </div>

              {/* Product table */}
              <div className="flex-1 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="sticky top-0">
                    <tr className="bg-fp-card border-b border-fp-border">
                      <th className="w-8 px-3 py-2"/>
                      <th className="text-left px-3 py-2 font-medium text-fp-muted">Part Number</th>
                      <th className="text-left px-3 py-2 font-medium text-fp-muted">Name</th>
                      <th className="text-left px-3 py-2 font-medium text-fp-muted">Manufacturer</th>
                      <th className="text-left px-3 py-2 font-medium text-fp-muted">Category</th>
                      <th className="text-left px-3 py-2 font-medium text-fp-muted">Industry</th>
                      <th className="text-center px-3 py-2 font-medium text-fp-muted">FOV°</th>
                      <th className="text-center px-3 py-2 font-medium text-fp-muted">IR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-fp-border/50">
                    {parsed.products.map(p => (
                      <tr key={p.part_number}
                        className={`transition-colors ${
                          selected.has(p.part_number) ? 'bg-fp-brand/5' : 'hover:bg-fp-card/50'
                        }`}>
                        <td className="px-3 py-2 text-center">
                          <input type="checkbox" checked={selected.has(p.part_number)}
                            onChange={() => toggleOne(p.part_number)}
                            className="accent-fp-brand"/>
                        </td>
                        <td className="px-3 py-2 font-mono text-fp-brand whitespace-nowrap">{p.part_number}</td>
                        <td className="px-2 py-1 text-fp-text max-w-xs">
                          <input
                            value={getField(p, 'name')}
                            onChange={e => patchEdit(p.part_number, 'name', e.target.value)}
                            onClick={e => e.stopPropagation()}
                            className="w-full bg-transparent border border-transparent hover:border-fp-border focus:border-fp-brand focus:bg-fp-card rounded px-1 py-0.5 text-xs outline-none transition-colors"
                          />
                        </td>
                        <td className="px-2 py-1 whitespace-nowrap">
                          <input
                            value={getField(p, 'manufacturer')}
                            onChange={e => patchEdit(p.part_number, 'manufacturer', e.target.value)}
                            onClick={e => e.stopPropagation()}
                            className="w-full bg-transparent border border-transparent hover:border-fp-border focus:border-fp-brand focus:bg-fp-card rounded px-1 py-0.5 text-xs text-fp-muted outline-none transition-colors"
                          />
                        </td>
                        <td className="px-2 py-1">
                          <select
                            value={getField(p, 'category')}
                            onChange={e => patchEdit(p.part_number, 'category', e.target.value)}
                            onClick={e => e.stopPropagation()}
                            className="bg-fp-card border border-fp-border focus:border-fp-brand text-fp-muted rounded px-1 py-0.5 text-xs outline-none cursor-pointer w-full"
                          >
                            {ALL_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                            {!ALL_CATEGORIES.includes(getField(p, 'category')) && (
                              <option value={getField(p, 'category')}>{getField(p, 'category')}</option>
                            )}
                          </select>
                        </td>
                        <td className="px-3 py-2 text-fp-muted capitalize">{p.industry?.replace('_', ' ')}</td>
                        <td className="px-3 py-2 text-center text-fp-muted">
                          {p.specs?.fov_angle ? `${p.specs.fov_angle}°` : '—'}
                        </td>
                        <td className="px-3 py-2 text-center">
                          {p.specs?.has_ir
                            ? <span className="text-green-400">✓</span>
                            : <span className="text-fp-muted">—</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ── Importing step ── */}
          {step === 'importing' && (
            <div className="flex flex-col items-center justify-center py-16 gap-4">
              <svg className="w-10 h-10 animate-spin text-fp-brand" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
              </svg>
              <p className="text-fp-text font-semibold">Importing products...</p>
              <div className="w-64 bg-fp-inset rounded-full h-2">
                <div className="bg-fp-brand h-2 rounded-full transition-all" style={{ width: `${progress}%` }}/>
              </div>
              <p className="text-fp-muted text-sm">{progress}% complete</p>
            </div>
          )}

          {/* ── Done step ── */}
          {step === 'done' && (
            <div className="flex flex-col items-center justify-center py-16 gap-4">
              <div className="w-16 h-16 rounded-full bg-green-900/30 border border-green-800/40 flex items-center justify-center">
                <svg className="w-8 h-8 text-green-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7"/>
                </svg>
              </div>
              <p className="text-fp-text font-bold text-lg">Import Complete</p>
              <div className="flex gap-8 text-center">
                <div>
                  <p className="text-fp-brand text-2xl font-bold">{imported}</p>
                  <p className="text-fp-muted text-xs">Products imported</p>
                </div>
                {skipped > 0 && (
                  <div>
                    <p className="text-yellow-400 text-2xl font-bold">{skipped}</p>
                    <p className="text-fp-muted text-xs">Skipped / errors</p>
                  </div>
                )}
              </div>
              <p className="text-fp-muted text-sm text-center max-w-sm">
                Products are now available in the symbol picker for all organizations.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-fp-border flex-shrink-0">
          <button onClick={() => { setStep('upload'); setParsed(null); setError(null) }}
            className="px-4 py-2 text-sm text-fp-muted hover:text-fp-text transition-colors">
            {step === 'done' ? 'Import Another File' : 'Cancel'}
          </button>

          {step === 'preview' && (
            <button
              onClick={handleImport}
              disabled={selected.size === 0}
              className={`px-6 py-2 text-sm font-semibold rounded-lg transition-colors ${
                selected.size === 0
                  ? 'bg-fp-inset text-fp-muted cursor-not-allowed'
                  : 'bg-fp-brand text-white hover:bg-[#b5571f]'
              }`}>
              Import {selected.size} Product{selected.size !== 1 ? 's' : ''}
            </button>
          )}

          {step === 'done' && (
            <button onClick={onClose}
              className="px-6 py-2 text-sm font-semibold rounded-lg bg-fp-brand text-white hover:bg-[#b5571f] transition-colors">
              Done
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
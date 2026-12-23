import RichTextEditor from '../proposal/RichTextEditor'
import StandardSowCard from './StandardSowCard'

export default function ProposalsTab({
  form, setForm, inputClass,
  logoUrl, uploadingLogo, handleLogoUpload,
  warrantyTemplates, setWarrantyTemplates,
  defaultHideMaterialPrices, setDefaultHideMaterialPrices,
  defaultHideLaborBreakdown, setDefaultHideLaborBreakdown,
  defaultLumpSumLabor, setDefaultLumpSumLabor,
  defaultCoverPage = null, setDefaultCoverPage,  // null = not available yet
  defaultTcFontSize = 9, setDefaultTcFontSize,
  isAdmin, msrpEnabled, onToggleMsrp,
  offersLabor = null, onToggleOffersLabor,  // manufacturers only (null = not shown)
  docFont, onChangeDocFont,
  pdfHeaderStyle, onChangePdfHeaderStyle,
  pdfColorHeaders, onChangePdfColorHeaders,
  saving, handleSave,
  readOnly = false,
}) {
  return (
    <div className="space-y-6">
      {/* Proposal Branding */}
      <div className="bg-fp-card rounded-xl p-6">
        <h3 className="text-fp-text font-bold mb-1">Proposal Branding</h3>
        <p className="text-fp-muted text-sm mb-4">Appears on all PDF proposals and purchase orders.</p>
        <div className="space-y-4">
          <div>
            <label className="text-fp-muted text-xs mb-1 block">Company Name</label>
            <input type="text" value={form.company_name} onChange={e => !readOnly && setForm(prev => ({ ...prev, company_name: e.target.value }))} placeholder="Your company name" disabled={readOnly} className={`${inputClass} ${readOnly ? 'opacity-50 cursor-not-allowed' : ''}`} />
          </div>
          <div>
            <label className="text-fp-muted text-xs mb-1 block">License Number</label>
            <input type="text" value={form.license_number || ''} onChange={e => !readOnly && setForm(prev => ({ ...prev, license_number: e.target.value }))} placeholder="e.g. LIC-123456" disabled={readOnly} className={`${inputClass} ${readOnly ? 'opacity-50 cursor-not-allowed' : ''}`} />
            <p className="text-fp-muted text-xs mt-1">If entered, printed on all PDF proposals. Required by some states.</p>
          </div>
          <div>
            <label className="text-fp-muted text-xs mb-1 block">Company Logo</label>
            {logoUrl && <div className="mb-3"><img src={logoUrl} alt="Company logo" className="h-16 object-contain bg-white rounded-lg p-2" /></div>}
            {!readOnly && (
              <label className="cursor-pointer">
                <div className="bg-fp-bg border border-dashed border-fp-border rounded-lg px-4 py-3 text-sm text-fp-muted hover:border-fp-brand transition-colors inline-block">
                  {uploadingLogo ? 'Uploading...' : logoUrl ? '↑ Replace Logo' : '↑ Upload Logo'}
                </div>
                <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
              </label>
            )}
            <p className="text-fp-muted text-xs mt-1">PNG or JPG recommended.</p>
          </div>
          <div>
            <label className="text-fp-muted text-xs mb-1 block">Brand Color</label>
            <div className="flex items-center gap-3">
              <input type="color" value={form.primary_color} onChange={e => !readOnly && setForm(prev => ({ ...prev, primary_color: e.target.value }))} disabled={readOnly} className={`w-12 h-10 rounded border border-fp-border bg-transparent ${readOnly ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`} />
              <input type="text" value={form.primary_color} onChange={e => !readOnly && setForm(prev => ({ ...prev, primary_color: e.target.value }))} disabled={readOnly} className={`w-32 bg-fp-bg text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand ${readOnly ? 'opacity-50 cursor-not-allowed' : ''}`} />
            </div>
            <p className="text-fp-muted text-xs mt-1">Used in PDF proposals and purchase orders.</p>
          </div>
        </div>
      </div>

      {/* About Us */}
      <div className="bg-fp-card rounded-xl p-6">
        <h3 className="text-fp-text font-bold mb-1">About Us</h3>
        <p className="text-fp-muted text-sm mb-4">Appears at the top of every proposal — before the scope of work. Use this to introduce your company, highlight certifications, years in business, service areas, or anything that builds confidence with the client.</p>
        <RichTextEditor
          value={form.about_us || ''}
          onChange={val => !readOnly && setForm(prev => ({ ...prev, about_us: val }))}
          placeholder="e.g. Founded in 2010, Acme AV has been designing and installing commercial AV systems..."
          rows={6}
          readOnly={readOnly}
        />
      </div>

      {/* Terms and Conditions */}
      <div className="bg-fp-card rounded-xl p-6">
        <h3 className="text-fp-text font-bold mb-1">Terms and Conditions</h3>
        <p className="text-fp-muted text-sm mb-4">Appears at the bottom of every PDF proposal.</p>
        <RichTextEditor
          value={form.terms_and_conditions || ''}
          onChange={val => !readOnly && setForm(prev => ({ ...prev, terms_and_conditions: val }))}
          placeholder="Enter your standard terms and conditions here..."
          rows={8}
          readOnly={readOnly}
        />
      </div>

      {/* Standard SOW (manufacturers only — renders nothing for integrators) */}
      <StandardSowCard readOnly={readOnly || !isAdmin} />

      {/* Warranty Templates */}
      <div className="bg-fp-card rounded-xl p-6">
        <h3 className="text-fp-text font-bold mb-1">Warranty Templates</h3>
        <p className="text-fp-muted text-sm mb-4">Create reusable warranty statements. On each proposal you can select which one to use and edit it as needed.</p>
        <div className="space-y-4">
          {(warrantyTemplates || []).map((tmpl, i) => (
            <div key={tmpl.id} className="bg-fp-bg rounded-xl p-4 space-y-3 border border-fp-border">
              <div className="flex items-center gap-3">
                <input
                  type="text"
                  value={tmpl.name}
                  onChange={e => !readOnly && setWarrantyTemplates(prev => prev.map((t, j) => j === i ? { ...t, name: e.target.value } : t))}
                  placeholder="Template name (e.g. Standard, Extended)"
                  disabled={readOnly}
                  className={`flex-1 bg-transparent text-fp-text text-sm font-semibold focus:outline-none border-b border-fp-border focus:border-fp-brand pb-1 ${readOnly ? 'opacity-50 cursor-not-allowed' : ''}`}
                />
                {!readOnly && (
                  <button
                    onClick={() => setWarrantyTemplates(prev => prev.filter((_, j) => j !== i))}
                    className="text-fp-muted hover:text-red-400 text-xs transition-colors flex-shrink-0"
                  >
                    Remove
                  </button>
                )}
              </div>
              <RichTextEditor
                value={tmpl.text}
                onChange={val => !readOnly && setWarrantyTemplates(prev => prev.map((t, j) => j === i ? { ...t, text: val } : t))}
                placeholder="Warranty text..."
                rows={4}
                readOnly={readOnly}
              />
            </div>
          ))}
          {!readOnly && (
            <button
              onClick={() => setWarrantyTemplates(prev => [...(prev || []), { id: crypto.randomUUID(), name: '', text: '' }])}
              className="text-fp-muted hover:text-fp-text text-sm transition-colors"
            >
              + Add Warranty Template
            </button>
          )}
        </div>
      </div>

      {/* Proposal Defaults */}
      {isAdmin && (
        <div className="bg-fp-card rounded-xl p-6">
          <h3 className="text-fp-text font-bold mb-1">Proposal Defaults</h3>
          <p className="text-fp-muted text-sm mb-5">How PDFs look, and what new proposals start with.</p>

          {/* PDF appearance — these save as soon as they change (font size saves with Save Settings) */}
          <p className="text-fp-text text-sm font-semibold mb-3">PDF Appearance</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-3">
            <div>
              <label htmlFor="pdf-layout" className="text-fp-muted text-xs mb-1 block">Quote layout</label>
              <select id="pdf-layout" value={pdfHeaderStyle === 'clean' ? 'clean' : 'classic'} disabled={readOnly}
                onChange={e => { const v = e.target.value; if (v === 'clean' && pdfHeaderStyle !== 'clean') onChangePdfHeaderStyle?.('clean'); else if (v === 'classic' && pdfHeaderStyle === 'clean') onChangePdfHeaderStyle?.('compact') }}
                className={`${inputClass} ${readOnly ? 'opacity-50 cursor-not-allowed' : ''}`}>
                <option value="classic">Classic: color banner, separate Part # column</option>
                <option value="clean">Clean: quote-style header, part # over item name</option>
              </select>
            </div>
            <div>
              <label htmlFor="pdf-logo-size" className="text-fp-muted text-xs mb-1 block">Logo size {pdfHeaderStyle === 'clean' && <span>(Classic only)</span>}</label>
              <select id="pdf-logo-size" value={pdfHeaderStyle === 'clean' ? 'compact' : (pdfHeaderStyle || 'compact')} disabled={readOnly || pdfHeaderStyle === 'clean'}
                onChange={e => onChangePdfHeaderStyle?.(e.target.value)}
                className={`${inputClass} ${readOnly || pdfHeaderStyle === 'clean' ? 'opacity-50 cursor-not-allowed' : ''}`}>
                <option value="compact">Compact: small logo, slim header</option>
                <option value="large">Large: bigger logo, taller header</option>
                <option value="full-logo">Full width: logo spans the top</option>
              </select>
            </div>
            <div>
              <label htmlFor="pdf-font" className="text-fp-muted text-xs mb-1 block">PDF font</label>
              <select id="pdf-font" value={docFont || 'helvetica'} disabled={readOnly}
                onChange={e => onChangeDocFont?.(e.target.value)}
                className={`${inputClass} ${readOnly ? 'opacity-50 cursor-not-allowed' : ''}`}>
                <option value="helvetica">Sans-serif</option>
                <option value="times">Serif</option>
                <option value="courier">Monospace</option>
              </select>
            </div>
            <div>
              <label htmlFor="pdf-tc-size" className="text-fp-muted text-xs mb-1 block">T&amp;C / warranty text size</label>
              <select id="pdf-tc-size" value={defaultTcFontSize} disabled={readOnly}
                onChange={e => setDefaultTcFontSize(parseInt(e.target.value, 10))}
                className={`${inputClass} ${readOnly ? 'opacity-50 cursor-not-allowed' : ''}`}>
                {[5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map(n => <option key={n} value={n}>{n}pt</option>)}
              </select>
            </div>
          </div>
          <label className={`flex items-start gap-2.5 py-1.5 ${readOnly ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}>
            <input id="pdf-color-bands" type="checkbox" checked={!!pdfColorHeaders} disabled={readOnly} onChange={() => onChangePdfColorHeaders?.()} className="accent-fp-brand mt-0.5 flex-shrink-0" />
            <span className="text-sm text-fp-text">Use my brand color <span className="text-fp-muted text-xs">— table headers and bars in your brand color; off for grey</span></span>
          </label>

          <div className="border-t border-fp-border my-5" />

          {/* New proposal defaults — saved with Save Settings */}
          <p className="text-fp-text text-sm font-semibold mb-1">New Proposals Start With</p>
          <p className="text-fp-muted text-xs mb-2">Can still be changed on each proposal.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
            {[
              { id: 'def-hide-prices', label: 'Hide material unit prices', desc: 'names and qty only', val: defaultHideMaterialPrices, set: setDefaultHideMaterialPrices },
              { id: 'def-hide-labor', label: 'Hide labor breakdown', desc: 'no hourly rate', val: defaultHideLaborBreakdown, set: setDefaultHideLaborBreakdown },
              { id: 'def-lump-labor', label: 'Lump sum labor', desc: 'one combined labor line', val: defaultLumpSumLabor, set: setDefaultLumpSumLabor },
              ...(defaultCoverPage !== null ? [{ id: 'def-cover', label: 'Cover page', desc: 'PDF starts with a cover', val: defaultCoverPage, set: setDefaultCoverPage }] : []),
            ].map(opt => (
              <label key={opt.id} className={`flex items-start gap-2.5 py-1.5 ${readOnly ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}>
                <input id={opt.id} type="checkbox" checked={!!opt.val} disabled={readOnly} onChange={() => opt.set(v => !v)} className="accent-fp-brand mt-0.5 flex-shrink-0" />
                <span className="text-sm text-fp-text">{opt.label} <span className="text-fp-muted text-xs">— {opt.desc}</span></span>
              </label>
            ))}
          </div>

          <div className="border-t border-fp-border my-5" />

          {/* Features — save as soon as they change */}
          <p className="text-fp-text text-sm font-semibold mb-2">Features</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
            <label className={`flex items-start gap-2.5 py-1.5 ${readOnly ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}>
              <input id="feat-msrp" type="checkbox" checked={!!msrpEnabled} disabled={readOnly} onChange={() => onToggleMsrp?.()} className="accent-fp-brand mt-0.5 flex-shrink-0" />
              <span className="text-sm text-fp-text">Enable MSRP <span className="text-fp-muted text-xs">— MSRP field on products and BOM</span></span>
            </label>
            {offersLabor !== null && (
              <label className={`flex items-start gap-2.5 py-1.5 ${readOnly ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}>
                <input id="feat-labor" type="checkbox" checked={!!offersLabor} disabled={readOnly} onChange={() => onToggleOffersLabor?.()} className="accent-fp-brand mt-0.5 flex-shrink-0" />
                <span className="text-sm text-fp-text">We offer labor <span className="text-fp-muted text-xs">— off hides labor on proposals (older quotes keep theirs)</span></span>
              </label>
            )}
          </div>
        </div>
      )}

      {readOnly ? (
        <p className="text-fp-muted text-sm">Settings can only be changed by an admin.</p>
      ) : (
        <button onClick={handleSave} disabled={saving} className="bg-fp-brand text-white px-6 py-3 rounded-lg font-semibold hover:opacity-90 transition-colors disabled:opacity-50">
          {saving ? 'Saving...' : 'Save Settings'}
        </button>
      )}
    </div>
  )
}

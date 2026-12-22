import { useState, useEffect, useRef } from 'react'
import { useTags, TagEditor } from '../tags/tags'

import { stageOf, closeDateStatus } from '../../lib/pipeline'
import { SHIP_METHODS } from '../../lib/tracking'

function Cell({ label, children, className = '' }) {
  return (
    <div className={`flex flex-col gap-0.5 bg-fp-inset border border-fp-border rounded-lg px-3 py-2 focus-within:border-fp-brand/40 hover:border-fp-border/80 transition-colors ${className}`}>
      <span className="text-[10px] font-semibold uppercase tracking-wider text-fp-muted/70 select-none">{label}</span>
      {children}
    </div>
  )
}

export default function ProposalHeader({
  proposal, profile, features, isAdmin,
  editingProposalName, proposalNameDraft, setProposalNameDraft, setEditingProposalName, saveProposalName,
  openEditClientModal, clientAddress, locationName, collaborators, orgProfiles,
  updateStatus, updateStage, pipelineStages = [], onUpdateRep,
  linkedJob, onCreateJob,
  linkedOrder, onCreateOrder,
  quoteNumberError, setQuoteNumberError,
  saveQuoteNumber, setEditingQuoteNumber,
  saveContractNumber, setEditingContractNumber,
  requestedShipping, updateRequestedShipping,
  updateCloseDate, updateQuoteExpiry, updateSentAt, updateTaxExempt, updateTaxRate, updateIndustry,
  onSaveDealAmount,
  setShowDealSummaryModal, setDealSummary,
  setShowShareModal, setDeleteConfirmText, setShowDeleteModal,
  onArchive, onRestore, onCreateRevision, onDuplicate,
  canEdit = true,
}) {
  const [quoteDraft,      setQuoteDraft]      = useState(proposal?.quote_number    ?? '')
  const [contractDraft,   setContractDraft]   = useState(proposal?.contract_number ?? '')
  const [taxRateDraft,    setTaxRateDraft]    = useState(proposal?.tax_rate        ?? '')
  const dealDisplayVal = proposal != null ? (proposal.subtotal_value ?? proposal.proposal_value) : null
  const [dealAmountDraft, setDealAmountDraft] = useState(dealDisplayVal != null ? String(dealDisplayVal) : '')
  const [dealAmountDirty, setDealAmountDirty] = useState(false)
  const [dealAmountFocused, setDealAmountFocused] = useState(false)
  const [showMenu, setShowMenu] = useState(false)
  const tagApi = useTags(['client', 'proposal'])
  const menuRef = useRef(null)

  useEffect(() => { setQuoteDraft(proposal?.quote_number    ?? '') }, [proposal?.quote_number])
  useEffect(() => { setContractDraft(proposal?.contract_number ?? '') }, [proposal?.contract_number])
  useEffect(() => { setTaxRateDraft(proposal?.tax_rate        ?? '') }, [proposal?.tax_rate])
  useEffect(() => {
    const v = proposal != null ? (proposal.subtotal_value ?? proposal.proposal_value) : null
    setDealAmountDraft(v != null ? String(v) : '')
    setDealAmountDirty(false)
  }, [proposal?.subtotal_value, proposal?.proposal_value])

  // Close menu on outside click
  useEffect(() => {
    if (!showMenu) return
    const handler = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setShowMenu(false) }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [showMenu])

  const inputCls = "bg-transparent text-fp-text text-sm font-medium focus:outline-none placeholder-fp-muted/30 w-full"

  // Stage
  const activeStageId = stageOf(proposal, pipelineStages)?.id
  const activeStage = pipelineStages.find(s => s.id === activeStageId)
  const closeStatus = closeDateStatus(proposal)

  // Sent
  const isSent   = proposal?.status === 'Sent' || proposal?.status === 'Won' || proposal?.status === 'Lost'
  const isLocked = proposal?.status === 'Won' || proposal?.status === 'Lost' || !canEdit

  // Overflow menu items
  const menuItems = [
    features?.aiBom && {
      label: '🧠 Deal Summary', action: () => { setShowDealSummaryModal(true); setDealSummary(null) }
    },
    isAdmin && !proposal?.archived_at && onCreateRevision && {
      label: '+ New Revision', action: onCreateRevision
    },
    isAdmin && onDuplicate && {
      label: 'Duplicate', action: onDuplicate
    },
    isAdmin && !proposal?.archived_at && {
      label: 'Archive', action: onArchive
    },
    isAdmin && proposal?.archived_at && {
      label: 'Restore', action: onRestore
    },
    isAdmin && canEdit && proposal?.status !== 'Won' && !proposal?.archived_at && {
      label: 'Delete', action: () => { setDeleteConfirmText(''); setShowDeleteModal(true) }, danger: true
    },
  ].filter(Boolean)

  return (
    <div className="bg-fp-card rounded-xl p-5">
      {/* Top row: title + actions */}
      <div className="flex justify-between items-start gap-4">

        {/* Left: name + client */}
        <div className="min-w-0 flex-1">
          {canEdit && editingProposalName ? (
            <div className="flex items-center gap-2">
              <input autoFocus type="text" value={proposalNameDraft}
                onChange={e => setProposalNameDraft(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') saveProposalName(); if (e.key === 'Escape') setEditingProposalName(false) }}
                className="bg-fp-inset text-fp-text text-xl font-bold border-b-2 border-fp-brand focus:outline-none px-1 w-80" />
              <button onClick={saveProposalName} className="text-fp-brand text-sm font-semibold">Save</button>
              <button onClick={() => setEditingProposalName(false)} className="text-fp-muted text-sm">Cancel</button>
            </div>
          ) : (
            <div className="flex items-center gap-2 flex-wrap">
              {canEdit ? (
                <button onClick={() => { setProposalNameDraft(proposal?.proposal_name || ''); setEditingProposalName(true) }}
                  className="text-fp-text text-xl font-bold hover:text-fp-brand transition-colors text-left leading-tight">
                  {proposal?.proposal_name}
                </button>
              ) : (
                <h2 className="text-fp-text text-xl font-bold leading-tight">{proposal?.proposal_name}</h2>
              )}
              {(proposal?.revision_number > 1 || proposal?.original_proposal_id) && (
                <span className="text-blue-400 text-xs bg-blue-500/10 border border-blue-500/20 px-2 py-0.5 rounded font-semibold shrink-0">
                  Rev {proposal.revision_number}
                </span>
              )}
              {proposal?.signature_name && (
                <span className="inline-flex items-center gap-1 bg-green-500/10 border border-green-500/20 text-green-400 text-xs px-2 py-0.5 rounded-full shrink-0">
                  ✍️ Signed · {proposal.signature_at ? new Date(proposal.signature_at).toLocaleDateString() : ''}
                </span>
              )}
            </div>
          )}

          {/* Client line */}
          <div className="mt-1">
            {canEdit ? (
              <button onClick={openEditClientModal}
                className="group flex items-center gap-1 text-left rounded px-1 py-0.5 -ml-1 hover:bg-fp-inset transition-colors">
                <span className="text-fp-muted text-sm group-hover:text-fp-text transition-colors">
                  {proposal?.company}{proposal?.client_name ? ` · ${proposal.client_name}` : ''}
                </span>
                <span className="opacity-0 group-hover:opacity-100 text-[#C8622A] text-xs font-semibold transition-all">✎</span>
              </button>
            ) : (
              <p className="text-fp-muted text-sm px-1">
                {proposal?.company}{proposal?.client_name ? ` · ${proposal.client_name}` : ''}
              </p>
            )}
            <div className="flex items-center gap-3 flex-wrap px-1 mt-0.5">
              {proposal?.client_email && <span className="text-fp-muted text-xs">{proposal.client_email}</span>}
              {clientAddress && <span className="text-fp-muted text-xs">{clientAddress}</span>}
              {locationName && <span className="text-fp-muted text-xs">📍 {locationName}</span>}
            </div>
            {proposal?.id && (
              <div className="px-1 mt-2">
                <TagEditor api={tagApi} entity="proposal" id={proposal.id} canEdit={canEdit}
                  inherited={proposal.client_id ? tagApi.tagsFor('client', proposal.client_id) : []} />
              </div>
            )}
          </div>

          {/* Deal team */}
          {collaborators.length > 0 && (
            <button type="button" onClick={() => setShowShareModal(true)} className="flex items-center gap-1.5 mt-1.5 px-1 flex-wrap text-left" aria-label="Open deal team">
              <span className="text-fp-muted text-xs">Team:</span>
              {collaborators.map(cid => {
                const cp = orgProfiles.find(p => p.id === cid)
                if (!cp) return null
                const role = proposal?.team_roles?.[cid]
                return (
                  <span key={cid} className="inline-flex items-center gap-1 bg-fp-inset border border-fp-border text-fp-text text-xs pl-0.5 pr-2 py-0.5 rounded-full">
                    <span className="w-5 h-5 rounded-full bg-fp-card border border-fp-border flex items-center justify-center text-[9px] font-semibold">
                      {(cp.full_name || '?').split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase()}
                    </span>
                    {cp.full_name}
                    {role && <span className="text-fp-muted">· {role}</span>}
                  </span>
                )
              })}
            </button>
          )}
        </div>

        {/* Right: actions */}
        <div className="flex flex-col items-end gap-2 shrink-0">

          {/* Top row: stage + share + overflow */}
          <div className="flex items-center gap-2">
            {pipelineStages.length > 0 ? (
              canEdit ? (
                <select value={activeStageId || ''} onChange={e => updateStage(e.target.value)}
                  style={{ borderColor: activeStage?.color }}
                  className="bg-fp-inset text-fp-text border-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold focus:outline-none cursor-pointer">
                  {pipelineStages.map(s => <option key={s.id} value={s.id}>{s.name}{s.probability != null ? ` · ${s.probability}%` : ''}</option>)}
                </select>
              ) : (
                <span style={{ borderColor: activeStage?.color }} className="bg-fp-inset text-fp-muted border-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold">
                  {activeStage?.name || proposal?.status}
                </span>
              )
            ) : canEdit ? (
              <select value={proposal?.status} onChange={e => updateStatus(e.target.value)}
                className="bg-fp-inset text-fp-text border border-fp-border rounded-lg px-2.5 py-1.5 text-xs font-semibold focus:outline-none">
                {['Draft', 'Sent', 'Won', 'Lost'].map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            ) : (
              <span className="bg-fp-inset text-fp-muted border border-fp-border rounded-lg px-2.5 py-1.5 text-xs font-semibold">{proposal?.status}</span>
            )}

            <button onClick={() => setShowShareModal(true)}
              className="bg-fp-inset text-fp-muted hover:text-fp-text px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-fp-border transition-colors flex items-center gap-1">
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"/>
              </svg>
              Deal team{collaborators.length > 0 ? ` (${collaborators.length + 1})` : ''}
            </button>

            {menuItems.length > 0 && (
              <div className="relative" ref={menuRef}>
                <button onClick={() => setShowMenu(v => !v)}
                  className="bg-fp-inset text-fp-muted hover:text-fp-text px-2 py-1.5 rounded-lg text-xs border border-fp-border transition-colors">
                  ⋯
                </button>
                {showMenu && (
                  <div className="absolute right-0 top-full mt-1 bg-fp-card border border-fp-border rounded-xl shadow-xl z-50 min-w-[160px] py-1 overflow-hidden">
                    {menuItems.map((item, i) => (
                      <button key={i} onClick={() => { item.action(); setShowMenu(false) }}
                        className={`w-full text-left px-4 py-2 text-xs font-semibold transition-colors hover:bg-fp-hover ${
                          item.danger ? 'text-red-400 hover:text-red-300' : 'text-fp-text'
                        }`}>
                        {item.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Won — linked order chip (manufacturers) */}
          {proposal?.status === 'Won' && (linkedOrder || onCreateOrder) && (
            linkedOrder ? (
              <a href={`/orders?open=${linkedOrder.id}`}
                className="text-green-400 text-xs font-semibold hover:underline">
                View Order ({linkedOrder.order_number}) →
              </a>
            ) : (
              <button onClick={onCreateOrder}
                className="text-[#C8622A] text-xs font-semibold hover:underline">
                + Create Order
              </button>
            )
          )}

          {/* Won — linked job chip */}
          {proposal?.status === 'Won' && (
            linkedJob ? (
              <a href={`/jobs/${linkedJob.id}`}
                className="text-green-400 text-xs font-semibold hover:underline">
                View Job ({linkedJob.job_number}) →
              </a>
            ) : onCreateJob ? (
              <button onClick={onCreateJob}
                className="text-[#C8622A] text-xs font-semibold hover:underline">
                + Create Job
              </button>
            ) : null
          )}

          {/* Proposal Sent — sits below stage */}
          <button
            type="button"
            disabled={isLocked}
            onClick={() => !isLocked && updateStatus(isSent ? 'Draft' : 'Sent')}
            title={isLocked ? 'Status locked' : isSent ? 'Unmark as sent' : 'Mark as sent — arms follow-up emails'}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
              isSent ? 'bg-blue-500/20 border-blue-500/40 text-blue-400' : 'bg-fp-inset border-fp-border text-fp-muted hover:text-fp-text'
            } ${isLocked ? 'opacity-60 cursor-default' : 'cursor-pointer'}`}>
            <span className={`w-3 h-3 rounded border flex items-center justify-center shrink-0 ${
              isSent ? 'bg-blue-500 border-blue-500' : 'border-current'
            }`}>
              {isSent && <svg viewBox="0 0 10 8" className="w-2 h-2 text-white" fill="none" stroke="currentColor" strokeWidth="2"><path d="M1 4l3 3 5-6"/></svg>}
            </span>
            Proposal Sent
          </button>
          {isSent && (
            <div className="flex items-center gap-1 mt-1">
              {canEdit ? (
                <input
                  type="date"
                  value={proposal?.sent_at ? proposal.sent_at.slice(0, 10) : ''}
                  onChange={e => updateSentAt?.(e.target.value)}
                  className="bg-transparent text-blue-400/70 text-[11px] border-none outline-none cursor-pointer w-[120px]"
                  title="Sent date — used for MTD/QTD/YTD filtering"
                />
              ) : (
                proposal?.sent_at && <span className="text-blue-400/70 text-[11px]">{proposal.sent_at.slice(0, 10)}</span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* License / billing address strip */}
      {(profile?.bill_to_address || profile?.license_number) && (
        <div className="flex items-center gap-4 mt-3 pt-3 border-t border-fp-border/40 flex-wrap">
          {profile?.bill_to_address && (
            <span className="text-fp-muted text-xs">
              {profile.bill_to_address}{profile.bill_to_city ? `, ${profile.bill_to_city}` : ''}{profile.bill_to_state ? `, ${profile.bill_to_state}` : ''}{profile.bill_to_zip ? ` ${profile.bill_to_zip}` : ''}
            </span>
          )}
          {profile?.license_number && <span className="text-fp-muted text-xs">License #: {profile.license_number}</span>}
        </div>
      )}

      {/* KPI row — Deal Amount + Margin */}
      <div className="flex flex-wrap gap-2 mt-4">
        <div className="flex flex-col gap-1 bg-fp-inset border border-fp-border rounded-lg px-4 py-3 min-w-[150px] focus-within:border-fp-brand/40 hover:border-fp-border/80 transition-colors">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-fp-muted/70 select-none">Deal Amount</span>
          {canEdit ? (
            <div className="flex items-center gap-0.5">
              {!dealAmountFocused && <span className="text-[#C8622A] text-xl font-bold select-none">$</span>}
              <input
                type={dealAmountFocused ? 'number' : 'text'}
                min="0" step="0.01"
                value={dealAmountFocused
                  ? dealAmountDraft
                  : (dealAmountDraft !== '' ? Number(dealAmountDraft).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '')}
                placeholder="0.00"
                onChange={e => { setDealAmountDraft(e.target.value); setDealAmountDirty(true) }}
                onFocus={() => setDealAmountFocused(true)}
                onBlur={e => {
                  setDealAmountFocused(false)
                  if (dealAmountDirty && e.target.value !== '') { onSaveDealAmount?.(parseFloat(e.target.value) || 0); setDealAmountDirty(false) }
                }}
                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { const v = proposal != null ? (proposal.subtotal_value ?? proposal.proposal_value) : null; setDealAmountDraft(v != null ? String(v) : ''); setDealAmountDirty(false); setDealAmountFocused(false); e.currentTarget.blur() } }}
                className="bg-transparent text-[#C8622A] text-xl font-bold focus:outline-none placeholder-fp-muted/30 w-full" />
            </div>
          ) : (
            <span className="text-[#C8622A] text-xl font-bold">
              {dealDisplayVal != null ? `$${Number(dealDisplayVal).toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—'}
            </span>
          )}
        </div>

        {profile?.organizations?.org_type === 'manufacturer' ? (
          // Manufacturers: net (dealer price) is the deal amount; MSRP is the list value beside it
          <div className="flex flex-col gap-1 bg-fp-inset border border-fp-border rounded-lg px-4 py-3 min-w-[100px]">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-fp-muted/70 select-none">MSRP</span>
            <span className="text-xl font-bold text-fp-muted tabular-nums">
              {Number(proposal?.msrp_total) > 0 ? `$${Number(proposal.msrp_total).toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—'}
            </span>
          </div>
        ) : (
        <div className="flex flex-col gap-1 bg-fp-inset border border-fp-border rounded-lg px-4 py-3 min-w-[100px]">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-fp-muted/70 select-none">Margin</span>
          <span className="text-xl font-bold text-fp-brand">
            {proposal?.total_gross_margin_percent ? `${proposal.total_gross_margin_percent.toFixed(1)}%` : '—'}
          </span>
        </div>
        )}
      </div>

      {/* Reference fields — secondary row */}
      <div className="flex flex-wrap gap-2 mt-3 pt-3 border-t border-fp-border/40">

        <Cell label="Rep" className="min-w-[120px]">
          {isAdmin && onUpdateRep && orgProfiles?.length > 0 ? (
            <select value={proposal?.user_id || ''} onChange={e => { const p = orgProfiles.find(o => o.id === e.target.value); if (p) onUpdateRep(p) }}
              className="bg-transparent text-fp-text text-sm font-medium focus:outline-none cursor-pointer appearance-none w-full">
              {orgProfiles.map(p => <option key={p.id} value={p.id}>{p.full_name}</option>)}
            </select>
          ) : (
            <span className="text-fp-text text-sm font-medium">{proposal?.rep_name || '—'}</span>
          )}
          {proposal?.rep_title && <span className="text-[11px] text-fp-muted leading-none">{proposal.rep_title}</span>}
        </Cell>

        <Cell label="Quote #" className="min-w-[100px]">
          {canEdit ? (
            <input type="text" value={quoteDraft} placeholder="—"
              onChange={e => { setQuoteDraft(e.target.value); setQuoteNumberError('') }}
              onBlur={e => saveQuoteNumber(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setQuoteDraft(proposal?.quote_number ?? ''); setQuoteNumberError(''); e.currentTarget.blur() } }}
              className={inputCls} />
          ) : (
            <span className="text-fp-text text-sm font-medium">{proposal?.quote_number || '—'}</span>
          )}
          {quoteNumberError && <span className="text-red-400 text-[10px] leading-tight">{quoteNumberError}</span>}
        </Cell>

        <Cell label="Contract #" className="min-w-[100px]">
          {canEdit ? (
            <input type="text" value={contractDraft} placeholder="—"
              onChange={e => setContractDraft(e.target.value)}
              onBlur={e => saveContractNumber(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setContractDraft(proposal?.contract_number ?? ''); e.currentTarget.blur() } }}
              className={inputCls} />
          ) : (
            <span className="text-fp-text text-sm font-medium">{proposal?.contract_number || '—'}</span>
          )}
        </Cell>

        <Cell label="Close Date" className="min-w-[120px]">
          {canEdit ? (
            <input type="date" value={proposal?.close_date || ''} onChange={e => updateCloseDate(e.target.value)}
              className={`${inputCls} cursor-pointer`} />
          ) : (
            <span className="text-fp-text text-sm font-medium">{proposal?.close_date || '—'}</span>
          )}
          {closeStatus && <span className={`block text-xs mt-0.5 ${closeStatus.overdue ? 'text-red-400 font-semibold' : 'text-fp-muted'}`}>{closeStatus.label}</span>}
        </Cell>

        <Cell label="Quote Expires" className="min-w-[130px]">
          {canEdit ? (
            <input type="date" value={proposal?.quote_expires_at || ''} onChange={e => updateQuoteExpiry?.(e.target.value)}
              className={`${inputCls} cursor-pointer`} />
          ) : (
            <span className="text-fp-text text-sm font-medium">{proposal?.quote_expires_at || '—'}</span>
          )}
        </Cell>

        {/* Manufacturers: how the customer wants it shipped; carries over to the order when Won */}
        {requestedShipping !== null && requestedShipping !== undefined && updateRequestedShipping && (
          <Cell label="Requested Shipping" className="min-w-[130px]">
            {canEdit ? (
              <select value={requestedShipping} onChange={e => updateRequestedShipping(e.target.value)}
                className="bg-transparent text-fp-text text-sm font-medium focus:outline-none w-full cursor-pointer">
                <option value="">—</option>
                {SHIP_METHODS.map(m => <option key={m} value={m}>{m}</option>)}
                {requestedShipping && !SHIP_METHODS.includes(requestedShipping) && <option value={requestedShipping}>{requestedShipping}</option>}
              </select>
            ) : (
              <span className="text-fp-text text-sm font-medium">{requestedShipping || '—'}</span>
            )}
          </Cell>
        )}


        <Cell label="Industry" className="min-w-[110px]">
          {canEdit && updateIndustry ? (
            <select value={proposal?.industry || ''} onChange={e => updateIndustry(e.target.value)}
              className="bg-transparent text-fp-text text-sm font-medium focus:outline-none w-full cursor-pointer">
              <option value="">—</option>
              {['Security','Audio/Visual','IT','Fire','Manufacturing Partner','Distributor','Sub-Contractor','Residential','Commercial','Other'].map(ind => (
                <option key={ind} value={ind}>{ind}</option>
              ))}
            </select>
          ) : (
            <span className="text-fp-text text-sm font-medium">{proposal?.industry || '—'}</span>
          )}
        </Cell>

        <Cell label="Tax" className="min-w-[85px]">
          {canEdit ? (
            <button onClick={() => updateTaxExempt(!proposal?.tax_exempt)}
              className={`text-sm font-semibold text-left transition-colors ${proposal?.tax_exempt ? 'text-green-500' : 'text-fp-text hover:text-fp-muted'}`}>
              {proposal?.tax_exempt ? 'Exempt' : 'Taxable'}
            </button>
          ) : (
            <span className={`text-sm font-semibold ${proposal?.tax_exempt ? 'text-green-500' : 'text-fp-muted'}`}>
              {proposal?.tax_exempt ? 'Exempt' : 'Taxable'}
            </span>
          )}
        </Cell>

        {!proposal?.tax_exempt && (
          <Cell label="Tax Rate" className="min-w-[80px]">
            {canEdit ? (
              <input type="number" step="0.01" placeholder="8.5" value={taxRateDraft}
                onChange={e => setTaxRateDraft(e.target.value)}
                onBlur={e => updateTaxRate(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
                className={inputCls} />
            ) : (
              <span className="text-fp-text text-sm font-medium">{proposal?.tax_rate ? `${proposal.tax_rate}%` : '—'}</span>
            )}
          </Cell>
        )}

      </div>
    </div>
  )
}

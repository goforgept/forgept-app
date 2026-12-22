const DocIcon = ({ className = 'w-3 h-3' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" />
  </svg>
)

// Part number that opens its spec sheet in a new tab (plain text when there's no link)
export function SpecPart({ partNumber, url, className = '' }) {
  if (!partNumber) return null
  if (!url) return <span className={className}>{partNumber}</span>
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={e => e.stopPropagation()}
      title="Open spec sheet"
      className={`${className} inline-flex items-center gap-1 text-blue-500 hover:text-blue-400 hover:underline`}
    >
      {partNumber}<DocIcon />
    </a>
  )
}

// Small icon button next to a Part # input
export function SpecIcon({ url }) {
  if (!url) return null
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" title="Open spec sheet" aria-label="Open spec sheet"
      onClick={e => e.stopPropagation()}
      className="shrink-0 text-blue-500 hover:text-blue-400 p-1">
      <DocIcon className="w-3.5 h-3.5" />
    </a>
  )
}

// "Spec" tag for product search results
export function SpecTag({ url }) {
  if (!url) return null
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" title="Open spec sheet" onClick={e => e.stopPropagation()}
      className="inline-flex items-center gap-1 text-xs px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-500 hover:bg-blue-500/25">
      <DocIcon />Spec
    </a>
  )
}

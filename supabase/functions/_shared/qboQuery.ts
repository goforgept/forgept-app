// Escape a value for a QuickBooks query string literal ('...').
// Backslashes first, then quotes, so a trailing "\" can't escape the closing quote.
export const qboEscape = (value: unknown): string =>
  String(value ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'")

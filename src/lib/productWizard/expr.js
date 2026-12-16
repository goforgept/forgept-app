// Product Wizard quantity expressions.
// Allowed: non-negative numbers, question refs (Q1, q12 …), + - * /, parentheses and ROUNDUP(expr) (= ceil).
// Hand-written tokenizer + recursive-descent parser — never eval / new Function. Pure: no DOM, no Supabase,
// so the same file can run in the browser, in tests, or in a Deno edge function.

export class WizardParseError extends Error {}

const MAX_LEN = 500
const MAX_DEPTH = 40

function tokenize(src) {
  const tokens = []
  let i = 0
  while (i < src.length) {
    const c = src[i]
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue }
    if ('+-*/()'.includes(c)) { tokens.push({ t: c }); i++; continue }
    const num = /^\d+(\.\d+)?|^\.\d+/.exec(src.slice(i))
    if (num) { tokens.push({ t: 'num', v: parseFloat(num[0]) }); i += num[0].length; continue }
    const q = /^q(\d+)/i.exec(src.slice(i))
    if (q && !/[a-z0-9_]/i.test(src[i + q[0].length] || '')) { tokens.push({ t: 'ref', v: `Q${parseInt(q[1], 10)}` }); i += q[0].length; continue }
    const fn = /^roundup\b/i.exec(src.slice(i))
    if (fn) { tokens.push({ t: 'roundup' }); i += fn[0].length; continue }
    throw new WizardParseError(`Unexpected "${src.slice(i, i + 12)}" in quantity`)
  }
  return tokens
}

/** Parse a quantity expression into a small AST. Throws WizardParseError with a readable message. */
export function parseQty(text) {
  let src = String(text ?? '').trim()
  if (src.startsWith('=')) src = src.slice(1).trim()
  if (!src) throw new WizardParseError('Quantity is empty')
  if (src.length > MAX_LEN) throw new WizardParseError('Quantity is too long')
  const tokens = tokenize(src)
  let pos = 0
  const peek = () => tokens[pos]
  const take = (t) => {
    const tok = tokens[pos]
    if (!tok || tok.t !== t) throw new WizardParseError(t === ')' ? 'Missing ")" in quantity' : `Expected "${t}" in quantity`)
    pos++
    return tok
  }
  const expr = (depth) => {
    if (depth > MAX_DEPTH) throw new WizardParseError('Quantity is nested too deeply')
    let node = term(depth)
    while (peek() && (peek().t === '+' || peek().t === '-')) {
      const op = tokens[pos++].t
      node = { op, a: node, b: term(depth) }
    }
    return node
  }
  const term = (depth) => {
    let node = factor(depth)
    while (peek() && (peek().t === '*' || peek().t === '/')) {
      const op = tokens[pos++].t
      node = { op, a: node, b: factor(depth) }
    }
    return node
  }
  const factor = (depth) => {
    const tok = peek()
    if (!tok) throw new WizardParseError('Quantity ends unexpectedly')
    if (tok.t === 'num') { pos++; return { num: tok.v } }
    if (tok.t === 'ref') { pos++; return { ref: tok.v } }
    if (tok.t === 'roundup') { pos++; take('('); const inner = expr(depth + 1); take(')'); return { fn: 'roundup', a: inner } }
    if (tok.t === '(') { pos++; const inner = expr(depth + 1); take(')'); return inner }
    throw new WizardParseError(`Unexpected "${tok.t}" in quantity`)
  }
  const ast = expr(0)
  if (pos < tokens.length) throw new WizardParseError(`Unexpected "${tokens[pos].t === 'num' ? tokens[pos].v : tokens[pos].t}" in quantity`)
  return ast
}

/** Question keys referenced by an AST, e.g. Set{'Q2','Q5'}. */
export function qtyRefs(ast, out = new Set()) {
  if (!ast) return out
  if (ast.ref) out.add(ast.ref)
  if (ast.a) qtyRefs(ast.a, out)
  if (ast.b) qtyRefs(ast.b, out)
  return out
}

/** Evaluate an AST. getNumber(key) returns the numeric answer (0 if unanswered). Divide by zero → 0. */
export function evalQty(ast, getNumber) {
  if (ast.num != null) return ast.num
  if (ast.ref) { const n = Number(getNumber(ast.ref)); return Number.isFinite(n) ? n : 0 }
  if (ast.fn === 'roundup') return Math.ceil(snap(evalQty(ast.a, getNumber)))
  const a = evalQty(ast.a, getNumber), b = evalQty(ast.b, getNumber)
  switch (ast.op) {
    case '+': return a + b
    case '-': return a - b
    case '*': return a * b
    case '/': return b === 0 ? 0 : a / b
    default: return 0
  }
}

/** Trim floating-point noise (e.g. 0.1*3) before rounding up. */
export const snap = (n) => Math.round(n * 1e9) / 1e9

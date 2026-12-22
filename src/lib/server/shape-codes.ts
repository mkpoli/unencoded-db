// Compositional IDS → shape-code derivation.
// Derived codes are inferred from IDS structure, never attested claims.
import { compatibilitySequences, isNode, parse, type IdsPart } from 'ids-input'
import shapeTables from '../data/shape-tables.json'
import { encodeZhengma, compactZhengmaRoots } from './zhengma'
import { SHAPE_METHOD_INFO, type DerivedShapeCode } from '../shape-codes'

const composeKeepingShapes = (text: string) => compatibilitySequences(text).normalize('NFC')
const radicalEquivalent = (char: string) => {
  const cp = char.codePointAt(0) ?? 0
  return cp >= 0x2F00 && cp <= 0x2FD5 ? char.normalize('NFKC') : char
}

export type Tables = {
  zm?: Record<string, string>
  array?: Record<string, string>
  dayi?: Record<string, string>
  fcOuter: Record<string, string>
  fcInner: Record<string, string>
  componentIds: Record<string, string>
  cjHead: Record<string, string>
  cjBody: Record<string, string>
  stPos: Record<string, string>
  wbStructure: Record<string, string>
  wbLast: Record<string, string>
  wbPos?: Record<string, string>
  wbRight: Record<string, string>
  fc: Record<string, string>
  fcL: Record<string, string>
  fcR: Record<string, string>
  fcT: Record<string, string>
  fcB: Record<string, string>
  cj: Record<string, string>
  wb: Record<string, string>
  as: Record<string, string>
  asL: Record<string, string>
  asR: Record<string, string>
  st: Record<string, string>
}
export function createDeriver(T: Tables) {

const CJ_RADICAL: Record<string, string> = {
  '氵': 'e', '⺡': 'e', '扌': 'q', '⺘': 'q', '亻': 'o', '艹': 't', '⺾': 't', '⺿': 't',
  '辶': 'y', '⻌': 'y', '⻍': 'y', '⻎': 'y', '阝': 'nl', '⻖': 'nl', '⻏': 'nl',
  '犭': 'kh', '⺨': 'kh', '礻': 'if', '⺭': 'if', '衤': 'l', '⻂': 'l',
  '忄': 'p', '⺖': 'p', '灬': 'f', '⺣': 'f', '⺮': 'h', '⺼': 'b', '⺩': 'mg', '⻊': 'rm',
  '釒': 'c', '⻐': 'c', '飠': 'oi', '⻞': 'oi', '⻟': 'oi', '⻝': 'oi', '訁': 'yr', '糹': 'vf',
  '刂': 'ln', '⺉': 'ln', '攵': 'ok', '⺙': 'ok', '彡': 'hhh', '宀': 'j', '广': 'i', '厂': 'm',
  '疒': 'k', '尸': 's', '囗': 'w', '門': 'an', '凵': 'u', '匚': 's', '勹': 'p', '冂': 'b',
  '冖': 'b', '⺆': 'b', '⺈': 'n', '⺤': 'b', '⺥': 'b', '⺫': 'wl', '⺱': 'wl', '⺲': 'wl', '⺳': 'wl',
  '⻗': 'mb', '⻃': 'mw', '⻄': 'mw', '讠': 'iv', '⻈': 'iv', '钅': 'op', '纟': 'vm',
  '⻠': 'nv', '⻢': 'sqsm', '⻥': 'nwm', '⻦': 'pym', '门': 'ls', '⻔': 'ls',
  '⺧': 'hq', '⺶': 'tq', '⺸': 'tq', '⺹': 'jkp', '廴': 'nk', '彳': 'ho',
  '夂': 'he', '夊': 'he', '屮': 'u', '巛': 'vvv', '彐': 'sm', '⺕': 'sm', '⺔': 'sm',
  '⺒': 'su', '⺓': 'vi', '⺐': 'iku', '⺎': 'iku', '⺋': 'sl', '卩': 'sl',
}

const FC_RADICAL: Record<string, string> = {
  '氵': '3010', '⺡': '3010', '扌': '5000', '⺘': '5000', '亻': '2020', '艹': '4400', '⺾': '4400', '⺿': '4400',
  '辶': '3030', '⻌': '3030', '⻍': '3030', '⻎': '3030', '廴': '1040',
  '阝': '7020', '⻖': '7020', '⻏': '7020', '讠': '3070', '⻈': '3070', '钅': '8070', '纟': '2010',
  '犭': '4020', '⺨': '4020', '礻': '3020', '⺭': '3020', '衤': '3020', '⻂': '3020',
  '忄': '9000', '⺖': '9000', '灬': '0033', '⺣': '0033', '⺮': '8800', '⺼': '7020', '⺩': '1010', '⻊': '6010',
  '釒': '8010', '⻐': '8010', '飠': '8070', '⻞': '8070', '⻟': '8070', '訁': '0060', '糹': '2090',
  '刂': '0200', '⺉': '0200', '攵': '2840', '⺙': '2840', '彡': '2020', '宀': '3000',
  '广': '0020', '厂': '7120', '疒': '0010', '尸': '7720', '户': '3020', '戶': '3020',
  '囗': '6000', '門': '7700', '门': '3700', '⻔': '3700', '鬥': '7700', '凵': '2277', '匚': '7171',
  '勹': '2722', '冂': '7722', '冖': '3700', '⺆': '7722', '⺈': '2700', '⺤': '2020', '⺥': '2020',
  '⺫': '6000', '⺱': '6000', '⺲': '6000', '⺳': '6000', '⻗': '1000', '⻃': '1060', '⻄': '1060',
}

const SHIBIE: Record<string, readonly [string, string, string]> = {
  h: ['g', 'f', 'd'],
  s: ['h', 'j', 'k'],
  p: ['t', 'r', 'e'],
  n: ['y', 'u', 'i'],
  z: ['n', 'b', 'v'],
}

const STROKE_TO_DIGIT: Record<string, string> = { h: '1', s: '2', p: '3', n: '4', z: '5' }

const normLeaf = (ch: string) => radicalEquivalent(ch)
const ends = (code: string, n: number) => code.length <= n ? code : code.slice(0, n - 1) + code.at(-1)
// Expand only missing references. No target character or whole-IDS code lookup is used.
function expandMissing(node: IdsPart, known: (ch: string, pos: string) => boolean, depth = 0, budget = { remaining: 512 }, pos = ''): IdsPart {
  if (depth >= 12 || --budget.remaining < 0) return node
  if (typeof node === 'string') {
    if (known(node,pos) || known(normLeaf(node),pos)) return node
    const ids = T.componentIds?.[node] ?? T.componentIds?.[normLeaf(node)]
    if (!ids) return node
    const p = parse(ids)
    return !p.problem && p.tree ? expandMissing(p.tree, known, depth + 1, budget, pos) : node
  }
  return isNode(node) ? { ...node, parts: node.parts.map((p,i) => expandMissing(p, known, depth + 1, budget, node.op + i)) } : node
}
const delayed = (raw: string) => !!raw && '辶⻌⻍⻎廴'.includes(raw)


function fcPosCode(node: IdsPart, pos: 'full' | 'L' | 'R' | 'T' | 'B'): string | null {
  if (typeof node === 'string') {
    const c = normLeaf(node)
    if (pos === 'L' && (T.fcL[node] ?? T.fcL[c])) return T.fcL[node] ?? T.fcL[c]
    if (pos === 'R' && (T.fcR[node] ?? T.fcR[c])) return T.fcR[node] ?? T.fcR[c]
    if (pos === 'T' && (T.fcT[node] ?? T.fcT[c])) return T.fcT[node] ?? T.fcT[c]
    if (pos === 'B' && (T.fcB[node] ?? T.fcB[c])) return T.fcB[node] ?? T.fcB[c]
    const base = T.fc[node] ?? T.fc[c] ?? FC_RADICAL[node] ?? FC_RADICAL[c]
    if (!base) return null
    if (pos === 'full') return base
    if (pos === 'L') return base[0] + base[2]
    if (pos === 'R') return (base[1] === '0' ? base[0] : base[1]) + (base[3] === '0' ? base[2] : base[3])
    if (pos === 'T') return base[0] + base[1]
    return base[2] + base[3]
  }
  if (!isNode(node)) return null
  const full = deriveFourCorner(node)
  if (!full) return null
  if (pos === 'full') return full
  if (pos === 'L') return full[0] + full[2]
  if (pos === 'R') return (full[1] === '0' ? full[0] : full[1]) + (full[3] === '0' ? full[2] : full[3])
  if (pos === 'T') return full[0] + full[1]
  return full[2] + full[3]
}

function deriveFourCorner(node: IdsPart): string | null {
  if (typeof node === 'string') return fcPosCode(node, 'full')
  if (!isNode(node)) return null
  const { op, parts } = node
  const firstRaw = typeof parts[0] === 'string' ? normLeaf(parts[0]) : ''
  if (op === '⿰' && parts.length === 2) {
    const l = fcPosCode(parts[0], 'L'), r = fcPosCode(parts[1], 'R')
    return l && r ? l[0] + r[0] + l[1] + r[1] : null
  }
  if (op === '⿲' && parts.length === 3) {
    const l = fcPosCode(parts[0], 'L'), r = fcPosCode(parts[2], 'R')
    return l && r ? l[0] + r[0] + l[1] + r[1] : null
  }
  if (op === '⿱' && parts.length === 2) {
    const t = fcPosCode(parts[0], 'T'), b = fcPosCode(parts[1], 'B')
    return t && b ? t + b : null
  }
  if (op === '⿳' && parts.length === 3) {
    const t = fcPosCode(parts[0], 'T'), b = fcPosCode(parts[2], 'B')
    return t && b ? t + b : null
  }
  const p0 = deriveFourCorner(parts[0])
  const p1 = parts[1] ? deriveFourCorner(parts[1]) : null
  if (!p0 || !p1) return null
  const inside = typeof parts[1] === 'string' ? parts[1] : ''
  const outer = T.fcOuter?.[op + firstRaw], inner = T.fcInner?.[op + inside]
  switch (op) {
    case '⿴': return firstRaw && '囗門门⻔鬥'.includes(firstRaw)
      ? (outer ?? p0.slice(0,2)) + (inner ?? fcPosCode(parts[1], 'B')) : p0
    case '⿵': return (outer ?? p0.slice(0,2)) + (inner ?? fcPosCode(parts[1], 'B'))
    case '⿶': return (inner ?? p1.slice(0,2)) + (outer ?? p0.slice(2))
    case '⿷': return outer ?? p0
    case '⿸': {
      const bottom = fcPosCode(parts[1], 'B')!
      return (outer ?? p0.slice(0,3)) + (inner ?? (bottom[1] === '0' ? bottom[0] : bottom[1]))
    }
    case '⿹': {
      const rim = outer ?? p0[0] + p0[1] + p0[3]
      return rim[0] + rim[1] + (inner ?? p1[2]) + rim[2]
    }
    case '⿺':
      if (firstRaw && '辶⻌⻍⻎'.includes(firstRaw)) return '3' + (p1[1] === '0' ? p1[0] : p1[1]) + '30'
      if (firstRaw === '廴') return '1' + (p1[1] === '0' ? p1[0] : p1[1]) + '40'
      return (inner ?? p1.slice(0,2)) + (outer ?? p0.slice(2))
    case '⿻': return p0[0] + p0[1] + p1[2] + p1[3]
    default: return null
  }
}

type CjNode = { code: string; split: boolean; tail?: string; sub?: [CjNode, CjNode] }
function deriveCangjie(node: IdsPart): CjNode | null {
  if (typeof node === 'string') {
    const c = normLeaf(node)
    const code = CJ_RADICAL[node] ?? T.cj[node] ?? CJ_RADICAL[c] ?? T.cj[c] ?? T.cjBody?.[node] ?? T.cjHead?.[node] ?? T.cjBody?.[c] ?? T.cjHead?.[c]
    return code ? { code, split: false } : null
  }
  if (!isNode(node)) return null
  const ps = node.parts.map(deriveCangjie)
  if (ps.some(p => !p)) return null
  const parts = ps as CjNode[]
  if (node.op === '⿻') return { code: ends(parts.map(p => p.code).join(''), 4), split: false }
  if (parts.length === 2) {
    const [a, b] = parts
    const rawHead = typeof node.parts[0] === 'string' ? node.parts[0] : ''
    const head = T.cjHead?.[rawHead] ?? ends(a.code, 2)
    let body: string
    if (b.split && b.sub) {
      const [b1, b2] = b.sub
      const sh = ends(b1.code, 2)
      const sb = sh.length === 1
        ? (b2.code.length <= 2 ? b2.code : b2.code[0] + (b2.tail ?? b2.code.at(-1)))
        : b2.tail ?? b2.code.at(-1)
      body = sh + sb
    } else {
      body = b.code.length <= 3 ? b.code : b.code[0] + b.code[1] + b.code[b.code.length - 1]
    }
    const rawBody = typeof node.parts[1] === 'string' ? node.parts[1] : ''
    body = T.cjBody?.[rawBody] ?? body
    const tail = ['⿴', '⿵', '⿷'].includes(node.op) && ['囗', '冂', '匚'].includes(normLeaf(rawHead)) ? a.code.at(-1) : b.tail
    return { code: head + body, split: true, tail, sub: [a, b] }
  }
  if (parts.length === 3) {
    const [a, b, c] = parts
    const head = a.code.length <= 2 ? a.code : a.code[0] + a.code[a.code.length - 1]
    const sh = b.code.length <= 2 ? b.code : b.code[0] + b.code[b.code.length - 1]
    const sb = sh.length === 1
      ? (c.code.length <= 2 ? c.code : c.code[0] + c.code[c.code.length - 1])
      : c.code[c.code.length - 1]
    return { code: head + sh + sb, split: true, sub: [a, { code: sh + sb, split: true, sub: [b, c] }] }
  }
  return null
}

type WbNode = { roots: string; lastStroke: string }
function wbRootsOf(node: IdsPart, suffix = false, pos = ''): WbNode | null {
  if (typeof node === 'string') {
    const c = normLeaf(node)
    const roots = T.wbPos?.[pos + node] ?? T.wbPos?.[pos + c] ?? (suffix ? T.wbRight?.[node] ?? T.wbRight?.[c] : undefined) ?? T.wb[node] ?? T.wb[c]
    if (!roots) return null
    const st = T.st[node] ?? T.st[c] ?? deriveStrokeLetters(expandMissing(node, c => !!T.st[c]))
    const lastStroke = T.wbLast?.[node] ?? T.wbLast?.[c] ?? ('刀九力七匕乃方万瓦'.includes(c) ? 'z'
      : '戈戋我成咸戊戌戎'.includes(c) ? 'p' : st?.at(-1) ?? '')
    return { roots, lastStroke }
  }
  if (!isNode(node)) return null
  const firstRaw = typeof node.parts[0] === 'string' ? normLeaf(node.parts[0]) : ''
  const reverse = ((node.op === '⿺' && delayed(firstRaw)) || (node.op === '⿶' && firstRaw === '凵')) && node.parts.length === 2
  const nodes = reverse ? [...node.parts].reverse() : node.parts
  const ps = nodes.map((p,i) => wbRootsOf(p, suffix || i > 0, node.op + (reverse ? nodes.length - 1 - i : i)))
  if (ps.some(p => !p)) return null
  const ordered = ps as WbNode[]
  return {
    roots: ordered.map(p => p.roots).join(''),
    // Enclosures use the enclosed part's final stroke for 識別碼.
    lastStroke: node.op === '⿴' || (node.op === '⿺' && delayed(firstRaw))
      ? ordered[reverse ? 0 : 1].lastStroke : ordered[ordered.length - 1].lastStroke,
  }
}

function deriveWubi(node: IdsPart): string | null {
  if (!isNode(node)) return null
  const res = wbRootsOf(node)
  if (!res || !res.roots.length) return null
  const { roots, lastStroke } = res
  if (roots.length >= 4) return roots[0] + roots[1] + roots[2] + roots[roots.length - 1]
  const rawHead = typeof node.parts[0] === 'string' ? normLeaf(node.parts[0]) : ''
  const inferred = T.wbStructure?.[node.op + rawHead]
  const structIdx = inferred !== undefined ? Number(inferred) : node.op === '⿸' && rawHead === '𠂇' ? 1 : (node.op === '⿰' || node.op === '⿲') ? 0 : (node.op === '⿱' || node.op === '⿳') ? 1 : 2
  const shibie = SHIBIE[lastStroke]?.[structIdx]
  if (!shibie && roots.length > 1) return null
  if (roots.length === 3) return roots + shibie
  if (roots.length === 2) return roots + shibie
  return roots
}

// Ashide v5 has two/three-key budgets, including the reversed budgets of lower
// enclosures. Rules: Nakayama, https://ashide.otodo.net/setumei/bunkai.html (2021).
function deriveAshide(node: IdsPart, budget = 5, pos: 'L' | 'R' | 'any' = 'any'): string | null {
  if (typeof node === 'string') {
    const c = normLeaf(node)
    const positional = pos === 'L' ? T.asL[node] ?? T.asL[c] : pos === 'R' ? T.asR[node] ?? T.asR[c] : undefined
    const base = positional ?? T.as[node] ?? T.as[c]
    return base ? ends(base, budget) : null
  }
  if (!isNode(node)) return null
  let parts = node.parts
  const raw = typeof parts[0] === 'string' ? normLeaf(parts[0]) : ''
  const lower = node.op === '⿶' || (node.op === '⿺' && delayed(raw))
  if (lower) parts = [...parts].reverse()
  // Three-part IDS split after the first part, preserving the body boundary.
  const a = parts[0]
  const b: IdsPart = parts.length === 3 ? { ...node, op: node.op === '⿲' ? '⿰' : '⿱', parts: parts.slice(1) } : parts[1]
  if (!a || !b) return null
  if (budget === 2) {
    const first = deriveAshide(a, 5, 'L'), last = deriveAshide(b, 5, 'R')
    return first && last ? first[0] + last.at(-1) : null
  }
  if (budget === 3) {
    const head = deriveAshide(a, 2, 'L')
    const body = deriveAshide(b, 2, 'R')
    return head && body ? head + (head.length === 1 ? body : body.at(-1)) : null
  }
  const head = deriveAshide(a, lower ? 3 : 2, lower ? 'R' : 'L')
  const body = deriveAshide(b, lower ? 2 : 3, lower ? 'L' : 'R')
  return head && body ? head + body : null
}

function deriveStrokeLetters(node: IdsPart, pos = ''): string | null {
  if (typeof node === 'string') {
    const c = normLeaf(node)
    return T.stPos?.[pos + node] ?? T.stPos?.[pos + c] ?? T.st[node] ?? T.st[c] ?? null
  }
  if (!isNode(node)) return null
  const ps = node.parts.map((p, i) => deriveStrokeLetters(p, node.op + i))
  if (ps.some(p => !p)) return null
  const parts = ps as string[]
  const firstRaw = typeof node.parts[0] === 'string' ? normLeaf(node.parts[0]) : ''
  if (node.op === '⿺' && delayed(firstRaw) && parts.length === 2) {
    return parts[1] + parts[0]
  }
  if (node.op === '⿴' && firstRaw === '囗') return parts[0].slice(0, -1) + parts[1] + parts[0].slice(-1)
  if (node.op === '⿷' && '匚匸'.includes(firstRaw) && firstRaw) return parts[0][0] + parts[1] + parts[0].slice(1)
  if (node.op === '⿶' && firstRaw === '凵') return parts[1] + parts[0]
  // Overlap can share strokes; concatenation invents extra strokes.
  if (node.op === '⿻') return null
  return parts.join('')
}

function deriveStrokeDigits(node: IdsPart): string | null {
  const letters = deriveStrokeLetters(node)
  if (!letters) return null
  let digits = ''
  for (const ch of letters) {
    const d = STROKE_TO_DIGIT[ch]
    if (!d) return null
    digits += d
  }
  return digits.length <= SHAPE_METHOD_INFO.stroke.maxLen ? digits : digits.slice(0, SHAPE_METHOD_INFO.stroke.maxLen)
}

// Array30 and Dayi4 retain the first three roots and the final root. Keeping
// four keys at intermediate nodes preserves exactly the information this needs.
function deriveRootCode(node: IdsPart, method: 'array' | 'dayi'): string | null {
  if (typeof node === 'string') return T[method]?.[node] ?? T[method]?.[normLeaf(node)] ?? null
  if (!isNode(node) || node.op === '⿻') return null
  const parts = node.parts.map(p => deriveRootCode(p, method))
  if (parts.some(p => !p)) return null
  const raw = typeof node.parts[0] === 'string' ? normLeaf(node.parts[0]) : ''
  if ((node.op === '⿺' && delayed(raw)) || (node.op === '⿶' && raw === '凵')) parts.reverse()
  return ends(parts.join(''), 4)
}

// Zhengma orders enclosures outside first, independently of stroke order.
function zhengmaRoots(node: IdsPart): string[] | null {
  if (typeof node === 'string') {
    const roots = T.zm?.[node] ?? T.zm?.[normLeaf(node)]
    return roots ? roots.split(' ') : null
  }
  if (!isNode(node) || node.op === '⿻') return null
  const parts = node.parts.map(zhengmaRoots)
  return parts.some(p => !p) ? null : compactZhengmaRoots((parts as string[][]).flat())
}

/** Derive shape codes for one IDS string. Returns empty array if the IDS cannot be parsed. */
function deriveShapeCodes(ids: string): DerivedShapeCode[] {
  if (ids.length > 4096) return []
  const cleaned = composeKeepingShapes(ids).replace(/\s+/gu, '')
  if (!cleaned) return []
  const parsed = parse(cleaned)
  if (parsed.problem || !parsed.tree) return []
  let nodes = 0
  function supported(node: IdsPart, depth = 0): boolean {
    if (++nodes > 256 || depth > 32) return false
    if (typeof node === 'string') return !!node
    return isNode(node) && '⿰⿱⿲⿳⿴⿵⿶⿷⿸⿹⿺⿻'.includes(node.op) && node.parts.every(p => supported(p, depth + 1))
  }
  if (!supported(parsed.tree)) return []
  const out: DerivedShapeCode[] = []
  const cj = deriveCangjie(expandMissing(parsed.tree, c => !!(T.cj[c] ?? CJ_RADICAL[c] ?? T.cjHead?.[c] ?? T.cjBody?.[c])))?.code
  if (cj) out.push({ method: 'cj5', code: cj })
  const wb = deriveWubi(expandMissing(parsed.tree, (c,pos) => !!(T.wbPos?.[pos+c] ?? T.wb[c])))
  if (wb) out.push({ method: 'wb86', code: wb })
  const fc = deriveFourCorner(expandMissing(parsed.tree, c => !!(T.fc[c] ?? FC_RADICAL[c])))
  if (fc) out.push({ method: '4c', code: fc })
  const as = deriveAshide(expandMissing(parsed.tree, c => !!T.as[c]))
  if (as) out.push({ method: 'ashide', code: as })
  const st = deriveStrokeDigits(expandMissing(parsed.tree, (c,pos) => !!(T.st[c] ?? T.stPos?.[pos+c])))
  if (st) out.push({ method: 'stroke', code: st })
  for (const [method, table] of [['array30', 'array'], ['dayi4', 'dayi']] as const) {
    const code = deriveRootCode(expandMissing(parsed.tree, c => !!T[table]?.[c]), table)
    if (code) out.push({method, code})
  }
  const zmRoots = zhengmaRoots(expandMissing(parsed.tree, c => !!T.zm?.[c]))
  const zm = zmRoots && encodeZhengma(zmRoots)
  if (zm) out.push({method: 'zm', code: zm})
  return out
}

return { deriveShapeCodes, zhengmaRoots: (node: IdsPart) => zhengmaRoots(expandMissing(node, c => !!T.zm?.[c])), cangjie: (node: IdsPart) => deriveCangjie(expandMissing(node, c => !!(T.cj[c] ?? CJ_RADICAL[c] ?? T.cjHead?.[c] ?? T.cjBody?.[c]))), stroke: deriveStrokeLetters, wubiRoots: (node: IdsPart) => wbRootsOf(expandMissing(node, (c,pos) => !!(T.wbPos?.[pos+c] ?? T.wb[c]))) }
}

export const deriveShapeCodes = createDeriver(shapeTables as Tables).deriveShapeCodes

/** Derive deduplicated shape codes across all IDS descriptions of a record. */
export function deriveShapeCodesForIds(idsList: readonly string[]): DerivedShapeCode[] {
  const seen = new Set<string>()
  const out: DerivedShapeCode[] = []
  for (const ids of idsList) {
    for (const item of deriveShapeCodes(ids)) {
      const key = `${item.method}\t${item.code}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push(item)
    }
  }
  return out
}

export type ResolvedShapeCode = DerivedShapeCode & { manual: boolean }

/** Merge manual `shape_code` overrides with IDS-derived codes: manual entries replace derived ones per method. */
export function resolveShapeCodes(idsList: readonly string[], overrides: readonly DerivedShapeCode[] = []): ResolvedShapeCode[] {
  const overriddenMethods = new Set(overrides.map(item => item.method))
  const seen = new Set<string>()
  const out: ResolvedShapeCode[] = []
  for (const item of overrides) {
    const key = `${item.method}\t${item.code}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ ...item, manual: true })
  }
  for (const item of deriveShapeCodesForIds(idsList)) {
    if (overriddenMethods.has(item.method)) continue
    const key = `${item.method}\t${item.code}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ ...item, manual: false })
  }
  return out
}

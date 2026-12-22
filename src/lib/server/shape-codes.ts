// Server-side IDS → shape-code derivation (Cangjie 5, Wubi 86, Four-Corner, Ashide, Five-Stroke).
// Derived codes are inferred from IDS structure, never attested claims.
import { isNode, parse, type IdsPart } from 'ids-input'
import shapeTables from '../data/shape-tables.json'
import { composeKeepingShapes } from '../ids'
import { radicalEquivalent } from '../radicals'
import { SHAPE_METHOD_INFO, type DerivedShapeCode } from '../shape-codes'

type Tables = {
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
const T = shapeTables as Tables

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
  const firstRaw = typeof parts[0] === 'string' ? parts[0] : ''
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
  switch (op) {
    case '⿴': return '囗門门⻔鬥'.includes(firstRaw) ? p0[0] + p0[1] + p1[2] + p1[3] : p0
    case '⿵': return p0[0] + p0[1] + p1[2] + p1[3]
    case '⿶': return p1[0] + p1[1] + p0[2] + p0[3]
    case '⿷': return p0
    case '⿸': return p0[0] + p0[1] + p0[2] + p1[3]
    case '⿹': return p0[0] + p0[1] + p1[2] + p0[3]
    case '⿺':
      if ('辶⻌⻍⻎'.includes(firstRaw)) return '3' + (p1[1] === '0' ? p1[0] : p1[1]) + '30'
      if (firstRaw === '廴') return '1' + (p1[1] === '0' ? p1[0] : p1[1]) + '40'
      return p1[0] + p1[1] + p0[2] + p0[3]
    case '⿻': return p0[0] + p0[1] + p1[2] + p1[3]
    default: return null
  }
}

type CjNode = { code: string; split: boolean; sub?: [string, string] }
function deriveCangjie(node: IdsPart): CjNode | null {
  if (typeof node === 'string') {
    const c = normLeaf(node)
    const code = CJ_RADICAL[node] ?? T.cj[node] ?? CJ_RADICAL[c] ?? T.cj[c]
    return code ? { code, split: false } : null
  }
  if (!isNode(node)) return null
  const ps = node.parts.map(deriveCangjie)
  if (ps.some(p => !p)) return null
  const parts = ps as CjNode[]
  if (parts.length === 2) {
    const [a, b] = parts
    const head = a.code.length <= 2 ? a.code : a.code[0] + a.code[a.code.length - 1]
    let body: string
    if (b.split && b.sub) {
      const [b1, b2] = b.sub
      const sh = b1.length <= 2 ? b1 : b1[0] + b1[b1.length - 1]
      const sb = sh.length === 1
        ? (b2.length <= 2 ? b2 : b2[0] + b2[b2.length - 1])
        : b2[b2.length - 1]
      body = sh + sb
    } else {
      body = b.code.length <= 3 ? b.code : b.code[0] + b.code[1] + b.code[b.code.length - 1]
    }
    return { code: head + body, split: true, sub: [a.code, b.code] }
  }
  if (parts.length === 3) {
    const [a, b, c] = parts
    const head = a.code.length <= 2 ? a.code : a.code[0] + a.code[a.code.length - 1]
    const sh = b.code.length <= 2 ? b.code : b.code[0] + b.code[b.code.length - 1]
    const sb = sh.length === 1
      ? (c.code.length <= 2 ? c.code : c.code[0] + c.code[c.code.length - 1])
      : c.code[c.code.length - 1]
    return { code: head + sh + sb, split: true, sub: [a.code, sh + sb] }
  }
  return null
}

type WbNode = { roots: string; lastStroke: string }
function wbRootsOf(node: IdsPart): WbNode | null {
  if (typeof node === 'string') {
    const c = normLeaf(node)
    const roots = T.wb[node] ?? T.wb[c]
    if (!roots) return null
    const st = T.st[node] ?? T.st[c]
    return { roots, lastStroke: st ? st[st.length - 1] : 'h' }
  }
  if (!isNode(node)) return null
  const ps = node.parts.map(wbRootsOf)
  if (ps.some(p => !p)) return null
  const parts = ps as WbNode[]
  const firstRaw = typeof node.parts[0] === 'string' ? node.parts[0] : ''
  const ordered = (node.op === '⿺' && '辶⻌⻍⻎廴'.includes(firstRaw) && parts.length === 2)
    ? [parts[1], parts[0]]
    : parts
  return {
    roots: ordered.map(p => p.roots).join(''),
    lastStroke: ordered[ordered.length - 1].lastStroke,
  }
}

function deriveWubi(node: IdsPart): string | null {
  if (typeof node === 'string') {
    const c = normLeaf(node)
    return T.wb[node] ?? T.wb[c] ?? null
  }
  if (!isNode(node)) return null
  const res = wbRootsOf(node)
  if (!res || !res.roots.length) return null
  const { roots, lastStroke } = res
  if (roots.length >= 4) return roots[0] + roots[1] + roots[2] + roots[roots.length - 1]
  const structIdx = (node.op === '⿰' || node.op === '⿲') ? 0 : (node.op === '⿱' || node.op === '⿳') ? 1 : 2
  const shibie = SHIBIE[lastStroke]?.[structIdx] ?? 'g'
  if (roots.length === 3) return roots + shibie
  if (roots.length === 2) return roots + shibie
  return roots
}

function deriveAshide(node: IdsPart, pos: 'L' | 'R' | 'any' = 'any'): string | null {
  if (typeof node === 'string') {
    const c = normLeaf(node)
    if (pos === 'L' && (T.asL[node] ?? T.asL[c])) return T.asL[node] ?? T.asL[c]
    if (pos === 'R' && (T.asR[node] ?? T.asR[c])) return T.asR[node] ?? T.asR[c]
    return T.as[node] ?? T.as[c] ?? null
  }
  if (!isNode(node)) return null
  const ps = node.parts.map((p, i) => deriveAshide(p, i === 0 ? 'L' : 'R'))
  if (ps.some(p => !p)) return null
  const joined = (ps as string[]).join('')
  return joined.length <= SHAPE_METHOD_INFO.ashide.maxLen ? joined : joined.slice(0, SHAPE_METHOD_INFO.ashide.maxLen)
}

function deriveStrokeLetters(node: IdsPart): string | null {
  if (typeof node === 'string') {
    const c = normLeaf(node)
    return T.st[node] ?? T.st[c] ?? null
  }
  if (!isNode(node)) return null
  const ps = node.parts.map(deriveStrokeLetters)
  if (ps.some(p => !p)) return null
  const parts = ps as string[]
  const firstRaw = typeof node.parts[0] === 'string' ? node.parts[0] : ''
  if (node.op === '⿺' && '辶⻌⻍⻎廴'.includes(firstRaw) && parts.length === 2) {
    return parts[1] + parts[0]
  }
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

/** Derive shape codes for one IDS string. Returns empty array if the IDS cannot be parsed. */
export function deriveShapeCodes(ids: string): DerivedShapeCode[] {
  const cleaned = composeKeepingShapes(ids).replace(/\s+/gu, '')
  if (!cleaned) return []
  const parsed = parse(cleaned)
  if (parsed.problem || !parsed.tree) return []
  const out: DerivedShapeCode[] = []
  const cj = deriveCangjie(parsed.tree)?.code
  if (cj) out.push({ method: 'cj5', code: cj })
  const wb = deriveWubi(parsed.tree)
  if (wb) out.push({ method: 'wb86', code: wb })
  const fc = deriveFourCorner(parsed.tree)
  if (fc) out.push({ method: '4c', code: fc })
  const as = deriveAshide(parsed.tree)
  if (as) out.push({ method: 'ashide', code: as })
  const st = deriveStrokeDigits(parsed.tree)
  if (st) out.push({ method: 'stroke', code: st })
  return out
}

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

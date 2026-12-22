// Build compact component lookup tables for IDS-based shape-code derivation
// (Four-Corner, Cangjie 5, Wubi 86, Ashide, Five-Stroke) from han-input's pinned cache.
// Usage: bun scripts/build-shape-tables.ts [cache-dir]
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { isNode, parse, type IdsPart } from 'ids-input'

const CACHE = resolve(
  process.argv[2]
    ?? process.env.HAN_INPUT_CACHE
    ?? (existsSync(resolve(import.meta.dirname, '../../han-input/cache')) ? resolve(import.meta.dirname, '../../han-input/cache') : resolve(import.meta.dirname, '../../../han-input/cache')),
)
const OUT = resolve(import.meta.dirname, '../src/lib/data/shape-tables.json')

function mustRead(name: string): Buffer {
  const path = resolve(CACHE, name)
  if (!existsSync(path)) throw new Error(`Missing cache file: ${path}`)
  return readFileSync(path)
}

// 1. Load CHISE IDS tables to discover all IDS components and evaluate derivation accuracy.
const idsFiles = readdirSync(CACHE).filter(f => /^IDS-UCS-.*\.txt$/.test(f)).sort()
if (!idsFiles.length) throw new Error(`No IDS-UCS-*.txt files in ${CACHE}`)

const idsMap = new Map<string, string>()
const componentSet = new Set<string>()
for (const file of idsFiles) {
  for (const line of mustRead(file).toString('utf8').split(/\r?\n/)) {
    if (!line || line.startsWith(';')) continue
    const parts = line.split('\t')
    if (parts.length < 3) continue
    const ch = parts[1], seq = parts[2]
    if (!ch || !seq || seq.includes('&') || seq.includes('？')) continue
    if ([...ch].length === 1 && seq !== ch && !idsMap.has(ch)) idsMap.set(ch, seq)
    for (const c of seq.replace(/[\u2FF0-\u2FFF\u31EF&;A-Za-z0-9\-？\[\]()]/g, '')) {
      if ([...c].length === 1) componentSet.add(c)
    }
  }
}
// Also include CJK Radicals Supplement (2E80–2EFF), Kangxi Radicals (2F00–2FDF), CJK Strokes (31C0–31EF)
for (let cp = 0x2E80; cp <= 0x2FDF; cp++) componentSet.add(String.fromCodePoint(cp))
for (let cp = 0x31C0; cp <= 0x31EF; cp++) componentSet.add(String.fromCodePoint(cp))

const allIdsChars = [...idsMap.keys()]
const testSet = new Set(allIdsChars.filter((_, i) => i % 5 === 0))
const trainSet = new Set(allIdsChars.filter((_, i) => i % 5 !== 0))

const bump = (m: Map<string, Map<string, number>>, k: string, v: string) => {
  let inner = m.get(k)
  if (!inner) { inner = new Map(); m.set(k, inner) }
  inner.set(v, (inner.get(v) ?? 0) + 1)
}
const bestOf = (m: Map<string, Map<string, number>>, minCount = 3, minRatio = 0.5) => {
  const out = new Map<string, string>()
  for (const [k, inner] of m) {
    let bestV = '', bestN = 0, total = 0
    for (const [v, n] of inner) { total += n; if (n > bestN) { bestN = n; bestV = v } }
    if (total >= minCount && bestN / total >= minRatio) out.set(k, bestV)
  }
  return out
}

// 2. Load Four-Corner (4corner.cin)
const fcMap = new Map<string, string[]>()
{
  let inDef = false
  for (const line of mustRead('raw.githubusercontent.com_chinese-opendesktop_cin-tables_HEAD_4corner.cin').toString('utf8').split(/\r?\n/)) {
    if (line.startsWith('%chardef begin')) { inDef = true; continue }
    if (line.startsWith('%chardef end')) { inDef = false; continue }
    if (!inDef || !line) continue
    const [code, ch] = line.trim().split(/\s+/)
    if (!code || !ch || [...ch].length !== 1 || !/^\d{4}$/.test(code)) continue
    const arr = fcMap.get(ch) ?? []
    if (!arr.includes(code)) arr.push(code)
    fcMap.set(ch, arr)
  }
}

// 3. Load Cangjie 5 (base + extended)
const cjMap = new Map<string, string[]>()
for (const file of [
  'raw.githubusercontent.com_rime_rime-cangjie_HEAD_cangjie5.base.dict.yaml',
  'raw.githubusercontent.com_rime_rime-cangjie_HEAD_cangjie5.extended.dict.yaml',
]) {
  let body = false
  for (const line of mustRead(file).toString('utf8').split(/\r?\n/)) {
    if (line === '...') { body = true; continue }
    if (!body || !line || line.startsWith('#')) continue
    const [ch, code] = line.split('\t')
    if (!ch || !code || [...ch].length !== 1 || !/^[a-z]{1,5}$/.test(code)) continue
    const arr = cjMap.get(ch) ?? []
    if (!arr.includes(code)) arr.push(code)
    cjMap.set(ch, arr)
  }
}

// 4. Load Wubi 86
const wbMap = new Map<string, string[]>()
{
  let body = false
  for (const line of mustRead('raw.githubusercontent.com_rime_rime-wubi_HEAD_wubi86.dict.yaml').toString('utf8').split(/\r?\n/)) {
    if (line === '...') { body = true; continue }
    if (!body || !line || line.startsWith('#')) continue
    const [ch, code] = line.split('\t')
    if (!ch || !code || [...ch].length !== 1 || !/^[a-y]{1,4}$/.test(code)) continue
    const arr = wbMap.get(ch) ?? []
    if (!arr.includes(code)) arr.push(code)
    wbMap.set(ch, arr)
  }
}
const wbFull = new Map<string, string>()
for (const [ch, codes] of wbMap) {
  wbFull.set(ch, [...codes].sort((a, b) => b.length - a.length)[0])
}

// 5. Load Ashide v5
const ashideMap = new Map<string, string[]>()
{
  const toKata = (s: string) => s.replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60))
  const text = new TextDecoder('utf-16le').decode(mustRead('ashide050.txt'))
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.startsWith('!') || line.startsWith('\ufeff!')) continue
    const [rawCode, ch] = line.split('\t')
    if (!rawCode || !ch || [...ch].length !== 1) continue
    const base = toKata(rawCode.replace(/[ぁぃぅぇぉ]$/, ''))
    if (!base) continue
    const arr = ashideMap.get(ch) ?? []
    if (!arr.includes(base)) arr.push(base)
    ashideMap.set(ch, arr)
  }
}

// 6. Load Five-Stroke (rime-stroke)
const strokeMap = new Map<string, string>()
{
  let body = false
  for (const line of mustRead('raw.githubusercontent.com_rime_rime-stroke_HEAD_stroke.dict.yaml').toString('utf8').split(/\r?\n/)) {
    if (line === '...') { body = true; continue }
    if (!body || !line || line.startsWith('#')) continue
    const [ch, code] = line.split('\t')
    if (!ch || !code || [...ch].length !== 1 || !/^[hspnz]+$/.test(code)) continue
    if (!strokeMap.has(ch)) strokeMap.set(ch, code)
  }
}

// --- Learn positional Four-Corner pairs (L, R, T, B) ---
const fcPos = { L: new Map<string, Map<string, number>>(), R: new Map<string, Map<string, number>>(), T: new Map<string, Map<string, number>>(), B: new Map<string, Map<string, number>>() }
for (const ch of trainSet) {
  const truth = fcMap.get(ch)?.[0]
  if (!truth) continue
  const p = parse(idsMap.get(ch)!)
  if (p.problem || !isNode(p.tree) || p.tree.parts.length !== 2) continue
  const [a, b] = p.tree.parts
  if (p.tree.op === '⿰') {
    if (typeof a === 'string') bump(fcPos.L, a, truth[0] + truth[2])
    if (typeof b === 'string') bump(fcPos.R, b, truth[1] + truth[3])
  } else if (p.tree.op === '⿱') {
    if (typeof a === 'string') bump(fcPos.T, a, truth[0] + truth[1])
    if (typeof b === 'string') bump(fcPos.B, b, truth[2] + truth[3])
  }
}
const fcL = bestOf(fcPos.L, 3, 0.55)
const fcR = bestOf(fcPos.R, 3, 0.55)
const fcT = bestOf(fcPos.T, 3, 0.55)
const fcB = bestOf(fcPos.B, 3, 0.55)

// --- Learn positional Ashide codes (L, R) ---
const asPos = { L: new Map<string, Map<string, number>>(), R: new Map<string, Map<string, number>>() }
for (const ch of trainSet) {
  const codes = ashideMap.get(ch)
  if (!codes) continue
  const p = parse(idsMap.get(ch)!)
  if (p.problem || !isNode(p.tree) || p.tree.parts.length !== 2) continue
  const [a, b] = p.tree.parts
  const code = codes[0]
  if (typeof a === 'string' && typeof b === 'string') {
    for (const bc of ashideMap.get(b) ?? []) {
      if (code.endsWith(bc) && code.length > bc.length) bump(asPos.L, a, code.slice(0, code.length - bc.length))
    }
    for (const ac of ashideMap.get(a) ?? []) {
      if (code.startsWith(ac) && code.length > ac.length) bump(asPos.R, b, code.slice(ac.length))
    }
  }
}
const asL = bestOf(asPos.L, 2, 0.55)
const asR = bestOf(asPos.R, 2, 0.55)

// --- Learn Wubi 86 component root sequences ---
// Official single-key Wubi 86 roots
const WB86_ROOTS: Record<string, string> = {
  '王': 'g', '一': 'g', '五': 'g', '戋': 'g', '龶': 'g', '⺩': 'g',
  '土': 'f', '士': 'f', '二': 'f', '干': 'f', '十': 'f', '寸': 'f', '雨': 'f', '⻗': 'f', '革': 'f',
  '大': 'd', '犬': 'd', '三': 'd', '羊': 'd', '古': 'd', '石': 'd', '厂': 'd', '𠂇': 'd', '丆': 'd',
  '木': 's', '丁': 's', '西': 's', '覀': 's', '⻄': 's', '⻃': 's',
  '工': 'a', '戈': 'a', '艹': 'a', '⺾': 'a', '⺿': 'a', '廿': 'a', '廾': 'a', '匚': 'a', '七': 'a', '弋': 'a', '东': 'a', '牙': 'a',
  '目': 'h', '上': 'h', '止': 'h', '卜': 'h', '⺫': 'h', '丨': 'h', '虍': 'h', '皮': 'h', '占': 'h',
  '日': 'j', '曰': 'j', '早': 'j', '虫': 'j', '刂': 'j', '⺉': 'j',
  '口': 'k', '川': 'k', '巛': 'k',
  '田': 'l', '甲': 'l', '囗': 'l', '四': 'l', '车': 'l', '車': 'l', '力': 'l', '皿': 'l', '⺲': 'l', '罒': 'l', '⺱': 'l', '⺳': 'l',
  '山': 'm', '由': 'm', '贝': 'm', '貝': 'm', '冂': 'm', '几': 'm', '⺆': 'm', '骨': 'm', '冊': 'm', '册': 'm', '巾': 'm',
  '禾': 't', '竹': 't', '⺮': 't', '丿': 't', '彳': 't', '攵': 't', '⺙': 't', '夂': 't', '夊': 't', '气': 't',
  '白': 'r', '手': 'r', '扌': 'r', '⺘': 'r', '斤': 'r', '丘': 'r', '反': 'r', '瓜': 'r', '⺤': 'r', '⺥': 'r', '爫': 'r', '彡': 'r',
  '月': 'e', '⺼': 'e', '乃': 'e', '用': 'e', '豕': 'e', '舟': 'e', '⺝': 'e', '且': 'e',
  '人': 'w', '亻': 'w', '八': 'w', '入': 'w',
  '金': 'q', '钅': 'q', '釒': 'q', '⻐': 'q', '勺': 'q', '勹': 'q', '犭': 'q', '⺨': 'q', '儿': 'q', '夕': 'q', '氏': 'q', '鱼': 'q', '魚': 'q', '⻥': 'q', '⺈': 'q', '久': 'q', '欠': 'q', '⻆': 'q', '角': 'q', '⻝': 'q', '飠': 'q', '饣': 'q', '⻞': 'q', '⻟': 'q', '⻠': 'q',
  '言': 'y', '訁': 'y', '讠': 'y', '⻈': 'y', '文': 'y', '方': 'y', '广': 'y', '亠': 'y', '丶': 'y', '主': 'y', '永': 'y',
  '立': 'u', '辛': 'u', '六': 'u', '门': 'u', '⻔': 'u', '門': 'u', '疒': 'u', '冫': 'u', '丷': 'u', '丬': 'u', '爿': 'u', '⺶': 'u', '⺸': 'u',
  '水': 'i', '氵': 'i', '⺡': 'i', '小': 'i', '⺌': 'i', '⺍': 'i', '氺': 'i',
  '火': 'o', '灬': 'o', '⺣': 'o', '米': 'o', '业': 'o',
  '之': 'p', '辶': 'p', '⻌': 'p', '⻍': 'p', '⻎': 'p', '廴': 'p', '宀': 'p', '冖': 'p', '礻': 'p', '⺭': 'p', '衤': 'p', '⻂': 'p', '户': 'p', '戶': 'p',
  '已': 'n', '巳': 'n', '己': 'n', '尸': 'n', '心': 'n', '忄': 'n', '⺖': 'n', '羽': 'n', '乙': 'n', '乚': 'n', '乛': 'n', '民': 'n', '眉': 'n', '⺔': 'n',
  '子': 'b', '孑': 'b', '了': 'b', '也': 'b', '凵': 'b', '耳': 'b', '阝': 'b', '⻖': 'b', '⻏': 'b', '卩': 'b', '⺋': 'b', '卪': 'b',
  '女': 'v', '刀': 'v', '九': 'v', '臼': 'v', '彐': 'v', '⺕': 'v',
  '又': 'c', '巴': 'c', '马': 'c', '馬': 'c', '⻢': 'c', '厶': 'c', '矛': 'c', '戏': 'c',
  '母': 'x', '弓': 'x', '匕': 'x', '幺': 'x', '糸': 'x', '糹': 'x', '纟': 'x', '⺓': 'x', '乡': 'x',
}

// Empirically detect the exact root sequence of components appearing on the right of 1-root left radicals!
// If `a` is a 1-root radical (key `ka`) and `ch = ⿰(a, b)` has 4-letter code `ka + r1 + r2 + r3`:
// - If `b` has 2 roots: `r3` is a 識別碼, so `b`'s roots are `r1 + r2`.
// - If `b` has 3+ roots: `b`'s roots are `r1 + r2 + ... + r3` (first 2 + last)!
const wbRightSuffix = new Map<string, Map<string, number>>()
const wbLeftPrefix = new Map<string, Map<string, number>>()
for (const ch of trainSet) {
  const code = wbFull.get(ch)
  if (!code || code.length !== 4) continue
  const p = parse(idsMap.get(ch)!)
  if (p.problem || !isNode(p.tree) || p.tree.parts.length !== 2) continue
  const [a, b] = p.tree.parts
  if (typeof a === 'string' && typeof b === 'string') {
    const ka = WB86_ROOTS[a]
    if (ka && code[0] === ka) {
      // Check if b's own wbFull is 3 letters (2 roots + shibie) or 4 letters
      const bf = wbFull.get(b)
      if (bf && bf.length === 4 && bf.startsWith(code.slice(1, 3))) {
        // code[3] is b's true last root (NOT shibie) whenever b has >=3 roots!
        bump(wbRightSuffix, b, code.slice(1))
      }
    }
    const kb = WB86_ROOTS[b]
    if (kb && code[3] === kb) {
      bump(wbLeftPrefix, a, code.slice(0, 3))
    }
  }
}
const wbLearnedRight = bestOf(wbRightSuffix, 2, 0.6)

// Compute clean root sequence for every component
function wbRootsOf(ch: string, depth = 0): string | null {
  if (WB86_ROOTS[ch]) return WB86_ROOTS[ch]
  const learned = wbLearnedRight.get(ch)
  if (learned) return learned
  const full = wbFull.get(ch)
  if (full) {
    if (full.length === 4 && full[0] === full[1] && full[1] === full[2] && full[2] === full[3]) return full[0]
    if (full.length <= 2) return full
    if (full.length === 3) return full.slice(0, 2) // 2 roots + shibie
    // 4-letter code: check if IDS decomposition gives exact roots
    if (depth < 3) {
      const ids = idsMap.get(ch)
      if (ids) {
        const p = parse(ids)
        if (!p.problem && isNode(p.tree)) {
          const parts = p.tree.parts.map(part => typeof part === 'string' ? wbRootsOf(part, depth + 1) : null)
          if (parts.every(Boolean)) {
            const joined = (parts as string[]).join('')
            if (joined.length >= 2 && joined.length <= 6) return joined.length <= 4 ? joined : joined.slice(0, 3) + joined[joined.length - 1]
          }
        }
      }
    }
    return full
  }
  return null
}

// Assemble compact tables restricted to `componentSet`
const fc: Record<string, string> = {}
const cj: Record<string, string> = {}
const wb: Record<string, string> = {}
const as: Record<string, string> = {}
const st: Record<string, string> = {}

for (const ch of componentSet) {
  const f = fcMap.get(ch)?.[0]
  if (f) fc[ch] = f
  const c = cjMap.get(ch)?.[0]
  if (c) cj[ch] = c
  const w = wbRootsOf(ch)
  if (w) wb[ch] = w
  const a = ashideMap.get(ch)?.[0]
  if (a) as[ch] = a
  const s = strokeMap.get(ch)
  if (s) st[ch] = s
}

const mapToObj = (m: Map<string, string>) => {
  const obj: Record<string, string> = {}
  for (const [k, v] of [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (componentSet.has(k)) obj[k] = v
  }
  return obj
}

const payload = {
  fc,
  fcL: mapToObj(fcL),
  fcR: mapToObj(fcR),
  fcT: mapToObj(fcT),
  fcB: mapToObj(fcB),
  cj,
  wb,
  as,
  asL: mapToObj(asL),
  asR: mapToObj(asR),
  st,
}

const json = JSON.stringify(payload)
writeFileSync(OUT, json)
console.log(`Wrote ${OUT} (${(json.length / 1024).toFixed(1)} KB)`)
console.log({
  components: componentSet.size,
  fc: Object.keys(fc).length,
  fcPos: Object.keys(payload.fcL).length + Object.keys(payload.fcR).length + Object.keys(payload.fcT).length + Object.keys(payload.fcB).length,
  cj: Object.keys(cj).length,
  wb: Object.keys(wb).length,
  as: Object.keys(as).length,
  asPos: Object.keys(payload.asL).length + Object.keys(payload.asR).length,
  st: Object.keys(st).length,
})

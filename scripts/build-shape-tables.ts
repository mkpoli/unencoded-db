// Build compact component tables from pinned sources; held-out labels never enter this module.
// Usage: HAN_INPUT_CACHE=<cache-dir> bun scripts/build-shape-tables.ts
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { isNode, parse, type IdsPart } from 'ids-input'
import { idsMap, componentSet, trainSet, testSet, heldOutLabels, fcMap, cjMap, wbMap, wbFull, ashideMap, strokeMap, bump, bestOf } from './lib/shape-sources'
const outputArg = process.argv.indexOf('--output')
const OUT = outputArg >= 0 ? resolve(process.argv[outputArg + 1]) : resolve(import.meta.dirname, '../src/lib/data/shape-tables.json')
// Keep the evaluation labels out of component dictionaries and every inference step.
for (const ch of heldOutLabels) for (const map of [fcMap, cjMap, wbMap, wbFull, ashideMap, strokeMap]) map.delete(ch)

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

// Correct multi-root shapes that occur in mnemonic names but are not atomic roots.
// Wubi 86 rules and source references: docs/shape-codes.md.
for (const ch of '革羊占骨丘反瓜且魚鱼角欠久氏主永戶户門糸糹乡矛戏飠饣皮早巾牙东冊册舟辛民眉') delete WB86_ROOTS[ch]
Object.assign(WB86_ROOTS, { '彡': 'e', '爫': 'e', '⺤': 'e', '⺥': 'e', '𠆢': 'w', '𠂉': 't', '䒑': 'u', '龴': 'c', '巛': 'v', '糹': 'x', '虍': 'ha', '衤': 'pu', '⻂': 'pu' })
const wbMemo = new Map<string, string | null>()
function wbRootsOf(ch: string, visiting = new Set<string>()): string | null {
  if (WB86_ROOTS[ch]) return WB86_ROOTS[ch]
  if (visiting.has(ch)) return null
  if (wbMemo.has(ch)) return wbMemo.get(ch)!
  const full = wbFull.get(ch)
  visiting.add(ch)
  function roots(node: IdsPart): string | null {
    if (typeof node === 'string') return wbRootsOf(node, visiting)
    if (!isNode(node) || !'⿰⿱⿲⿳⿴⿵⿶⿷⿸⿹⿺'.includes(node.op)) return null
    const parts = node.parts.map(roots)
    if (parts.some(p => !p)) return null
    const raw = typeof node.parts[0] === 'string' ? node.parts[0] : ''
    if (node.op === '⿺' && raw && '辶⻌⻍⻎廴'.includes(raw)) parts.reverse()
    return parts.join('')
  }
  const ids = idsMap.get(ch)
  const parsed = ids ? parse(ids) : null
  const joined = parsed && !parsed.problem ? roots(parsed.tree) : null
  visiting.delete(ch)
  let result: string | null = null
  if (joined && (!full || (joined.length >= 4
      ? joined.slice(0, 3) + joined.at(-1) === full
      : full.startsWith(joined) && full.length === joined.length + 1))) result = joined
  // Three-letter full codes have two roots and a discriminator, except the root cases above.
  else if (full) result = full.length === 3 ? full.slice(0, 2) : full
  wbMemo.set(ch, result)
  return result
}

// Recover component roots from training compounds. Only accept candidates that reproduce
// the complete code, including the discriminator; four-letter suffixes are not assumed atomic.
const wbContext = new Map<string, Map<string, number>>()
const idsStroke: Record<string, string> = { h:'g', s:'h', p:'t', n:'y', z:'n' }
for (const ch of trainSet) {
  const full = wbFull.get(ch), seq = idsMap.get(ch)!
  const p = parse(seq)
  if (!full || p.problem || !isNode(p.tree) || p.tree.op !== '⿰') continue
  const [a,b] = p.tree.parts
  if (typeof a !== 'string' || typeof b !== 'string' || WB86_ROOTS[a]?.length !== 1 || !full.startsWith(WB86_ROOTS[a])) continue
  const tail = full.slice(1), st = strokeMap.get(b)
  const base = wbRootsOf(b)
  if (tail.length === 2) bump(wbContext, b, tail.slice(0,1))
  else if (tail.length === 3) {
    const end = st ? idsStroke[st.at(-1)!] : null
    if (base?.length === 2 && tail === base + end) bump(wbContext,b,base)
    else bump(wbContext,b,tail)
  }
}
const wbLearned = bestOf(wbContext, 3, 0.8)

const wbStructureVotes = new Map<string, Map<string, number>>()
const wbLastVotes = new Map<string, Map<string, number>>()
const discriminators = ['gfd', 'hjk', 'tre', 'yui', 'nbv']
for (const ch of trainSet) {
  const full = wbFull.get(ch), p = parse(idsMap.get(ch)!)
  if (!full || p.problem || !isNode(p.tree) || p.tree.parts.length !== 2) continue
  const [a,b] = p.tree.parts
  if (typeof a !== 'string' || typeof b !== 'string') continue
  const ra = wbRootsOf(a), rb = wbLearned.get(b) ?? wbRootsOf(b)
  if (!ra || !rb || ra + rb !== full.slice(0,-1)) continue
  const key = full.at(-1)!, zone = discriminators.findIndex(keys => keys.includes(key))
  if (zone < 0) continue
  bump(wbStructureVotes, p.tree.op + a, String(discriminators[zone].indexOf(key)))
  bump(wbLastVotes, b, 'hspnz'[zone])
}
const wbStructure = bestOf(wbStructureVotes,3,0.9), wbLast = bestOf(wbLastVotes,3,0.9)

// Positional forms learned only from training targets. Recover a component by stripping
// a known neighbour, never by looking up the code of an entire test IDS.
const cjHeadVotes = new Map<string, Map<string, number>>()
const cjBodyVotes = new Map<string, Map<string, number>>()
const stVotes = new Map<string, Map<string, number>>()
const ends = (s: string, n: number) => s.length <= n ? s : s.slice(0, n - 1) + s.at(-1)
for (const ch of trainSet) {
  const p = parse(idsMap.get(ch)!)
  if (p.problem || !isNode(p.tree) || !['⿰', '⿱'].includes(p.tree.op)) continue
  const [a,b] = p.tree.parts
  if (typeof a !== 'string' || typeof b !== 'string') continue
  const truth = cjMap.get(ch)?.[0], ac = cjMap.get(a)?.[0], bc = cjMap.get(b)?.[0]
  if (truth && ac) {
    const head = ends(ac,2)
    if (truth.startsWith(head) && truth.length > head.length && truth.length - head.length <= 3) bump(cjBodyVotes, b, truth.slice(head.length))
  }
  if (truth && bc) {
    const body = ends(bc,3)
    if (truth.endsWith(body) && truth.length > body.length && truth.length - body.length <= 2) bump(cjHeadVotes, a, truth.slice(0,-body.length))
  }
  const stroke = strokeMap.get(ch), sa = strokeMap.get(a), sb = strokeMap.get(b)
  if (stroke && sb && stroke.endsWith(sb) && stroke.length > sb.length) bump(stVotes, p.tree.op + '0' + a, stroke.slice(0,-sb.length))
  if (stroke && sa && stroke.startsWith(sa) && stroke.length > sa.length) bump(stVotes, p.tree.op + '1' + b, stroke.slice(sa.length))
}
const cjHead = bestOf(cjHeadVotes,3,0.7), cjBody = bestOf(cjBodyVotes,3,0.7)
const stPos = bestOf(stVotes,3,0.8)

// Corner channels exposed by enclosure operators. Interior and exterior observations
// stay separate, so this cannot memorize an entire compound.
const fcExterior = new Map<string, Map<string, number>>()
const fcInterior = new Map<string, Map<string, number>>()
const fcChannels: Record<string, [number[], number[]]> = {
  '⿴': [[0,1],[2,3]], '⿵': [[0,1],[2,3]], '⿶': [[2,3],[0,1]],
  '⿷': [[0,1,2,3],[]], '⿸': [[0,1,2],[3]], '⿹': [[0,1,3],[2]], '⿺': [[2,3],[0,1]],
}
for (const ch of trainSet) {
  const truth = fcMap.get(ch)?.[0], p = parse(idsMap.get(ch)!)
  if (!truth || p.problem || !isNode(p.tree)) continue
  const channels = fcChannels[p.tree.op]
  if (!channels) continue
  const [a,b] = p.tree.parts
  if (typeof a === 'string') bump(fcExterior,p.tree.op+a,channels[0].map(i=>truth[i]).join(''))
  if (typeof b === 'string' && channels[1].length) bump(fcInterior,p.tree.op+b,channels[1].map(i=>truth[i]).join(''))
}
const fcOuter = bestOf(fcExterior,3,0.75), fcInner = bestOf(fcInterior,3,0.75)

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
  const baseRoots = wbRootsOf(ch), contextual = wbLearned.get(ch)
  const w = baseRoots?.length === 4 && contextual === baseRoots.slice(0,3) ? contextual : baseRoots
  if (w) wb[ch] = w.length > 4 ? w.slice(0,3) + w.at(-1) : w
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

// Label-free decompositions fill missing component references; depth/cycle checks are
// performed by the server. Only component IDS are shipped, never target-code pairs.
const componentIds: Record<string, string> = {}
for (const ch of componentSet) {
  const seq = idsMap.get(ch)
  if (seq && (!cj[ch] && !as[ch] && !st[ch])) componentIds[ch] = seq
}
// Omit learned values identical to the reference fallback.
for (const [ch,v] of cjHead) if (v === ends(cj[ch] ?? '',2)) cjHead.delete(ch)
for (const [ch,v] of cjBody) if (v === ends(cj[ch] ?? '',3)) cjBody.delete(ch)
for (const [key,v] of stPos) if (v === st[key.slice(2)]) stPos.delete(key)
for (const map of [asL, asR]) for (const [ch,v] of map) if (v === as[ch]) map.delete(ch)
for (const [ch,v] of wbLearned) if (v === wb[ch]) wbLearned.delete(ch)
for (const [ch,base] of Object.entries(fc)) {
  if (fcL.get(ch) === base[0] + base[2]) fcL.delete(ch)
  if (fcR.get(ch) === (base[1] === '0' ? base[0] : base[1]) + (base[3] === '0' ? base[2] : base[3])) fcR.delete(ch)
  if (fcT.get(ch) === base.slice(0,2)) fcT.delete(ch)
  if (fcB.get(ch) === base.slice(2)) fcB.delete(ch)
}
const payload = {
  fcOuter: Object.fromEntries(fcOuter), fcInner: Object.fromEntries(fcInner),
  componentIds,
  wbRight: mapToObj(wbLearned),
  wbStructure: Object.fromEntries(wbStructure), wbLast: mapToObj(wbLast),
  cjHead: mapToObj(cjHead), cjBody: mapToObj(cjBody),
  stPos: Object.fromEntries(stPos),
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
if (Buffer.byteLength(json) >= 950_000) throw new Error('Shape tables exceed the 950 KB budget')
writeFileSync(OUT, json)
console.log(`Wrote src/lib/data/shape-tables.json (${(Buffer.byteLength(json) / 1024).toFixed(1)} KiB)`)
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

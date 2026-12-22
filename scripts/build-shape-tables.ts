// Build compact component tables from cached sources; filter held-out labels before inference.
// Usage: HAN_INPUT_CACHE=<cache-dir> bun scripts/build-tables.ts
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { isNode, parse, type Part as IdsPart } from 'ids-input'
import { createDeriver } from '../src/lib/server/shape-codes'
import { encodeZhengma, compactZhengmaRoots } from '../src/lib/server/zhengma'
import * as sources from './lib/shape-sources'
import { idsMap, componentSet, trainSet, heldOutLabels, bump, bestOf } from './lib/shape-sources'
const outputArg = process.argv.indexOf('--output')
const OUT = outputArg >= 0 ? resolve(process.argv[outputArg + 1]) : resolve(import.meta.dirname, '../src/lib/data/shape-tables.json')
export function buildTables() {
// Clone before filtering: imported evaluation labels remain untouched.
const { fcMap, cjMap, wbMap, wbFull, ashideMap, strokeMap, zmMap, zmStems, arrayMap, dayiMap } = Object.fromEntries(
  ['fcMap', 'cjMap', 'wbMap', 'wbFull', 'ashideMap', 'strokeMap', 'zmMap', 'zmStems', 'arrayMap', 'dayiMap'].map(key =>
    [key, new Map([...(sources as any)[key]].filter(([ch]: [string, unknown]) => !heldOutLabels.has(ch)))])
) as Pick<typeof sources, 'fcMap' | 'cjMap' | 'wbMap' | 'wbFull' | 'ashideMap' | 'strokeMap' | 'zmMap' | 'zmStems' | 'arrayMap' | 'dayiMap'>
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
// Wubi 86 rules and source references: README.md#sources.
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
    if ((node.op === '⿺' && raw && '辶⻌⻍⻎廴'.includes(raw)) || (node.op === '⿶' && raw === '凵')) parts.reverse()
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

// Recover full stroke sequences from independent training compounds. Each vote
// strips all known neighbours; no target character or whole IDS becomes a key.
const stRecovered = new Map(strokeMap)
type Leaf = { ch: string; pos: string }
function strokeLeaves(node: IdsPart, pos = '', depth = 0): Leaf[] | null {
  if (depth > 12) return null
  if (typeof node === 'string') return [{ch: node, pos}]
  if (!isNode(node) || !'⿰⿱⿲⿳⿸⿹⿵⿺⿶'.includes(node.op)) return null
  const lists = node.parts.map((p,i) => strokeLeaves(p, node.op + i, depth + 1))
  if (lists.some(p => !p)) return null
  const raw = typeof node.parts[0] === 'string' ? node.parts[0] : ''
  if ((node.op === '⿺' && '辶⻌⻍⻎廴'.includes(raw) && raw) || (node.op === '⿶' && raw === '凵')) lists.reverse()
  return (lists as Leaf[][]).flat()
}
const strokeExamples = [...trainSet].flatMap(ch => {
  const truth = strokeMap.get(ch), parsed = parse(idsMap.get(ch)!)
  const leaves = parsed.problem ? null : strokeLeaves(parsed.tree)
  return truth && leaves && leaves.length > 1 && leaves.length <= 24 ? [{truth, leaves}] : []
})
for (let pass = 0; pass < 4; pass++) {
  const contextual = new Map<string, Map<string, number>>()
  const general = new Map<string, Map<string, number>>()
  for (const {truth, leaves} of strokeExamples) {
    const codes = leaves.map(({ch,pos}) => stPos.get(pos + ch) ?? stRecovered.get(ch))
    for (let i = 0; i < leaves.length; i++) {
      if (codes.some((code,j) => j !== i && !code)) continue
      const before = codes.slice(0,i).join(''), after = codes.slice(i+1).join('')
      if (truth.length <= before.length + after.length || !truth.startsWith(before) || !truth.endsWith(after)) continue
      const candidate = truth.slice(before.length, truth.length - after.length)
      bump(contextual, leaves[i].pos + leaves[i].ch, candidate)
      bump(general, leaves[i].ch, candidate)
    }
  }
  for (const [key,code] of bestOf(contextual, 2, 0.7)) stPos.set(key,code)
  for (const [ch,code] of bestOf(general, 3, 0.8)) stRecovered.set(ch,code)
}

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

// Recover atomic root forms from short training compounds. Four-key outputs
// may already be truncated, so they cannot establish complete component roots.
function learnRoots(source: Map<string, string[]>, method: 'array' | 'dayi') {
  const roots = new Map([...source].map(([ch,codes]) => {
    const code = [...codes].sort((a,b) => b.length-a.length)[0]
    return [ch, method === 'array' && /^(.)\1{3}$/.test(code) && [...ch].every(c => c.codePointAt(0)! >= 0x2e80 && c.codePointAt(0)! <= 0x2fdf || '氵扌艹辶囗阝糹忄灬亻犭衤礻冫龵龶'.includes(c)) ? code[0] : code] as const
  }))
  function leaves(node: IdsPart): string[] | null {
    if (typeof node === 'string') return [node]
    if (!isNode(node) || node.op === '⿻') return null
    const parts = node.parts.map(leaves)
    if (parts.some(p => !p)) return null
    const raw = typeof node.parts[0] === 'string' ? node.parts[0] : ''
    if ((node.op === '⿺' && raw && '辶⻌⻍⻎廴'.includes(raw)) || (node.op === '⿶' && raw === '凵')) parts.reverse()
    return (parts as string[][]).flat()
  }
  const examples = [...trainSet].flatMap(ch => {
    const codes = source.get(ch), p = parse(idsMap.get(ch)!)
    const parts = p.problem ? null : leaves(p.tree)
    // Longest code distinguishes full codes from standalone shortcuts.
    const truth = codes && [...codes].sort((a,b) => b.length-a.length)[0]
    return truth && truth.length < 4 && parts && parts.length > 1 ? [{truth,parts}] : []
  })
  for (let pass = 0; pass < 4; pass++) {
    const votes = new Map<string, Map<string, number>>()
    for (const {truth,parts} of examples) for (let i = 0; i < parts.length; i++) {
      const codes = parts.map(ch => roots.get(ch))
      if (codes.some((v,j) => i !== j && !v)) continue
      const before = codes.slice(0,i).join(''), after = codes.slice(i+1).join('')
      if (truth.length <= before.length+after.length || !truth.startsWith(before) || !truth.endsWith(after)) continue
      bump(votes, parts[i], truth.slice(before.length,truth.length-after.length))
    }
    for (const [ch,code] of bestOf(votes,2,0.75)) roots.set(ch,code)
  }
  return roots
}
const arrayRoots = learnRoots(arrayMap,'array'), dayiRoots = learnRoots(dayiMap,'dayi')
// Primary roots are scheme definitions, independent of character labels.
// Zhengma Sky root chart (loyalpartner, 2015); see README.md#sources.
const zmRoots = new Map<string,string>()
const zmPrimary = ['一', '土士', '王', '扌', '艹廾', '木', '石丆', '匚匸臣', '虫丨', '口',
  '日曰', '目', '丿⺮', '亻', '八', '金钅釒', '月', '魚鱼⺈', '言讠亠丶', '疒', '忄',
  '氵', '辶之', '马', '阝卩廴', '纟糸糹乚']
for (let i = 0; i < zmPrimary.length; i++) for (const ch of zmPrimary[i]) zmRoots.set(ch,String.fromCharCode(97+i))
const zmFixed = new Set(zmRoots.keys())
// Standalone padding on radical names is distinct from phrase stems. A stem
// supplies the unpadded root only when the standalone label identifies padding.
for (const [ch,codes] of zmMap) {
  if (zmFixed.has(ch)) continue
  const full = [...codes].sort((a,b) => b.length-a.length)[0]
  const stem = zmStems.get(ch)?.[0]
  if (/aa$/.test(full) && stem && full.startsWith(stem)) zmRoots.set(ch,stem)
  else if (full.length === 2) zmRoots.set(ch,full)
}
const zmMemo = new Map<string,string | null>()
function recoverZhengma(ch: string, visiting = new Set<string>()): string | null {
  if (zmRoots.has(ch)) return zmRoots.get(ch)!
  if (visiting.has(ch) || visiting.size > 12) return null
  if (zmMemo.has(ch)) return zmMemo.get(ch)!
  visiting.add(ch)
  function roots(node: IdsPart): string[] | null {
    if (typeof node === 'string') return recoverZhengma(node,visiting)?.split(' ') ?? null
    if (!isNode(node) || node.op === '⿻') return null
    const ps = node.parts.map(roots)
    return ps.some(p => !p) ? null : compactZhengmaRoots((ps as string[][]).flat())
  }
  const seq = idsMap.get(ch), parsed = seq ? parse(seq) : null
  const joined = parsed && !parsed.problem ? roots(parsed.tree) : null
  visiting.delete(ch)
  const codes = zmMap.get(ch)
  let result = joined && (!codes || codes.includes(encodeZhengma(joined)!)) ? joined.join(' ') : null
  if (!result && codes) {
    const full = [...codes].sort((a,b) => b.length-a.length)[0]
    // Initial boundaries are refined against independently labelled compounds.
    result = full.endsWith('vv') ? full.slice(0,-2).split('').join(' ') : full.split('').join(' ')
  }
  zmMemo.set(ch,result)
  return result
}
for (const ch of componentSet) recoverZhengma(ch)
for (const [ch,roots] of zmMemo) if (roots) zmRoots.set(ch,roots)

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
  const s = stRecovered.get(ch)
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
// performed by the deriver. Only component IDS are shipped, never target-code pairs.
const componentIds: Record<string, string> = {}
for (const ch of componentSet) {
  const seq = idsMap.get(ch)
  if (seq) componentIds[ch] = seq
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
  zm: mapToObj(zmRoots),
  array: mapToObj(arrayRoots), dayi: mapToObj(dayiRoots),
  fcOuter: Object.fromEntries(fcOuter), fcInner: Object.fromEntries(fcInner),
  componentIds,
  wbRight: mapToObj(wbLearned), wbPos: {} as Record<string,string>,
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

// Resolve root boundaries using complete training compounds. Every candidate
// must reproduce an attested code; phrase stems are hypotheses, never labels.
function segmentations(code: string): string[][] {
  if (!code) return [[]]
  return [1,2,3].flatMap(n => n > code.length ? [] : segmentations(code.slice(n)).map(rest => [code.slice(0,n), ...rest]))
}
const zmCandidates = new Map<string,Set<string>>()
for (const ch of componentSet) {
  if (zmFixed.has(ch)) continue
  const candidates = new Set<string>()
  if (payload.zm[ch]) candidates.add(payload.zm[ch])
  for (const code of zmMap.get(ch) ?? []) {
    const bare = code.endsWith('vv') ? code.slice(0,-2) : code
    for (const roots of segmentations(bare)) if (encodeZhengma(roots) === code) candidates.add(roots.join(' '))
  }
  for (const stem of zmStems.get(ch) ?? []) if (stem.length <= 3) candidates.add(stem)
  zmCandidates.set(ch,candidates)
}
const zmExamples = [...trainSet].flatMap(ch => {
  const truth = zmMap.get(ch), p = parse(idsMap.get(ch)!)
  return truth && !p.problem && isNode(p.tree) && p.tree.op !== '⿻' ? [{truth,node:p.tree}] : []
})
for (let pass = 0; pass < 5; pass++) {
  const engine = createDeriver(payload), votes = new Map<string,Map<string,number>>(), totals = new Map<string,number>()
  for (const {truth,node} of zmExamples) {
    const known = node.parts.map(p => engine.zhengmaRoots(p))
    for (let i = 0; i < node.parts.length; i++) {
      const ch = node.parts[i]
      if (typeof ch !== 'string' || zmFixed.has(ch) || known.some((v,j) => j !== i && !v)) continue
      const before = (known.slice(0,i) as string[][]).flat(), after = (known.slice(i+1) as string[][]).flat()
      const candidates = zmCandidates.get(ch) ?? new Set<string>()
      // Single-root forms missing from the dictionary can be identified by
      // their contribution between independently known neighbouring roots.
      for (const code of truth) for (let start=0;start<code.length;start++) for (let n=1;n<=3;n++) {
        const candidate = code.slice(start,start+n)
        if (candidate.length === n && truth.includes(encodeZhengma([...before,candidate,...after])!)) candidates.add(candidate)
      }
      zmCandidates.set(ch,candidates)
      totals.set(ch,(totals.get(ch) ?? 0)+1)
      for (const candidate of candidates) if (truth.includes(encodeZhengma([...before,...candidate.split(' '),...after])!)) bump(votes,ch,candidate)
    }
  }
  for (const [ch,counts] of votes) {
    const ranked = [...counts].sort((a,b) => b[1]-a[1] || Number(b[0] === payload.zm[ch])-Number(a[0] === payload.zm[ch]) || a[0].length-b[0].length)
    const [candidate,count] = ranked[0]
    if (count >= 3 && count / totals.get(ch)! >= 0.7) payload.zm[ch] = candidate
  }
}

// Recover Wubi root sequences by reproducing complete training codes. A
// discriminator is tested explicitly instead of being retained as a root.
for (let pass = 0; pass < 3; pass++) {
  const engine = createDeriver(payload), votes = new Map<string,Map<string,number>>()
  for (const ch of trainSet) {
    const truth = wbFull.get(ch), p = parse(idsMap.get(ch)!)
    if (!truth || p.problem || !isNode(p.tree) || !['⿰','⿱'].includes(p.tree.op)) continue
    const [a,b] = p.tree.parts
    const ra = engine.wubiRoots(a), rb = engine.wubiRoots(b)
    const raw = typeof a === 'string' ? a : ''
    const struct = Number(payload.wbStructure[p.tree.op+raw] ?? (p.tree.op === '⿰' ? 0 : 1))
    const last = rb?.lastStroke
    const discriminator = last ? discriminators['hspnz'.indexOf(last)]?.[struct] : undefined
    function encode(roots: string) { return roots.length >= 4 ? ends(roots,4) : discriminator ? roots + discriminator : '' }
    for (const [part,before,after,current] of [[a,'',rb?.roots,ra?.roots],[b,ra?.roots,'',rb?.roots]] as const) {
      if (typeof part !== 'string' || before === undefined || after === undefined || before.length+after.length > 3) continue
      const candidates = new Set<string>()
      for (let start=0;start<truth.length;start++) for (let n=1;n<=3;n++) {
        const code = truth.slice(start,start+n)
        if (code.length === n && encode(before+code+after) === truth) candidates.add(code)
      }
      if (candidates.has(current ?? '')) bump(votes,part,current!)
      else if (candidates.size === 1) bump(votes,part,[...candidates][0])
    }
  }
  for (const [ch,code] of bestOf(votes,3,0.75)) {
    if (!componentSet.has(ch)) continue
    payload.wb[ch] = code
    // A prior right-context guess must not shadow a recovered complete root sequence.
    delete payload.wbRight[ch]
  }
}

// Left/top components can differ from their standalone root sequences. Restrict
// recovery to the head: truncated right tails do not determine complete roots.
{
  const engine = createDeriver(payload), votes = new Map<string,Map<string,number>>()
  for (const ch of trainSet) {
    const truth = wbFull.get(ch), p = parse(idsMap.get(ch)!)
    if (!truth || p.problem || !isNode(p.tree) || !['⿰','⿱'].includes(p.tree.op)) continue
    const [a,b] = p.tree.parts
    if (typeof a !== 'string') continue
    const ra = engine.wubiRoots(a), rb = engine.wubiRoots(b)
    if (!rb || rb.roots.length > 3) continue
    const struct = Number(payload.wbStructure[p.tree.op+a] ?? (p.tree.op === '⿰' ? 0 : 1))
    const discriminator = discriminators['hspnz'.indexOf(rb.lastStroke)]?.[struct]
    const candidates = new Set<string>()
    for (let start=0;start<truth.length;start++) for (let n=1;n<=3;n++) {
      const code: string = truth.slice(start,start+n), roots: string = code + rb.roots
      const encoded: string = roots.length >= 4 ? ends(roots,4) : discriminator ? roots + discriminator : ''
      if (code.length === n && encoded === truth) candidates.add(code)
    }
    const key = p.tree.op+'0'+a
    if (ra && candidates.has(ra.roots)) bump(votes,key,ra.roots)
    else if (candidates.size === 1) bump(votes,key,[...candidates][0])
  }
  for (const [key,code] of bestOf(votes,3,0.8)) if (code !== payload.wb[key.slice(2)]) payload.wbPos[key] = code
}

// Re-estimate Cangjie positional forms with recursively available components.
// Distinct target votes remain within trainSet, including each refinement pass.
for (let pass = 0; pass < 3; pass++) {
  const engine = createDeriver(payload)
  const heads = new Map<string,Map<string,number>>(), bodies = new Map<string,Map<string,number>>()
  for (const ch of trainSet) {
    const truth = cjMap.get(ch)?.[0], p = parse(idsMap.get(ch)!)
    if (!truth || p.problem || !isNode(p.tree) || !'⿰⿱'.includes(p.tree.op)) continue
    const [a,b] = p.tree.parts
    const ac = engine.cangjie(a)?.code, bc = engine.cangjie(b)?.code
    if (typeof b === 'string' && ac) {
      const head = typeof a === 'string' ? payload.cjHead[a] ?? ends(ac,2) : ends(ac,2)
      if (truth.startsWith(head) && truth.length>head.length && truth.length-head.length<=3) bump(bodies,b,truth.slice(head.length))
    }
    if (typeof a === 'string' && bc) {
      const body = typeof b === 'string' ? payload.cjBody[b] ?? ends(bc,3) : ends(bc,3)
      if (truth.endsWith(body) && truth.length>body.length && truth.length-body.length<=2) bump(heads,a,truth.slice(0,-body.length))
    }
  }
  Object.assign(payload.cjHead,mapToObj(bestOf(heads,2,0.7)))
  Object.assign(payload.cjBody,mapToObj(bestOf(bodies,2,0.7)))
}
return payload
}

if (import.meta.main) {
const payload = buildTables()
const json = JSON.stringify(payload)
if (Buffer.byteLength(json) >= 1_500_000) throw new Error('Shape tables exceed the 1.5 MB budget')
writeFileSync(OUT, json)
console.log(`Wrote shape-tables.json (${Buffer.byteLength(json)} bytes)`)
}

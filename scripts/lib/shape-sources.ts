import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
const cacheArgument = process.argv[2]?.startsWith('-') ? undefined : process.argv[2]
export const CACHE = resolve(process.env.HAN_INPUT_CACHE ?? cacheArgument ??
  [resolve(import.meta.dirname, '../../../han-input/cache'), resolve(import.meta.dirname, '../../../../han-input/cache')].find(existsSync) ?? '')

function mustRead(name: string): Buffer {
  const path = resolve(CACHE, name)
  if (!existsSync(path)) throw new Error(`Missing cache file: ${name}`)
  return readFileSync(path)
}

// 1. Load CHISE IDS tables to discover all IDS components and evaluate derivation accuracy.
const idsFiles = readdirSync(CACHE).filter(f => /^IDS-UCS-.*\.txt$/.test(f)).sort()
if (!idsFiles.length) throw new Error('No IDS-UCS-*.txt files in the input cache')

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
// Exclude aliases with the same IDS as any test target from training too.
const heldOutIds = new Set([...testSet].map(ch => idsMap.get(ch)!))
const heldOutLabels = new Set(allIdsChars.filter(ch => heldOutIds.has(idsMap.get(ch)!)))
const trainSet = new Set(allIdsChars.filter(ch => !heldOutLabels.has(ch)))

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
    const base = toKata(rawCode.replace(/[ぁぃぅぇぉゃゅょァィゥェォャュョ]$/, ''))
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


export { idsMap, componentSet, trainSet, testSet, heldOutLabels, fcMap, cjMap, wbMap, wbFull, ashideMap, strokeMap, bump, bestOf }

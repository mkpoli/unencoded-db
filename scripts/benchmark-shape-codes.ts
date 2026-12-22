// Offline, target-label-isolated CHISE evaluation. Missing predictions count as errors.
// Usage: bun scripts/benchmark-shape-codes.ts [--baseline <git-ref>] [--train] [--errors]
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve, basename } from 'node:path'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { CACHE, idsMap, testSet, trainSet, heldOutLabels, fcMap, cjMap, wbMap, ashideMap, strokeMap } from './lib/shape-sources'
import { SHAPE_METHODS, type ShapeMethod } from '../src/lib/shape-codes'

const args = process.argv.slice(2)
const baseline = args.includes('--baseline') ? args[args.indexOf('--baseline') + 1] : undefined
let temporary: string | undefined
try {
  let modulePath = resolve(import.meta.dirname, '../src/lib/server/shape-codes.ts')
  if (baseline) {
    temporary = mkdtempSync(resolve(import.meta.dirname, '.shape-benchmark-'))
    const fromGit = (file: string) => execFileSync('git', ['show', `${baseline}:${file}`], { encoding: 'utf8' })
    const originalBuilder = fromGit('scripts/build-shape-tables.ts')
    const marker = '// --- Learn positional Four-Corner'
    if (!originalBuilder.includes(marker)) throw new Error('Baseline builder layout is unsupported')
    // Rebuild the old algorithms with exactly the same source-label exclusions as the new ones.
    const header = `import {writeFileSync} from 'node:fs'\nimport {isNode,parse,type IdsPart} from 'ids-input'\nimport {idsMap,componentSet,trainSet,testSet,heldOutLabels,fcMap,cjMap,wbMap,wbFull,ashideMap,strokeMap,bump,bestOf} from '../lib/shape-sources'\nconst OUT = new URL('./tables.json',import.meta.url)\nfor(const ch of heldOutLabels) for(const map of [fcMap,cjMap,wbMap,wbFull,ashideMap,strokeMap]) map.delete(ch)\n`
    const builder = resolve(temporary, 'build.ts')
    writeFileSync(builder, header + originalBuilder.slice(originalBuilder.indexOf(marker)))
    execFileSync(process.execPath, [builder], { env: { ...process.env, HAN_INPUT_CACHE: CACHE }, stdio: 'pipe' })
    modulePath = resolve(temporary, 'derive.ts')
    writeFileSync(resolve(temporary, 'shared.ts'), fromGit('src/lib/shape-codes.ts'))
    writeFileSync(modulePath, fromGit('src/lib/server/shape-codes.ts')
      .replace("'../data/shape-tables.json'", "'./tables.json'")
      .replace("'../ids'", "'../../src/lib/ids'")
      .replace("'../radicals'", "'../../src/lib/radicals'")
      .replace("'../shape-codes'", "'./shared'"))
  }
  const { deriveShapeCodes } = await import(pathToFileURL(modulePath).href) as typeof import('../src/lib/server/shape-codes')
  const maps = { cj5: cjMap, wb86: wbMap, '4c': fcMap, ashide: ashideMap,
    stroke: new Map([...strokeMap].map(([ch, code]) => [ch, [code.replace(/[hspnz]/g, c => String('hspnz'.indexOf(c) + 1)).slice(0, 32)]])) }
  const rows = Object.fromEntries(SHAPE_METHODS.map(m => [m, { total: 0, covered: 0, exact: 0, partial: 0 }])) as Record<ShapeMethod, {total:number;covered:number;exact:number;partial:number}>
  const errors: unknown[] = []
  const split = args.includes('--train') ? trainSet : testSet
  for (const ch of split) {
    const ids = idsMap.get(ch)!
    const got = Object.fromEntries(deriveShapeCodes(ids).map(c => [c.method, c.code]))
    for (const method of SHAPE_METHODS) {
      const truth = maps[method].get(ch)
      if (!truth?.length) continue
      const row = rows[method]; row.total++
      const code = got[method]
      if (!code) continue
      row.covered++
      if (truth.includes(code)) row.exact++
      else if (args.includes('--errors')) errors.push({method, ch, ids, got: code, truth})
      if (truth.some(t => method === '4c' ? [...t].filter((c,i) => c === code[i]).length >= 3 : t.slice(0,3) === code.slice(0,3))) row.partial++
    }
  }
  const sourceNames = readdirSync(CACHE).filter(n => /^IDS-UCS-.*\.txt$/.test(n) || [
    'raw.githubusercontent.com_chinese-opendesktop_cin-tables_HEAD_4corner.cin',
    'raw.githubusercontent.com_rime_rime-cangjie_HEAD_cangjie5.base.dict.yaml',
    'raw.githubusercontent.com_rime_rime-cangjie_HEAD_cangjie5.extended.dict.yaml',
    'raw.githubusercontent.com_rime_rime-wubi_HEAD_wubi86.dict.yaml',
    'raw.githubusercontent.com_rime_rime-stroke_HEAD_stroke.dict.yaml', 'ashide050.txt',
  ].includes(n)).sort()
  const sources = Object.fromEntries(sourceNames.map(name => [basename(name), createHash('sha256').update(readFileSync(resolve(CACHE, name))).digest('hex')]))
  console.log(JSON.stringify({ baseline: baseline ?? null, split: args.includes('--train') ? 'train' : 'test',
    train: trainSet.size, test: testSet.size, excludedAliases: heldOutLabels.size - testSet.size,
    rows, sources, ...(args.includes('--errors') ? {errors} : {}) }, null, 2))
} finally {
  if (temporary) rmSync(temporary, { recursive: true, force: true })
}

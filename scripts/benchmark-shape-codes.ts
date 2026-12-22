// Offline evaluation: every labelled target is counted, including missing predictions.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve, basename } from 'node:path'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { idsMap, testSet, trainSet, heldOutLabels, sourceFiles, fcMap, cjMap, wbMap, ashideMap, strokeMap, zmMap, arrayMap, dayiMap } from './lib/shape-sources'
import { SHAPE_METHODS, type ShapeMethod } from '../src/lib/shape-codes'

const args = process.argv.slice(2)
const option = (name: string) => args.includes(name) ? args[args.indexOf(name) + 1] : undefined
const baseline = option('--baseline')
let temporary: string | undefined
try {
  let modulePath = resolve(import.meta.dirname, '../src/lib/server/shape-codes.ts')
  if (baseline) {
    temporary = mkdtempSync(resolve(import.meta.dirname, '.benchmark-'))
    const fromGit = (file: string) => execFileSync('git', ['show', `${baseline}:${file}`], { encoding: 'utf8' })
    const originalBuilder = fromGit('scripts/build-tables.ts')
      .replace("'./lib/shape-sources'", "'../lib/shape-sources'")
    const builder = resolve(temporary, 'build.ts')
    writeFileSync(builder, originalBuilder)
    execFileSync(process.execPath, [builder, '--output', resolve(temporary, 'tables.json')], { stdio: 'pipe' })
    modulePath = resolve(temporary, 'derive.ts')
    writeFileSync(modulePath, fromGit('src/derive.ts')
      .replace("'./data/shape-tables.json'", "'./tables.json'")
      .replace("'./methods'", "'../../src/lib/shape-codes'"))
  }
  const imported = await import(pathToFileURL(modulePath).href) as typeof import('../src/lib/server/shape-codes')
  const deriveShapeCodes = option('--tables') ? imported.createDeriver(JSON.parse(readFileSync(option('--tables')!, 'utf8'))).deriveShapeCodes : imported.deriveShapeCodes
  const maps: Record<ShapeMethod, Map<string, string[]>> = { cj5: cjMap, wb86: wbMap, '4c': fcMap, ashide: ashideMap,
    stroke: new Map([...strokeMap].map(([ch, code]) => [ch, [code.replace(/[hspnz]/g, c => String('hspnz'.indexOf(c) + 1)).slice(0, 32)]])),
    zm: zmMap, array30: arrayMap, dayi4: dayiMap }
  const rows = Object.fromEntries(SHAPE_METHODS.map(m => [m, { total: 0, covered: 0, exact: 0, missing: 0, accuracy: 0 }]))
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
      if (code) row.covered++; else row.missing++
      if (truth.includes(code)) row.exact++
      else if (args.includes('--errors')) errors.push({method, ch, ids, got: code ?? null, truth})
    }
  }
  for (const row of Object.values(rows)) row.accuracy = row.total ? row.exact / row.total * 100 : 0
  const sources = Object.fromEntries([...sourceFiles].sort().map(path => [basename(path), createHash('sha256').update(readFileSync(path)).digest('hex')]))
  const selectedIds = new Set([...testSet].map(ch => idsMap.get(ch)!))
  const excludedAliases = [...heldOutLabels].filter(ch => !testSet.has(ch) && selectedIds.has(idsMap.get(ch)!)).length
  const result = { baseline: baseline ?? null, split: args.includes('--train') ? 'train' : process.env.SHAPE_VALIDATION ? 'validation' : 'test',
    train: trainSet.size, test: testSet.size, excludedAliases,
    excludedOtherHoldout: heldOutLabels.size - testSet.size - excludedAliases,
    rows, sources, ...(args.includes('--errors') ? {errors} : {}) }
  const json = JSON.stringify(result, null, 2) + '\n'
  const output = option('--output')
  if (output) writeFileSync(output, json); else console.log(json)
} finally {
  if (temporary) rmSync(temporary, { recursive: true, force: true })
}

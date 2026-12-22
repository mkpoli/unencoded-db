// Prove that removing every held-out label leaves the generated tables byte-identical.
// This is an offline check; it needs the same cache as the table builder.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { CACHE, heldOutLabels } from './lib/shape-sources'
const temporary = mkdtempSync(resolve(tmpdir(), 'shape-isolation-'))
try {
  const original = resolve(temporary, 'original.json'), stripped = resolve(temporary, 'stripped.json')
  const builder = resolve(import.meta.dirname, 'build-shape-tables.ts')
  const build = (cache: string, out: string) => execFileSync(process.execPath, [builder, '--output', out], {
    env: { ...process.env, HAN_INPUT_CACHE: cache }, stdio: 'pipe',
  })
  build(CACHE, original)
  let removed = 0
  for (const name of readdirSync(CACHE)) {
    if (/^IDS-UCS-.*\.txt$/.test(name)) { copyFileSync(resolve(CACHE,name),resolve(temporary,name)); continue }
    if (!/4corner\.cin$|cangjie5\.(base|extended)\.dict\.yaml$|wubi86\.dict\.yaml$|stroke\.dict\.yaml$|^ashide050\.txt$/.test(name)) continue
    const encoding = name === 'ashide050.txt' ? 'utf16le' : 'utf8'
    const text = readFileSync(resolve(CACHE,name), encoding)
    const filtered = text.split(/\r?\n/).filter(line => {
      const columns = line.trim().split(/\s+/)
      const ch = columns[name.endsWith('.cin') || name === 'ashide050.txt' ? 1 : 0]
      if (heldOutLabels.has(ch)) { removed++; return false }
      return true
    }).join('\n')
    writeFileSync(resolve(temporary,name), filtered, encoding)
  }
  build(temporary, stripped)
  if (!readFileSync(original).equals(readFileSync(stripped))) throw new Error('Held-out labels changed the generated tables')
  console.log(`PASS: ${removed} held-out source rows removed; generated tables are byte-identical.`)
} finally { rmSync(temporary, {recursive:true, force:true}) }

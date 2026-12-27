// Builds the downloadable PUA font archive (OTF + TTF for every glyph style, licences, and
// mapping.json) outside the browser using han-compose directly, and uploads it to R2 so visitors
// download a single pre-built zip instead of making tens of thousands of browser requests.
import decodeWebp, { init as initWebp } from '@jsquash/webp/decode.js'
import { initWasm, Resvg } from '@resvg/resvg-wasm'
import { decode as decodePng } from 'fast-png'
import { strToU8, zipSync } from 'fflate'
import { documentView } from 'han-compose/document-view'
import { compose, sketch } from 'han-compose/loader'
import { exportSource, sourceFor, traitKey, traitsOf } from 'han-compose/source'
import { isShuishu } from 'han-compose/tree'
import { documentRenderer, scopesMarkup } from 'ids-input/document'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Path } from 'opentype.js'
import { recordCode } from '../src/lib/code'
import { composerDrawing, composerUrl, composerVersion, GLYPH_STYLES, glyphStyleOf, type GlyphStyle } from '../src/lib/composer'
import { fontFiles } from '../src/lib/font-files'
import { faceNames, FONT_BUNDLE_KEY, type FontRow } from '../src/lib/font-preview'
import { traceRgba, traceSourceRgba } from '../src/lib/glyph-trace'
import { cleanIds } from '../src/lib/ids'
import { cleanLayout, cleanMatrices, layoutForStyle, layoutText } from '../src/lib/layout'
import { layoutDocument } from '../src/lib/layout-document'
import { privateCode } from '../src/lib/private-code'
import { missingOutline, outline } from '../src/lib/pua-font'
import { executeD1 } from './d1'

const ROOT = join(import.meta.dir, '..')
const PART_SIZE = 16000
const FETCH_ATTEMPTS = 4
const DEFAULT_CONCURRENCY = 64
const R2_BUCKET = 'unencoded-db'
const RECORDS_LICENCE = 'Rare Character Compendium records and descriptions: CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/). Evidence images retain the rights of their sources. See the sighting citations in mapping.json.'

const RECORDS_SQL = `SELECT e.id, e.ids, e.layout, e.cover_key,
  (SELECT s.id FROM sighting_media x INDEXED BY sighting_media_by_thumb
   JOIN sightings s ON s.id = x.sighting_id
   WHERE x.thumb_key = e.cover_key AND s.entry_id = e.id AND s.hidden_at IS NULL
     AND json_array_length(x.box) > 0 ORDER BY s.id LIMIT 1) AS marked_sighting
 FROM entries e INDEXED BY entries_live_export
 WHERE e.hidden_at IS NULL AND e.merged_into IS NULL ORDER BY e.id`

let resvgReady: Promise<void> | undefined
let webpReady: Promise<void> | undefined

async function ensureResvg() {
  resvgReady ??= initWasm(readFileSync(join(ROOT, 'node_modules/@resvg/resvg-wasm/index_bg.wasm')))
  await resvgReady
}

async function ensureWebp() {
  webpReady ??= initWebp({
    instantiateWasm(imports: WebAssembly.Imports, receive: (instance: WebAssembly.Instance) => void) {
      const module = new WebAssembly.Module(readFileSync(join(ROOT, 'node_modules/@jsquash/webp/codec/dec/webp_dec.wasm')))
      const instance = new WebAssembly.Instance(module, imports)
      receive(instance)
      return instance.exports
    },
  })
  await webpReady
}

async function fetchWithRetry(url: string, fetcher: typeof fetch = fetch, pause: (ms: number) => Promise<unknown> = Bun.sleep): Promise<Response> {
  let lastError: unknown
  for (let attempt = 0; attempt < FETCH_ATTEMPTS; attempt++) {
    if (attempt) await pause(1000 * 2 ** (attempt - 1))
    try {
      const response = await fetcher(url, { signal: AbortSignal.timeout(30_000) })
      if (response.ok || response.status === 404) return response
      if (![429, 500, 502, 503, 504].includes(response.status)) return response
      lastError = new Error(`HTTP ${response.status} for ${url}`)
    } catch (error) {
      lastError = error
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`Failed to fetch ${url}`)
}

type CachedEntry = { status: number; bytes: Uint8Array; type: string }

/** Disk- and memory-cached fetch with in-flight deduplication for immutable composer shards and media. */
function cachedFetcher(cacheDir: string | undefined, fetcher: typeof fetch = fetch) {
  const memory = new Map<string, Promise<CachedEntry>>()
  let networkFetches = 0
  const get = async (input: RequestInfo | URL): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    let pending = memory.get(url)
    if (!pending) {
      pending = (async (): Promise<CachedEntry> => {
        const parsed = new URL(url)
        const relPath = parsed.pathname.replace(/^\/+/, '')
        const diskPath = cacheDir ? join(cacheDir, 'http', parsed.hostname, relPath) : null
        if (diskPath && existsSync(diskPath)) {
          const bytes = new Uint8Array(readFileSync(diskPath))
          const type = relPath.endsWith('.json') ? 'application/json' : 'application/octet-stream'
          return { status: 200, bytes, type }
        }
        networkFetches++
        const response = await fetchWithRetry(url, fetcher)
        if (response.status === 404) return { status: 404, bytes: new Uint8Array(), type: 'text/plain' }
        if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`)
        const bytes = new Uint8Array(await response.arrayBuffer())
        const type = response.headers.get('content-type') ?? 'application/octet-stream'
        if (diskPath) {
          mkdirSync(dirname(diskPath), { recursive: true })
          writeFileSync(diskPath, bytes)
        }
        return { status: 200, bytes, type }
      })().catch(error => {
        memory.delete(url)
        throw error
      })
      memory.set(url, pending)
    }
    const entry = await pending
    return new Response(entry.status === 404 ? null : entry.bytes as BodyInit, { status: entry.status, headers: { 'content-type': entry.type } })
  }
  return Object.assign(get, { stats: () => ({ networkFetches }) })
}

function pngToRgba(bytes: Uint8Array): { width: number; height: number; data: Uint8Array } | null {
  const decoded = decodePng(bytes)
  const { width, height, channels, depth } = decoded
  if (depth !== 8 && depth !== 16) return null
  const shift = depth === 16 ? 8 : 0
  const src = decoded.data
  const rgba = new Uint8Array(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const out = i * 4
    if (channels === 4) {
      rgba[out] = src[out] >> shift
      rgba[out + 1] = src[out + 1] >> shift
      rgba[out + 2] = src[out + 2] >> shift
      rgba[out + 3] = src[out + 3] >> shift
    } else if (channels === 3) {
      const at = i * 3
      rgba[out] = src[at] >> shift
      rgba[out + 1] = src[at + 1] >> shift
      rgba[out + 2] = src[at + 2] >> shift
      rgba[out + 3] = 255
    } else if (channels === 2) {
      const at = i * 2
      const v = src[at] >> shift
      rgba[out] = rgba[out + 1] = rgba[out + 2] = v
      rgba[out + 3] = src[at + 1] >> shift
    } else if (channels === 1) {
      const v = src[i] >> shift
      rgba[out] = rgba[out + 1] = rgba[out + 2] = v
      rgba[out + 3] = 255
    } else return null
  }
  return { width, height, data: rgba }
}

async function traceEvidenceBytes(bytes: Uint8Array, key: string): Promise<Path | null> {
  if (key.endsWith('.png')) {
    const img = pngToRgba(bytes)
    if (!img) return null
    const path = traceSourceRgba(img.data, img.width, img.height, 128, true)
    return path.commands.length ? path : null
  }
  if (key.endsWith('.webp')) {
    await ensureWebp()
    const img = await decodeWebp(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)
    const path = traceSourceRgba(img.data, img.width, img.height, 128, true)
    return path.commands.length ? path : null
  }
  return null
}

async function traceAdjustedSvg(svgBody: string): Promise<Path> {
  await ensureResvg()
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000"><rect width="1000" height="1000" fill="white"/><g color="black">${svgBody}</g></svg>`
  const rendered = new Resvg(svg, { fitTo: { mode: 'width', value: 512 } }).render()
  return traceRgba(rendered.pixels, 512)
}

function collectLicences(root = ROOT): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {}
  const sources = [
    { dir: join(root, 'node_modules/han-compose/data/licences'), prefix: 'licences/han-compose/data/licences/', match: (f: string) => f.endsWith('.txt') || /^OFL.*\.md$/.test(f) },
    { dir: join(root, 'node_modules/ids-input/fonts'), prefix: 'licences/ids-input/fonts/', match: (f: string) => f.endsWith('.txt') || /^OFL.*\.md$/.test(f) },
  ]
  for (const { dir, prefix, match } of sources) {
    if (!existsSync(dir)) continue
    for (const file of readdirSync(dir)) {
      if (match(file)) files[prefix + file] = new Uint8Array(readFileSync(join(dir, file)))
    }
  }
  files['licences/records.txt'] = strToU8(RECORDS_LICENCE)
  return files
}

async function composeAdjusted(from: ReturnType<typeof sourceFor>, ids: string, layout: string, style: GlyphStyle): Promise<string | null> {
  const document = layoutDocument(ids, cleanMatrices(layout, ids))
  if (!document) return null
  const drawn = await compose(from, ids, { separate: true, fontStyle: style })
  const leaves = await sketch(from, ids, { fontStyle: style })
  const view = documentView(document, drawn, leaves, { renderer: documentRenderer(style === 'sans' ? drawn.stroke : null) })
  if (!view.scopes || !view.complete) return null
  const hash = new Bun.CryptoHasher('sha256').update(`${ids}\n${layout}`).digest('hex').slice(0, 12)
  const { defs, body } = scopesMarkup(view.scopes, {
    ink: 'currentColor',
    idPrefix: `g${hash}`,
    emoji: drawn.emoji,
    cut: drawn.cut,
    cutLeaf: drawn.parts?.find(part => part.cut)?.leaf ?? null,
    layers: false,
  })
  return defs + body
}

export type BuildOptions = {
  origin?: string
  styles?: readonly GlyphStyle[]
  cacheDir?: string
  date?: Date
  concurrency?: number
  fetcher?: typeof fetch
  log?: (line: string) => void
}

export type StyleBuild = {
  style: GlyphStyle
  files: Record<string, Uint8Array>
  sources: string[]
}

export async function buildStylePart(
  records: FontRow[],
  style: GlyphStyle,
  options: Omit<BuildOptions, 'styles'> = {},
): Promise<StyleBuild> {
  const origin = options.origin ?? 'https://rare.glyphatlas.org'
  const date = options.date ?? new Date()
  const concurrency = Math.max(1, options.concurrency ?? DEFAULT_CONCURRENCY)
  const log = options.log ?? console.log
  const get = cachedFetcher(options.cacheDir, options.fetcher)
  const files: Record<string, Uint8Array> = {}
  const covers = new Map<string, Promise<Path | null>>()

  const coverPath = (key: string) => {
    let pending = covers.get(key)
    if (!pending) {
      pending = get(`${origin}/media/v2/${key}`).then(async response => {
        if (!response.ok) return null
        const bytes = new Uint8Array(await response.arrayBuffer())
        return traceEvidenceBytes(bytes, key).catch(() => null)
      }).catch(() => null)
      covers.set(key, pending)
    }
    return pending
  }

  const startTime = Date.now()
  const base = composerUrl(style)
  const manifestRes = await get(`${base}/manifest.json`).catch(() => null)
  if (manifestRes?.ok) {
    const manifest = await manifestRes.json() as { licences?: unknown }
    if (manifest.licences !== undefined) files['licences/' + style + '.json'] = strToU8(JSON.stringify(manifest.licences, null, 2))
  }
  const exported = exportSource(base, { fetch: get })
  const sourcesMap = new Map<string, ReturnType<typeof sourceFor>>()
  const getSource = (ids: string, separate = false) => {
    const traits = traitsOf(ids)
    const key = `${traitKey(traits)}:${separate ? 1 : 0}`
    let found = sourcesMap.get(key)
    if (!found) {
      found = sourceFor(ids, { base, fontStyle: style, traits, separate, exported })
      sourcesMap.set(key, found)
    }
    return found
  }

  const recordSources = new Array<string>(records.length)
  let composerCount = 0, evidenceCount = 0, placeholderCount = 0, completed = 0

  for (let start = 0; start < records.length || start === 0; start += PART_SIZE) {
    const batch = records.slice(start, start + PART_SIZE)
    const glyphs = new Array<{ id: number; path: Path }>(batch.length)
    let next = 0
    const worker = async () => {
      while (next < batch.length) {
        const i = next++
        const row = batch[i]
        let path: Path | null = null
        let source = 'placeholder'
        if (isShuishu(row.ids)) {
          path = missingOutline()
          source = 'placeholder-shuishu'
        } else {
          if (row.ids) {
            const ids = cleanIds(row.ids)
            if (ids) {
              const layout = layoutText(layoutForStyle(cleanLayout(row.layout, ids), style))
              try {
                if (layout) {
                  const svg = await composeAdjusted(getSource(ids, true), ids, layout, style)
                  if (svg) path = await traceAdjustedSvg(svg)
                }
                if (!path?.commands.length) {
                  const drawn = (await compose(getSource(ids), ids, { fontStyle: style })).d
                  if (drawn) path = outline(drawn)
                }
                if (path?.commands.length) source = 'composer'
              } catch {
                path = null
              }
            }
          }
          if (!path?.commands.length && row.cover_key && row.marked_sighting) {
            const traced = await coverPath(row.cover_key)
            if (traced?.commands.length) {
              path = traced
              source = 'evidence'
            }
          }
          if (!path?.commands.length) {
            path = missingOutline()
            source = 'placeholder'
          }
        }
        if (source === 'composer') composerCount++
        else if (source === 'evidence') evidenceCount++
        else placeholderCount++
        recordSources[start + i] = source
        glyphs[i] = { id: row.id, path }
        completed++
        if (completed % 1000 === 0) {
          const elapsed = ((Date.now() - startTime) / 1000).toFixed(1)
          log(`${style}: ${completed}/${records.length} (${elapsed}s, ${get.stats().networkFetches} fetches)`)
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, batch.length)) }, worker))
    const part = start > 0 ? ' ' + (1 + start / PART_SIZE) : ''
    Object.assign(files, fontFiles(faceNames[style] + part, glyphs, date))
  }
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1)
  log(`${style} (${composerVersion(style)}): ${composerCount} composer, ${evidenceCount} evidence, ${placeholderCount} placeholder in ${elapsed}s (${get.stats().networkFetches} fetches)`)
  return { style, files, sources: recordSources }
}

export function packFontBundle(
  records: FontRow[],
  parts: readonly StyleBuild[],
  options: { origin?: string; date?: Date } = {},
): Uint8Array {
  const origin = options.origin ?? 'https://rare.glyphatlas.org'
  const date = options.date ?? new Date()
  const files: Record<string, Uint8Array> = collectLicences()
  const stylesMeta = parts.map(({ style }) => {
    const version = composerDrawing(style), adjustedVersion = composerDrawing(style, true)
    return { style, version, ...(adjustedVersion !== version && { adjustedVersion }), source: composerUrl(style) }
  })
  const mapping = records.map((row, idx) => ({
    record: recordCode(row.id),
    unicode: 'U+' + privateCode(row.id).toString(16).toUpperCase(),
    evidence: row.marked_sighting ? new URL(`/en/${recordCode(row.id)}#sighting-${row.marked_sighting}`, origin).href : undefined,
    character: String.fromCodePoint(privateCode(row.id)),
    sources: Object.fromEntries(parts.map(part => [part.style, part.sources[idx]])) as Record<string, string>,
  }))
  for (const part of parts) Object.assign(files, part.files)
  files['mapping.json'] = strToU8(JSON.stringify({ generated: date.toISOString(), styles: stylesMeta, records: mapping }, null, 2))
  return new Uint8Array(zipSync(files, { level: 3 }))
}

export async function buildFontBundle(records: FontRow[], options: BuildOptions = {}): Promise<Uint8Array> {
  const stylesList = options.styles ?? GLYPH_STYLES
  const date = options.date ?? new Date()
  const parts: StyleBuild[] = []
  for (const style of stylesList) {
    parts.push(await buildStylePart(records, style, { ...options, date }))
  }
  return packFontBundle(records, parts, { origin: options.origin, date })
}

function writeStyleDir(outDir: string, part: StyleBuild) {
  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, 'meta.json'), JSON.stringify({ style: part.style, sources: part.sources }))
  for (const [rel, bytes] of Object.entries(part.files)) {
    const target = join(outDir, 'files', rel)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, bytes)
  }
}

function readStyleDir(dir: string): StyleBuild {
  const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8')) as { style: GlyphStyle; sources: string[] }
  const files: Record<string, Uint8Array> = {}
  const filesRoot = join(dir, 'files')
  const walk = (current: string, prefix: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name)
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.isDirectory()) walk(full, rel)
      else files[rel] = new Uint8Array(readFileSync(full))
    }
  }
  if (existsSync(filesRoot)) walk(filesRoot, '')
  return { style: meta.style, files, sources: meta.sources }
}

if (import.meta.main) {
  const usage = [
    'usage:',
    '  bun scripts/build-fonts.ts query <records.json> [--local|--remote]',
    '  bun scripts/build-fonts.ts style <style> <records.json> <outDir> [--origin https://...] [--cache <dir>]',
    '  bun scripts/build-fonts.ts pack <records.json> <partsDir> <out.zip> [--origin https://...]',
    '  bun scripts/build-fonts.ts build <out.zip> [--local|--remote] [--origin https://...] [--cache <dir>]',
    '  bun scripts/build-fonts.ts upload <out.zip> [--local|--remote]',
  ].join('\n')
  const args = process.argv.slice(2)
  const [command] = args
  const where = args.includes('--local') ? '--local' : '--remote'
  const flagValue = (name: string) => {
    const idx = args.indexOf(name)
    return idx >= 0 ? args[idx + 1] : undefined
  }
  const origin = flagValue('--origin') ?? 'https://rare.glyphatlas.org'
  const cacheDir = flagValue('--cache')

  if (command === 'query' && args[1]) {
    const outFile = args[1]
    const records = JSON.parse(executeD1(where, '--json', '--command', RECORDS_SQL))[0].results as FontRow[]
    mkdirSync(dirname(outFile), { recursive: true })
    writeFileSync(outFile, JSON.stringify(records))
    console.log(`Wrote ${records.length} live records to ${outFile}`)
  } else if (command === 'style' && args[1] && args[2] && args[3]) {
    const style = glyphStyleOf(args[1])
    if (style !== args[1]) throw new Error(`Unknown style: ${args[1]}`)
    const records = JSON.parse(readFileSync(args[2], 'utf8')) as FontRow[]
    const part = await buildStylePart(records, style, { origin, cacheDir })
    writeStyleDir(args[3], part)
  } else if (command === 'pack' && args[1] && args[2] && args[3]) {
    const records = JSON.parse(readFileSync(args[1], 'utf8')) as FontRow[]
    const partsDir = args[2], outFile = args[3]
    const parts = GLYPH_STYLES.map(style => readStyleDir(join(partsDir, style)))
    const zip = packFontBundle(records, parts, { origin })
    mkdirSync(dirname(outFile), { recursive: true })
    writeFileSync(outFile, zip)
    console.log(`Packed ${outFile} (${(zip.byteLength / 1024 / 1024).toFixed(2)} MiB)`)
  } else if (command === 'build' && args[1]) {
    const outFile = args[1]
    const records = JSON.parse(executeD1(where, '--json', '--command', RECORDS_SQL))[0].results as FontRow[]
    console.log(`Loaded ${records.length} live records from D1 (${where})`)
    const zip = await buildFontBundle(records, { origin, cacheDir })
    mkdirSync(dirname(outFile), { recursive: true })
    writeFileSync(outFile, zip)
    console.log(`Wrote ${outFile} (${(zip.byteLength / 1024 / 1024).toFixed(2)} MiB)`)
  } else if (command === 'upload' && args[1]) {
    const outFile = args[1]
    const run = Bun.spawnSync(
      ['bunx', 'wrangler', 'r2', 'object', 'put', `${R2_BUCKET}/${FONT_BUNDLE_KEY}`, '--file', outFile, '--content-type', 'application/zip', where],
      { cwd: ROOT, stdio: ['inherit', 'inherit', 'inherit'] },
    )
    if (run.exitCode !== 0) process.exit(run.exitCode)
  } else {
    throw new Error(usage)
  }
}

// Maps PUA code points in a community character table (or PUA font) to already-encoded Unicode
// characters by comparing glyph shapes and optional IDS descriptions against reference CJK fonts
// and BabelStone's IDS table. Remaining unencoded entries are exported for 珍字集覽.
//
//   bun scripts/map-pua-table.ts --table <path> --pua-font <font.ttf> --ref-font <cjk.ttf> \
//     [--out-table <mapped.tsv>] [--out-map <map.tsv|json>] [--out-unencoded <unencoded.tsv|json>]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { decode as decodePng } from 'fast-png'
import { parse as parseFont, type Font, type Path } from 'opentype.js'
import { parseDescriptions } from '../src/lib/character-tables'
import { buildIndex, type Index } from '../src/lib/encoded-index'
import {
  createReferenceIndex,
  DEFAULT_CANDIDATE_LIMIT,
  DEFAULT_EXACT_THRESHOLD,
  DEFAULT_MIN_MARGIN,
  DEFAULT_REVIEW_THRESHOLD,
  extractFontPuaPaths,
  extractPuaCodePoints,
  formatMappingTsv,
  indexFontEncodedGlyphs,
  isPuaCodePoint,
  mapPuaEntries,
  parseCodePointToken,
  parseCommunityTable,
  resolveColumnIndex,
  rewriteTableWithMappings,
  serializeCommunityTable,
  summarizeMapping,
  type CommunityTable,
  type MappingSummary,
  type PuaInputEntry,
  type PuaMappingResult,
} from '../src/lib/pua-mapping'

export type RunPuaMappingOptions = {
  tablePath?: string
  puaFontPaths?: string[]
  refFontPaths?: string[]
  includePuaFontEncoded?: boolean
  column?: string | number
  idsColumn?: string | number
  imageColumn?: string | number
  imageDir?: string
  delimiter?: string
  hasHeader?: boolean
  useIdsTable?: boolean
  idsTablePath?: string
  exactThreshold?: number
  reviewThreshold?: number
  minMargin?: number
  limit?: number
  outTablePath?: string
  outMapPath?: string
  outUnencodedPath?: string
}

export type RunPuaMappingOutput = {
  results: PuaMappingResult[]
  summary: MappingSummary
  rewrittenTable?: { text: string; replacedCells: number; replacedChars: number }
}

function loadFont(path: string): Font {
  const buf = readFileSync(path)
  return parseFont(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))
}

function pngToRgba(path: string): { data: Uint8Array; width: number; height: number } | null {
  if (!existsSync(path)) return null
  const decoded = decodePng(readFileSync(path))
  const { width, height, channels, data } = decoded
  const maxVal = decoded.depth === 16 ? 65535 : 255
  const scale = (v: number) => Math.round((v / maxVal) * 255)
  const rgba = new Uint8Array(width * height * 4)
  if (channels === 4) {
    for (let i = 0; i < width * height * 4; i++) rgba[i] = scale(data[i])
  } else if (channels === 3) {
    for (let i = 0; i < width * height; i++) {
      rgba[4 * i] = scale(data[3 * i])
      rgba[4 * i + 1] = scale(data[3 * i + 1])
      rgba[4 * i + 2] = scale(data[3 * i + 2])
      rgba[4 * i + 3] = 255
    }
  } else if (channels === 2) {
    for (let i = 0; i < width * height; i++) {
      const g = scale(data[2 * i])
      rgba[4 * i] = rgba[4 * i + 1] = rgba[4 * i + 2] = g
      rgba[4 * i + 3] = scale(data[2 * i + 1])
    }
  } else if (channels === 1) {
    for (let i = 0; i < width * height; i++) {
      const g = scale(data[i])
      rgba[4 * i] = rgba[4 * i + 1] = rgba[4 * i + 2] = g
      rgba[4 * i + 3] = 255
    }
  } else {
    return null
  }
  return { data: rgba, width, height }
}

async function loadIdsIndex(idsTablePath: string): Promise<Index> {
  const raw = readFileSync(idsTablePath)
  const text = new TextDecoder().decode(idsTablePath.endsWith('.gz') ? gunzipSync(raw) : raw)
  const descriptions = parseDescriptions(text)
  return buildIndex(descriptions, work => setTimeout(work, 0))
}

function writeOut(path: string, content: string): void {
  mkdirSync(dirname(resolve(path)), { recursive: true })
  writeFileSync(path, content, 'utf8')
}

function buildEntriesFromTable(
  table: CommunityTable,
  puaPaths: Map<number, Path>,
  options: {
    columnIndex: number | null
    idsColumnIndex: number | null
    imageColumnIndex: number | null
    imageDir: string
  },
): PuaInputEntry[] {
  const entries = new Map<number, PuaInputEntry>()

  for (const row of table.rows) {
    const targetCells = options.columnIndex !== null ? [row[options.columnIndex] ?? ''] : row
    const cps: number[] = []
    for (const cell of targetCells) {
      if (options.columnIndex !== null) {
        const direct = parseCodePointToken(cell, { allowBareHex: true })
        if (direct !== null && isPuaCodePoint(direct)) {
          cps.push(direct)
          continue
        }
      }
      cps.push(...extractPuaCodePoints(cell))
    }
    if (!cps.length) continue

    const idsVal = options.idsColumnIndex !== null ? (row[options.idsColumnIndex] ?? '').trim() || null : null
    const imageCell = options.imageColumnIndex !== null ? (row[options.imageColumnIndex] ?? '').trim() : ''
    const metadata: Record<string, string> = {}
    if (table.headers) {
      table.headers.forEach((h, i) => {
        if (row[i] !== undefined && row[i] !== '') metadata[h] = row[i]
      })
    }

    for (const cp of cps) {
      if (entries.has(cp)) continue
      const path = puaPaths.get(cp) ?? null
      const image = !path && imageCell ? pngToRgba(resolve(options.imageDir, imageCell)) : null
      entries.set(cp, {
        codePoint: cp,
        ids: cps.length === 1 ? idsVal : null,
        path,
        image,
        metadata: Object.keys(metadata).length ? metadata : undefined,
      })
    }
  }

  return [...entries.values()]
}

export async function runPuaMapping(options: RunPuaMappingOptions): Promise<RunPuaMappingOutput> {
  const puaFontPaths = options.puaFontPaths ?? []
  const refFontPaths = options.refFontPaths ?? []
  const includePuaFontEncoded = options.includePuaFontEncoded ?? true

  if (!options.tablePath && !puaFontPaths.length) {
    throw new Error('Provide at least --table <path> or --pua-font <path>')
  }

  const puaPaths = new Map<number, Path>()
  const referenceIndex = createReferenceIndex()

  for (const fontPath of puaFontPaths) {
    const font = loadFont(fontPath)
    for (const [cp, path] of extractFontPuaPaths(font)) {
      if (!puaPaths.has(cp)) puaPaths.set(cp, path)
    }
    if (includePuaFontEncoded) indexFontEncodedGlyphs(font, referenceIndex)
  }

  for (const fontPath of refFontPaths) {
    indexFontEncodedGlyphs(loadFont(fontPath), referenceIndex)
  }

  let table: CommunityTable | null = null
  let columnIndex: number | null = null
  let entries: PuaInputEntry[] = []

  if (options.tablePath) {
    const text = readFileSync(options.tablePath, 'utf8')
    table = parseCommunityTable(text, { delimiter: options.delimiter, hasHeader: options.hasHeader })
    columnIndex = resolveColumnIndex(table, options.column)
    const idsColumnIndex = resolveColumnIndex(table, options.idsColumn)
    const imageColumnIndex = resolveColumnIndex(table, options.imageColumn)
    const imageDir = options.imageDir ?? dirname(resolve(options.tablePath))
    entries = buildEntriesFromTable(table, puaPaths, { columnIndex, idsColumnIndex, imageColumnIndex, imageDir })
  } else {
    entries = [...puaPaths.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([codePoint, path]) => ({ codePoint, path }))
  }

  const needsIds = entries.some(e => Boolean(e.ids))
  let idsIndex: Index | undefined
  if (needsIds && (options.useIdsTable ?? true)) {
    const idsTablePath = options.idsTablePath ?? resolve('node_modules/ids-input/data/babelstone-ids.tsv.gz')
    if (existsSync(idsTablePath)) idsIndex = await loadIdsIndex(idsTablePath)
  }

  const results = mapPuaEntries(entries, {
    referenceIndex: referenceIndex.entries.length ? referenceIndex : undefined,
    idsIndex,
    exactThreshold: options.exactThreshold ?? DEFAULT_EXACT_THRESHOLD,
    reviewThreshold: options.reviewThreshold ?? DEFAULT_REVIEW_THRESHOLD,
    minMargin: options.minMargin ?? DEFAULT_MIN_MARGIN,
    limit: options.limit ?? DEFAULT_CANDIDATE_LIMIT,
  })
  const summary = summarizeMapping(results)

  let rewrittenTable: RunPuaMappingOutput['rewrittenTable']
  if (table) {
    const rewritten = rewriteTableWithMappings(table, results, { columnIndex })
    rewrittenTable = {
      text: serializeCommunityTable(rewritten.table),
      replacedCells: rewritten.replacedCells,
      replacedChars: rewritten.replacedChars,
    }
    if (options.outTablePath) writeOut(options.outTablePath, rewrittenTable.text)
  }

  if (options.outMapPath) {
    const content = options.outMapPath.endsWith('.json')
      ? JSON.stringify({ summary, results }, null, 2) + '\n'
      : formatMappingTsv(results)
    writeOut(options.outMapPath, content)
  }

  if (options.outUnencodedPath) {
    const unencoded = results.filter(r => r.status === 'unencoded')
    const content = options.outUnencodedPath.endsWith('.json')
      ? JSON.stringify(
          unencoded.map(r => ({
            pua_char: r.puaChar,
            pua_code: r.puaCode,
            ids: r.ids,
            metadata: r.metadata ?? {},
          })),
          null,
          2,
        ) + '\n'
      : formatMappingTsv(unencoded)
    writeOut(options.outUnencodedPath, content)
  }

  return { results, summary, rewrittenTable }
}

function usage(message?: string): never {
  if (message) console.error(`Error: ${message}\n`)
  console.error([
    'Usage:',
    '  bun scripts/map-pua-table.ts [--table <path>] [--pua-font <path> ...] [--ref-font <path> ...]',
    '',
    'Options:',
    '  --table <path>              Input community table (.tsv, .csv, .txt)',
    '  --pua-font <path>           PUA font (.ttf, .otf) supplying PUA glyph outlines (repeatable)',
    '  --ref-font <path>           Reference CJK font (.ttf, .otf) with encoded glyphs (repeatable)',
    '  --no-pua-font-encoded       Do not index encoded CJK glyphs inside --pua-font',
    '  --column <name|index>       Column holding PUA characters/codes (default: scan all cells)',
    '  --ids-column <name|index>   Column holding IDS descriptions',
    '  --image-column <name|index> Column holding PNG glyph image paths',
    '  --image-dir <dir>           Base directory for relative image paths (default: table directory)',
    '  --no-header                 Treat first row of table as data',
    '  --no-ids-table              Skip loading BabelStone IDS table',
    '  --threshold <0..1>          Auto-map shape similarity threshold (default: 0.85)',
    '  --review-threshold <0..1>   Review shape similarity threshold (default: 0.68)',
    '  --min-margin <0..1>         Minimum top-1 vs top-2 margin to auto-map (default: 0.05)',
    '  --limit <n>                 Max candidates per PUA code point (default: 5)',
    '  --out-table <path>          Write rewritten table with confirmed PUA code points replaced',
    '  --out-map <path>            Write full mapping report (.tsv or .json)',
    '  --out-unencoded <path>      Write remaining unencoded entries (.tsv or .json) for 珍字集覽',
  ].join('\n'))
  process.exit(1)
}

function parseUnitFloat(raw: string | undefined, name: string): number {
  const n = Number(raw)
  if (!raw || !Number.isFinite(n) || n < 0 || n > 1) usage(`${name} must be a number between 0 and 1`)
  return n
}

function parsePositiveInt(raw: string | undefined, name: string): number {
  if (!raw || !/^[1-9]\d*$/.test(raw)) usage(`${name} must be a positive integer`)
  return Number(raw)
}

async function main() {
  const args = process.argv.slice(2)
  if (!args.length || args.includes('--help') || args.includes('-h')) usage()

  const options: RunPuaMappingOptions = { puaFontPaths: [], refFontPaths: [] }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    switch (arg) {
      case '--table': options.tablePath = args[++i]; break
      case '--pua-font': options.puaFontPaths!.push(args[++i]); break
      case '--ref-font': options.refFontPaths!.push(args[++i]); break
      case '--no-pua-font-encoded': options.includePuaFontEncoded = false; break
      case '--column': options.column = args[++i]; break
      case '--ids-column': options.idsColumn = args[++i]; break
      case '--image-column': options.imageColumn = args[++i]; break
      case '--image-dir': options.imageDir = args[++i]; break
      case '--no-header': options.hasHeader = false; break
      case '--no-ids-table': options.useIdsTable = false; break
      case '--threshold': options.exactThreshold = parseUnitFloat(args[++i], '--threshold'); break
      case '--review-threshold': options.reviewThreshold = parseUnitFloat(args[++i], '--review-threshold'); break
      case '--min-margin': options.minMargin = parseUnitFloat(args[++i], '--min-margin'); break
      case '--limit': options.limit = parsePositiveInt(args[++i], '--limit'); break
      case '--out-table': options.outTablePath = args[++i]; break
      case '--out-map': options.outMapPath = args[++i]; break
      case '--out-unencoded': options.outUnencodedPath = args[++i]; break
      default: usage(`Unknown option: ${arg}`)
    }
  }

  const out = await runPuaMapping(options)
  if (!options.outMapPath && !options.outTablePath && !options.outUnencodedPath) {
    process.stdout.write(formatMappingTsv(out.results))
  }
  const s = out.summary
  console.error(
    `PUA mapping complete: ${s.total} unique PUA code points — ` +
    `${s.encoded} encoded, ${s.review} review, ${s.unencoded} unencoded, ${s.missingGlyph} missing-glyph` +
    (out.rewrittenTable ? ` (replaced ${out.rewrittenTable.replacedChars} occurrences in ${out.rewrittenTable.replacedCells} cells)` : ''),
  )
}

if (import.meta.main) {
  main().catch(err => {
    console.error(err instanceof Error ? err.message : String(err))
    process.exit(1)
  })
}

import { afterEach, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { encode as encodePng } from 'fast-png'
import { Font, Glyph, Path, parse as parseFont } from 'opentype.js'
import { runPuaMapping } from '../../scripts/map-pua-table'
import { parseDescriptions } from './character-tables'
import { buildIndex } from './encoded-index'
import {
  extractFontPuaPaths,
  extractPuaCodePoints,
  formatCodePoint,
  formatMappingTsv,
  ideographPriority,
  indexFontEncodedGlyphs,
  isPuaChar,
  isPuaCodePoint,
  mapPuaEntries,
  matchGlyphShape,
  outlineFingerprint,
  parseCodePointToken,
  parseCommunityTable,
  rasterizePath,
  rasterizeRgba,
  rewriteTableWithMappings,
  serializeCommunityTable,
  shapeSimilarity,
  signatureFromPath,
  signatureFromRgba,
  summarizeMapping,
} from './pua-mapping'
import { missingOutline, outline } from './pua-font'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

function makeTempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'pua-mapping-test-'))
  tempDirs.push(dir)
  return dir
}

/** Builds a valid OpenType font in memory from `(unicode, svgPath)` pairs and round-trips it through `parseFont`. */
function makeFont(entries: readonly [number, string][], name = 'TestFont'): Font {
  const glyphs = [
    new Glyph({ name: '.notdef', advanceWidth: 1000, path: missingOutline() }),
    ...entries.map(([unicode, d], i) => new Glyph({
      name: `g${i}_${unicode.toString(16)}`,
      unicode,
      advanceWidth: 1000,
      path: outline(d),
    })),
  ]
  const font = new Font({
    familyName: name,
    styleName: 'Regular',
    unitsPerEm: 1000,
    ascender: 880,
    descender: -120,
    glyphs,
  })
  return parseFont(font.toArrayBuffer())
}

// Distinct geometric CJK-like shapes in 1000x1000 SVG space.
const SHAPE_HBAR = 'M100 420H900V580H100Z' // 一-like horizontal bar
const SHAPE_HBAR_THICK = 'M95 405H905V595H95Z' // slightly thicker horizontal bar (cross-font variant)
const SHAPE_VBAR = 'M420 100H580V900H420Z' // 丨-like vertical bar
const SHAPE_CROSS = 'M100 420H900V580H100Z M420 100H580V900H420Z' // 十-like cross
const SHAPE_CROSS_THICK = 'M95 405H905V595H95Z M405 95H595V905H405Z' // thicker 十-like cross
const SHAPE_BOX = 'M150 150H850V850H150Z M280 280V720H720V280Z' // 口-like hollow square
const SHAPE_L = 'M150 150H320V720H850V850H150Z' // L-like shape
const SHAPE_NOVEL = 'M150 150H850V300H580V700H850V850H150V700H420V300H150Z' // 工-like novel shape

test('PUA detection covers BMP, Plane 15, and Plane 16 while excluding noncharacters and CJK', () => {
  for (const cp of [0xe000, 0xe123, 0xf8ff, 0xf0000, 0xffffd, 0x100000, 0x10fffd]) {
    expect(isPuaCodePoint(cp)).toBe(true)
    expect(isPuaChar(String.fromCodePoint(cp))).toBe(true)
  }
  for (const cp of [0x4e00, 0x9fff, 0xdfff, 0xf900, 0xffffe, 0xfffff, 0x10fffe, 0x10ffff, 0x20000]) {
    expect(isPuaCodePoint(cp)).toBe(false)
  }
  expect(isPuaChar('\uE001\uE002')).toBe(false)
  expect(formatCodePoint(0xe001)).toBe('U+E001')
  expect(formatCodePoint(0xf0012)).toBe('U+F0012')
  expect(ideographPriority(0x4e00)).toBeLessThan(ideographPriority(0x3400))
  expect(ideographPriority(0x3400)).toBeLessThan(ideographPriority(0x20000))
  expect(ideographPriority(0x20000)).toBeLessThan(ideographPriority(0xf900))
})

test('parseCodePointToken and extractPuaCodePoints handle literal PUA chars, surrogate pairs, and U+XXXX tokens', () => {
  expect(parseCodePointToken('\uE005')).toBe(0xe005)
  expect(parseCodePointToken('\u{F000A}')).toBe(0xf000a)
  expect(parseCodePointToken('U+E005')).toBe(0xe005)
  expect(parseCodePointToken('0x100001')).toBe(0x100001)
  expect(parseCodePointToken('E005')).toBeNull()
  expect(parseCodePointToken('E005', { allowBareHex: true })).toBe(0xe005)

  const mixed = `聲符\uE001、\u{F0002}與U+E001及0xE003還有正常字木`
  expect(extractPuaCodePoints(mixed)).toEqual([0xe001, 0xf0002, 0xe003])
})

test('outlineFingerprint is invariant to translation and uniform scaling and rejects empty paths', () => {
  const a = outline('M100 100H500V500H100Z')
  const shiftedAndScaled = outline('M200 250H1000V1050H200Z')
  const different = outline(SHAPE_L)
  expect(outlineFingerprint(a)).not.toBeNull()
  expect(outlineFingerprint(a)).toBe(outlineFingerprint(shiftedAndScaled))
  expect(outlineFingerprint(a)).not.toBe(outlineFingerprint(different))
  expect(outlineFingerprint(new Path())).toBeNull()
})

test('rasterizePath and rasterizeRgba produce high similarity for matching shapes and low for distinct shapes', () => {
  const crossA = signatureFromPath(0xe001, outline(SHAPE_CROSS))!
  const crossThick = signatureFromPath(0x5341, outline(SHAPE_CROSS_THICK))!
  const box = signatureFromPath(0x53e3, outline(SHAPE_BOX))!
  const hbar = signatureFromPath(0x4e00, outline(SHAPE_HBAR))!

  expect(shapeSimilarity(crossA, crossA)).toBe(1)
  expect(shapeSimilarity(crossA, crossThick)).toBeGreaterThan(0.85)
  expect(shapeSimilarity(crossA, box)).toBeLessThan(0.5)
  expect(shapeSimilarity(crossA, hbar)).toBeLessThan(0.55)
  expect(rasterizePath(new Path())).toBeNull()

  // Render a 64x64 RGBA PNG-like image of the same cross and compare to vector outline.
  const w = 64, h = 64
  const rgba = new Uint8Array(w * h * 4).fill(255)
  const paint = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * w + x) * 4
        rgba[i] = rgba[i + 1] = rgba[i + 2] = 0
      }
    }
  }
  paint(6, 27, 58, 37)
  paint(27, 6, 37, 58)
  const fromImage = signatureFromRgba(0xe002, rgba, w, h)!
  expect(fromImage).not.toBeNull()
  expect(shapeSimilarity(fromImage, crossA)).toBeGreaterThan(0.85)
  expect(rasterizeRgba(new Uint8Array(w * h * 4).fill(255), w, h)).toBeNull()
})

test('font indexing and mapPuaEntries distinguish exact outlines, cross-font shapes, compatibility ties, unencoded, and missing glyphs', () => {
  const refFont = makeFont([
    [0x4e00, SHAPE_HBAR],       // 一 (unified BMP)
    [0xf900, SHAPE_HBAR],       // 豈 compat slot carrying same outline to test unified preference
    [0x4e28, SHAPE_VBAR],       // 丨
    [0x5341, SHAPE_CROSS],      // 十
    [0x53e3, SHAPE_BOX],        // 口
  ], 'RefCJK')

  const puaFont = makeFont([
    [0xe001, SHAPE_HBAR],         // exact outline copy of 一 (also matches compat F900, must pick unified 一)
    [0xe002, SHAPE_CROSS_THICK],  // cross-font slightly thicker 十
    [0xe003, SHAPE_NOVEL],        // unencoded novel glyph
    [0xf0001, SHAPE_BOX],         // Plane 15 PUA exact match to 口
  ], 'CommunityPUA')

  const refIndex = indexFontEncodedGlyphs(refFont)
  const puaPaths = extractFontPuaPaths(puaFont)

  const results = mapPuaEntries(
    [
      { codePoint: 0xe001, path: puaPaths.get(0xe001) },
      { codePoint: 0xe002, path: puaPaths.get(0xe002) },
      { codePoint: 0xe003, path: puaPaths.get(0xe003) },
      { codePoint: 0xe004, path: puaPaths.get(0xe004) ?? null }, // missing from font
      { codePoint: 0xf0001, path: puaPaths.get(0xf0001) },
    ],
    { referenceIndex: refIndex },
  )

  expect(results.map(r => [r.puaCode, r.status, r.mappedChar, r.method])).toEqual([
    ['U+E001', 'encoded', '一', 'outline-exact'],
    ['U+E002', 'encoded', '十', 'shape'],
    ['U+E003', 'unencoded', null, null],
    ['U+E004', 'missing-glyph', null, null],
    ['U+F0001', 'encoded', '口', 'outline-exact'],
  ])
  expect(summarizeMapping(results)).toEqual({
    total: 5,
    encoded: 3,
    review: 0,
    unencoded: 1,
    missingGlyph: 1,
  })
})

test('ambiguous exact outlines between two unified ideographs are flagged for review unless disambiguated by IDS', async () => {
  const refFont = makeFont([
    [0x4f11, SHAPE_CROSS], // 休
    [0x597d, SHAPE_CROSS], // 好 (deliberately identical outline to simulate ambiguity)
  ], 'AmbiguousRef')
  const refIndex = indexFontEncodedGlyphs(refFont)
  const table = parseDescriptions(gunzipSync(readFileSync('node_modules/ids-input/data/babelstone-ids.tsv.gz')).toString())
  const idsIndex = await buildIndex(table, work => setTimeout(work, 0))

  const results = mapPuaEntries(
    [
      { codePoint: 0xe010, path: outline(SHAPE_CROSS) },                  // ambiguous without IDS -> review
      { codePoint: 0xe011, path: outline(SHAPE_CROSS), ids: '⿰亻木' },   // disambiguated by IDS -> 休
      { codePoint: 0xe012, ids: '⿰女子' },                               // IDS-only exact -> 好
      { codePoint: 0xe013, ids: '⿰木𠂢' },                               // unencoded IDS -> unencoded
    ],
    { referenceIndex: refIndex, idsIndex },
  )

  expect(results[0]).toMatchObject({ puaCode: 'U+E010', status: 'review', mappedChar: null })
  expect(results[1]).toMatchObject({ puaCode: 'U+E011', status: 'encoded', mappedChar: '休', method: 'ids+shape' })
  expect(results[2]).toMatchObject({ puaCode: 'U+E012', status: 'encoded', mappedChar: '好', method: 'ids-exact' })
  expect(results[3]).toMatchObject({ puaCode: 'U+E013', status: 'unencoded', mappedChar: null })
})

test('community table parsing and rewriting replace confirmed PUA chars/codes and preserve unencoded entries', () => {
  const raw = '\uFEFF# 喃字聲符表草稿\nchar\tphonetic\tcode\tnote\n\uE001\tba\tU+E001\t含\uE001與\uE003\n\uE003\tla\tU+E003\t未編碼\n'
  const table = parseCommunityTable(raw)
  expect(table.headers).toEqual(['char', 'phonetic', 'code', 'note'])
  expect(table.rows).toHaveLength(2)

  const refIndex = indexFontEncodedGlyphs(makeFont([[0x4e00, SHAPE_HBAR]]))
  const results = mapPuaEntries(
    [
      { codePoint: 0xe001, path: outline(SHAPE_HBAR) },
      { codePoint: 0xe003, path: outline(SHAPE_NOVEL) },
    ],
    { referenceIndex: refIndex },
  )

  const rewritten = rewriteTableWithMappings(table, results)
  expect(rewritten.replacedChars).toBe(3) // literal E001 in col 0, U+E001 in col 2, literal E001 in col 3
  expect(rewritten.replacedCells).toBe(3)
  expect(serializeCommunityTable(rewritten.table)).toBe(
    'char\tphonetic\tcode\tnote\n一\tba\tU+4E00\t含一與\uE003\n\uE003\tla\tU+E003\t未編碼\n',
  )
  expect(formatMappingTsv(results)).toContain('U+E001\tencoded\t一\tU+4E00')
  expect(formatMappingTsv(results)).toContain('U+E003\tunencoded')

  // CSV with quoted commas.
  const csv = parseCommunityTable('char,note\n"\uE001","a, b"\n')
  expect(csv.delimiter).toBe(',')
  expect(csv.rows[0]).toEqual(['\uE001', 'a, b'])
})

test('runPuaMapping CLI runner processes table, PUA font, reference font, PNG crop, and writes outputs', async () => {
  const dir = makeTempDir()
  const refFontPath = join(dir, 'ref.otf')
  const puaFontPath = join(dir, 'pua.otf')
  const imgPath = join(dir, 'e004.png')
  const tablePath = join(dir, 'sawndip.tsv')
  const outTablePath = join(dir, 'mapped.tsv')
  const outMapPath = join(dir, 'map.json')
  const outUnencodedPath = join(dir, 'unencoded.json')

  writeFileSync(refFontPath, Buffer.from(makeFont([
    [0x4e00, SHAPE_HBAR],
    [0x5341, SHAPE_CROSS],
    [0x53e3, SHAPE_BOX],
  ], 'Ref').toArrayBuffer()))

  writeFileSync(puaFontPath, Buffer.from(makeFont([
    [0xe001, SHAPE_HBAR],
    [0xe002, SHAPE_NOVEL],
  ], 'Pua').toArrayBuffer()))

  // Create a PNG image for U+E004 (not in pua.otf) depicting SHAPE_CROSS.
  const size = 64
  const rgba = new Uint8Array(size * size * 4).fill(255)
  for (let y = 27; y < 37; y++) {
    for (let x = 6; x < 58; x++) {
      const i = (y * size + x) * 4
      rgba[i] = rgba[i + 1] = rgba[i + 2] = 0
    }
  }
  for (let y = 6; y < 58; y++) {
    for (let x = 27; x < 37; x++) {
      const i = (y * size + x) * 4
      rgba[i] = rgba[i + 1] = rgba[i + 2] = 0
    }
  }
  writeFileSync(imgPath, encodePng({ width: size, height: size, data: rgba }))

  writeFileSync(
    tablePath,
    [
      'char\treading\timg',
      '\uE001\tyat\t',
      '\uE002\tsaw\t',
      '\uE004\tsip\te004.png',
    ].join('\n') + '\n',
    'utf8',
  )

  const out = await runPuaMapping({
    tablePath,
    puaFontPaths: [puaFontPath],
    refFontPaths: [refFontPath],
    column: 'char',
    imageColumn: 'img',
    useIdsTable: false,
    outTablePath,
    outMapPath,
    outUnencodedPath,
  })

  expect(out.summary).toEqual({ total: 3, encoded: 2, review: 0, unencoded: 1, missingGlyph: 0 })
  expect(readFileSync(outTablePath, 'utf8')).toBe(
    'char\treading\timg\n一\tyat\t\n\uE002\tsaw\t\n十\tsip\te004.png\n',
  )
  const mapJson = JSON.parse(readFileSync(outMapPath, 'utf8'))
  expect(mapJson.summary.encoded).toBe(2)
  const unencodedJson = JSON.parse(readFileSync(outUnencodedPath, 'utf8'))
  expect(unencodedJson).toEqual([
    { pua_char: '\uE002', pua_code: 'U+E002', ids: null, metadata: { char: '\uE002', reading: 'saw' } },
  ])

  // Font-only mode (no --table): audits every PUA glyph in pua.otf directly.
  const fontOnly = await runPuaMapping({
    puaFontPaths: [puaFontPath],
    refFontPaths: [refFontPath],
    useIdsTable: false,
  })
  expect(fontOnly.results.map(r => [r.puaCode, r.status, r.mappedChar])).toEqual([
    ['U+E001', 'encoded', '一'],
    ['U+E002', 'unencoded', null],
  ])
})

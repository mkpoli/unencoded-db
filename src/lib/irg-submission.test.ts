import { expect, test } from 'bun:test'
import { newClaim } from './claims'
import { buildIrgSubmission, formatIrgSubmissionJson, formatIrgSubmissionTsv, IRG_SUBMISSION_COLUMNS, sanitizeTsvCell, type IrgSubmissionSighting } from './irg-submission'

const sighting = (overrides: Partial<IrgSubmissionSighting> = {}): IrgSubmissionSighting => ({
  place: 'Dictionary entry',
  url: 'https://example.org/scan/42',
  title: 'Test Gazetteer',
  author: 'Editor A',
  publisher: 'Local Press',
  report_date: '2025',
  original_date: '1932',
  page: '42',
  contexts: '["running_text"]',
  style: 'regular',
  note: null,
  media: [{ box: '[0.1,0.1,0.2,0.2]' }],
  ...overrides,
})

test('buildIrgSubmission computes Kangxi radical number, residual strokes, bibliography, and readiness', () => {
  const claims = [
    newClaim('ids', '⿰亻路'),
    newClaim('ids', '⿰亻𧾷'),
    newClaim('reading', 'lù', { doculect: 'cmn' }),
    newClaim('meaning', 'place name'),
    newClaim('relation', '路', { relationship: 'similar' }),
    newClaim('document', 'IRG N2951', { page: '4' }),
    newClaim('encoding', 'WS2024-00169', { charset: 'irg-ws' }),
  ]
  const row = buildIrgSubmission(
    { id: 42, ids: '⿰亻路', radical: '亻', strokes: 15 },
    claims,
    [sighting(), sighting({ place: 'Second book', title: 'Compendium', url: null })],
    { recordUrl: 'https://rare.glyphatlas.org/en/R+002A' },
  )

  expect(row.recordCode).toBe('R+002A')
  expect(row.ids).toBe('⿰亻路')
  expect(row.allIds).toEqual(['⿰亻路', '⿰亻𧾷'])
  expect(row.kangxiRadicalNumber).toBe(9)
  expect(row.kangxiRadical).toBe('人')
  expect(row.totalStrokes).toBe(15)
  expect(row.residualStrokes).toBe(13)
  expect(row.readings).toEqual(['cmn: lù'])
  expect(row.meanings).toEqual(['place name'])
  expect(row.related).toEqual(['similar: 路'])
  expect(row.documents).toEqual(['IRG N2951 (p. 4)'])
  expect(row.encodings).toEqual(['irg-ws: WS2024-00169'])
  expect(row.evidence).toHaveLength(2)
  expect(row.evidence[0].citation).toBe('Editor A; Test Gazetteer; Local Press, 1932; p. 42; https://example.org/scan/42')
  expect(row.readiness.passed).toBe(8)
  expect(row.readiness.total).toBe(8)

  const tsv = formatIrgSubmissionTsv(row)
  const [header, dataLine] = tsv.trimEnd().split('\n')
  expect(header.split('\t')).toEqual([...IRG_SUBMISSION_COLUMNS])
  const cols = dataLine.split('\t')
  expect(cols).toHaveLength(IRG_SUBMISSION_COLUMNS.length)
  expect(cols[0]).toBe('R+002A')
  expect(cols[1]).toBe('⿰亻路')
  expect(cols[2]).toBe('9 人')
  expect(cols[3]).toBe('13')
  expect(cols[4]).toBe('15')
  expect(cols[10]).toBe('8/8')

  const parsedJson = JSON.parse(formatIrgSubmissionJson(row))
  expect(parsedJson.recordCode).toBe('R+002A')
  expect(parsedJson.residualStrokes).toBe(13)
})

test('buildIrgSubmission infers Kangxi radical from IDS when unstated and leaves residual null when total < radical strokes', () => {
  const row = buildIrgSubmission(
    { id: 7, ids: '⿰水工', radical: null, strokes: 2 },
    [newClaim('ids', '⿰水工')],
    [],
  )
  expect(row.kangxiRadicalNumber).toBe(85)
  expect(row.kangxiRadical).toBe('水')
  expect(row.residualStrokes).toBeNull()
  expect(row.readiness.passed).toBe(1)
})

test('sanitizeTsvCell flattens tabs/newlines and neutralizes spreadsheet formula prefixes', () => {
  expect(sanitizeTsvCell('=HYPERLINK("x")')).toBe(`'=HYPERLINK("x")`)
  expect(sanitizeTsvCell('+1+1')).toBe(`'+1+1`)
  expect(sanitizeTsvCell('-cmd')).toBe(`'-cmd`)
  expect(sanitizeTsvCell('@SUM(A1)')).toBe(`'@SUM(A1)`)
  expect(sanitizeTsvCell('a\tb\nc\rd')).toBe('a b c d')
})

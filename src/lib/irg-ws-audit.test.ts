import { expect, test } from 'bun:test'
import { auditAgainstWs2024, formatAuditMarkdown, formatAuditTsv } from './irg-ws-audit'
import { parseWs2024Tsv } from './irg-ws-candidates'

const SAMPLE_WS = parseWs2024Tsv([
  '# serial\tids\tradical\tstrokes\tsources\tstatus\tunifiedTo',
  '00003\t⿰㐅丂\t1\t4\tGZ-3932501\tactive\t',
  '00004\t⿰㐅丂\t1\t4\t=UK-999|A\tactive\t',
  '00036\t⿰丨云\t2\t5\tSAT-01303\tpending\t',
  '00079\t⿱芿乙\t5\t10\tKC-10032\twithdrawn\t',
  '00082\t⿱天𠃵\t5\t13\tT13-2267\tunified\tU+302EE',
].join('\n'))

test('auditAgainstWs2024 groups exact matches, detects claim-only irg-ws links, and counts encoded records', () => {
  const report = auditAgainstWs2024([
    { id: 1, status: 'unencoded', ids: '⿰㐅丂', claims: [{ kind: 'ids', value: '⿰㐅丂' }] },
    { id: 2, status: null, ids: '⿱天𠃵' },
    { id: 3, status: 'unencoded', ids: '⿰丨云', marks: ['irg-ws'] },
    { id: 8, status: 'unencoded', ids: '⿰丨云', claims: [{ kind: 'encoding', value: 'WS2024-00036', data: { charset: 'irg-ws' } }] },
    { id: 4, status: 'encoded', ids: '⿰㐅丂', marks: ['unicode'] },
    { id: 5, status: 'unencoded', ids: '⿱芿乙', hidden_at: '2026-01-01' },
    { id: 6, status: 'unencoded', ids: '⿱芿乙', merged_into: 1 },
    { id: 7, status: 'unencoded', ids: '⿰口一', claims: [{ kind: 'ids', value: '⿱芿乙' }] },
  ], SAMPLE_WS)

  expect(report.totalRecords).toBe(6)
  expect(report.alreadyLinked).toBe(2)
  expect(report.encodedSkipped).toBe(1)
  expect(report.unencodedChecked).toBe(3)
  expect(report.alreadyLinked + report.encodedSkipped + report.unencodedChecked).toBe(report.totalRecords)
  expect(report.matchedRecords).toBe(3)
  expect(report.byStatus.active).toHaveLength(2) // both 00003 and 00004 share ⿰㐅丂
  expect(report.byStatus.unified).toHaveLength(1)
  expect(report.byStatus.withdrawn).toHaveLength(1)
  expect(report.byStatus.pending).toHaveLength(0)

  const md = formatAuditMarkdown(report, 'https://example.test/')
  expect(md).toContain('[R+0002](https://example.test/en/R+0002)')
  expect(md).toContain('[WS2024-00082](https://hc.jsecs.org/irg/ws2024/app/index.php?id=00082)')
  expect(md).toContain('=UK-999\\|A')

  const tsv = formatAuditTsv(report, 'https://example.test/')
  const lines = tsv.trimEnd().split('\n')
  expect(lines).toHaveLength(5) // header + 4 matches
  expect(lines.some(line => line.includes("'=UK-999|A"))).toBe(true)

  const empty = auditAgainstWs2024([], SAMPLE_WS)
  expect(empty.matchedRecords).toBe(0)
  expect(formatAuditMarkdown(empty)).toContain('Live records scanned: **0**')
})

import { expect, test } from 'bun:test'
import { auditAgainstWs2024, formatAuditMarkdown, formatAuditTsv } from './irg-ws-audit'
import { parseWs2024Tsv } from './irg-ws-candidates'

const SAMPLE_WS = parseWs2024Tsv([
  '# serial\tids\tradical\tstrokes\tsources\tstatus\tunifiedTo',
  '00003\t⿰㐅丂\t1\t4\tGZ-3932501\tactive\t',
  '00036\t⿰丨云\t2\t5\tSAT-01303\tpending\t',
  '00079\t⿱芿乙\t5\t10\tKC-10032\twithdrawn\t',
  '00082\t⿱天𠃵\t5\t13\tT13-2267\tunified\tU+302EE',
].join('\n'))

test('auditAgainstWs2024 groups exact unencoded matches by status and skips encoded, hidden, merged, and already-linked records', () => {
  const report = auditAgainstWs2024([
    { id: 1, status: 'unencoded', ids: '⿰㐅丂', marks: [] },
    { id: 2, status: null, ids: '⿱天𠃵', marks: [] },
    { id: 3, status: 'unencoded', ids: '⿰丨云', marks: ['irg-ws'] }, // already linked
    { id: 4, status: 'encoded', ids: '⿰㐅丂', marks: ['unicode'] }, // encoded
    { id: 5, status: 'unencoded', ids: '⿱芿乙', hidden_at: '2026-01-01' }, // hidden
    { id: 6, status: 'unencoded', ids: '⿱芿乙', merged_into: 1 }, // merged
    { id: 7, status: 'unencoded', ids: '⿰口一', claims: [{ kind: 'ids', value: '⿱芿乙' }] }, // secondary IDS claim match
  ], SAMPLE_WS)

  expect(report.totalRecords).toBe(5)
  expect(report.alreadyLinked).toBe(1)
  expect(report.unencodedChecked).toBe(3)
  expect(report.matchedRecords).toBe(3)
  expect(report.byStatus.active).toHaveLength(1)
  expect(report.byStatus.active[0]).toMatchObject({ recordCode: 'R+0001', wsCode: 'WS2024-00003' })
  expect(report.byStatus.unified).toHaveLength(1)
  expect(report.byStatus.unified[0]).toMatchObject({ recordCode: 'R+0002', wsCode: 'WS2024-00082', unifiedTo: 'U+302EE' })
  expect(report.byStatus.withdrawn).toHaveLength(1)
  expect(report.byStatus.withdrawn[0]).toMatchObject({ recordCode: 'R+0007', wsCode: 'WS2024-00079' })
  expect(report.byStatus.pending).toHaveLength(0)

  const md = formatAuditMarkdown(report)
  expect(md).toContain('[R+0002](https://rare.glyphatlas.org/en/R+0002)')
  expect(md).toContain('[WS2024-00082](https://hc.jsecs.org/irg/ws2024/app/index.php?id=00082)')
  expect(md).toContain('unified (U+302EE)')

  const tsv = formatAuditTsv(report)
  const lines = tsv.trimEnd().split('\n')
  expect(lines).toHaveLength(4) // header + 3 matches
  expect(lines[1]).toContain('WS2024-00082')
})

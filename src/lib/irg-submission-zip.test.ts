import { expect, test } from 'bun:test'
import { strFromU8, unzipSync } from 'fflate'
import { newClaim } from './claims'
import { buildIrgSubmission } from './irg-submission'
import { buildIrgSubmissionZip } from './irg-submission-zip'

test('buildIrgSubmissionZip bundles BOM TSV, JSON, README, and sanitized evidence images', () => {
  const row = buildIrgSubmission(
    { id: 42, ids: '⿰人路', radical: '人', strokes: 15 },
    [newClaim('ids', '⿰人路'), newClaim('meaning', 'place name')],
    [],
    { recordUrl: 'https://rare.glyphatlas.org/en/R+002A' },
  )
  const img1 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
  const img2 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 4, 5, 6])

  const archive = buildIrgSubmissionZip(
    row,
    [
      { name: '../R+002A-1-1.png', bytes: img1 },
      { name: 'R+002A-1-1.png', bytes: img2 },
    ],
    ['R+002A-2-1 (fetch failed)'],
  )

  const unzipped = unzipSync(archive)
  expect(Object.keys(unzipped).sort()).toEqual([
    'R+002A-irg.json',
    'R+002A-irg.tsv',
    'README.txt',
    'evidence/R+002A-1-1-2.png',
    'evidence/R+002A-1-1.png',
  ])

  const tsvBytes = unzipped['R+002A-irg.tsv']
  expect(Array.from(tsvBytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf])
  const tsvText = strFromU8(tsvBytes)
  expect(tsvText).toContain('R+002A\t⿰人路\t9 人\t13\t15')

  const jsonObj = JSON.parse(strFromU8(unzipped['R+002A-irg.json']))
  expect(jsonObj.recordCode).toBe('R+002A')

  const readme = strFromU8(unzipped['README.txt'])
  expect(readme).toContain('IRG Submission Package — R+002A')
  expect(readme).toContain('evidence/R+002A-1-1.png')
  expect(readme).toContain('evidence/R+002A-1-1-2.png')
  expect(readme).toContain('Skipped evidence files (1)')
  expect(readme).toContain('IRG N2850R')
  expect(readme).toContain('IRG N2951')
  expect(readme).toContain('IRG N2952')

  expect(Array.from(unzipped['evidence/R+002A-1-1.png'])).toEqual(Array.from(img1))
  expect(Array.from(unzipped['evidence/R+002A-1-1-2.png'])).toEqual(Array.from(img2))
})

test('buildIrgSubmissionZip handles dots-only names, case-insensitive collisions, collision chains, and empty evidence', () => {
  const row = buildIrgSubmission(
    { id: 7, ids: '⿰口古', radical: '口', strokes: 8 },
    [newClaim('ids', '⿰口古')],
    [],
  )
  const b = (n: number) => new Uint8Array([n])

  const archive = buildIrgSubmissionZip(row, [
    { name: '..', bytes: b(1) },
    { name: 'Scan.PNG', bytes: b(2) },
    { name: 'scan.png', bytes: b(3) },
    { name: 'scan-2.png', bytes: b(4) },
    { name: 'scan.png', bytes: b(5) },
  ])
  const unzipped = unzipSync(archive)
  expect(Object.keys(unzipped).filter(k => k.startsWith('evidence/')).sort()).toEqual([
    'evidence/Scan.PNG',
    'evidence/evidence-1.png',
    'evidence/scan-2-2.png',
    'evidence/scan-2.png',
    'evidence/scan-3.png',
  ])

  const emptyArchive = unzipSync(buildIrgSubmissionZip(row, []))
  expect(Object.keys(emptyArchive).sort()).toEqual(['R+0007-irg.json', 'R+0007-irg.tsv', 'README.txt'])
  const readme = strFromU8(emptyArchive['README.txt'])
  expect(readme).toContain('Included evidence files (0):\n  (none)')
  expect(readme).not.toContain('Skipped evidence files')
})

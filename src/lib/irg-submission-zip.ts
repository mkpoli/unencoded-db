// Bundles an unencoded record's IRG submission TSV, JSON, README checklist summary, and
// prepared evidence images into a single downloadable ZIP archive in the browser.
import { strToU8, zipSync, type Zippable } from 'fflate'
import { formatIrgSubmissionJson, formatIrgSubmissionTsv, type IrgSubmissionRow } from './irg-submission'
import { CHECKS, IRG_REFERENCES } from './readiness'

export type EvidenceArchiveFile = {
  name: string
  bytes: Uint8Array
}

/** Maximum number of evidence images bundled into one client-side IRG package ZIP. */
export const IRG_ZIP_EVIDENCE_MAX = 16

function safeArchiveFilename(name: string, fallback: string): string {
  const base = name.split(/[\\/]/).pop()?.replace(/[^A-Za-z0-9._+-]/g, '_') ?? ''
  const cleaned = base.replace(/^\.+/, '')
  return cleaned || fallback
}

/** Builds a plain-text README summarizing the record's IRG readiness checks and reference links. */
export function formatIrgPackageReadme(
  row: IrgSubmissionRow,
  includedEvidence: readonly string[],
  skippedEvidence: readonly string[] = [],
): string {
  const lines: string[] = [
    `IRG Submission Package — ${row.recordCode}`,
    '',
    `IDS: ${row.ids || '(none)'}`,
    `Kangxi Radical: ${row.kangxiRadicalNumber != null && row.kangxiRadical ? `${row.kangxiRadicalNumber} ${row.kangxiRadical}` : (row.kangxiRadical ?? '(unstated)')}`,
    `Total Strokes: ${row.totalStrokes != null ? row.totalStrokes : '(unstated)'}`,
    `Residual Strokes: ${row.residualStrokes != null ? row.residualStrokes : '(verify per IRG N2951)'}`,
    ...(row.recordUrl ? [`Record URL: ${row.recordUrl}`] : []),
    '',
    `Readiness (${row.readiness.passed}/${row.readiness.total}):`,
    ...CHECKS.map(check => `  [${row.readiness.checks[check] ? 'x' : ' '}] ${check}`),
    '',
    `Included evidence files (${includedEvidence.length}):`,
    ...(includedEvidence.length ? includedEvidence.map(name => `  - evidence/${name}`) : ['  (none)']),
  ]
  if (skippedEvidence.length) {
    lines.push('', `Skipped evidence files (${skippedEvidence.length}):`, ...skippedEvidence.map(name => `  - ${name}`))
  }
  lines.push(
    '',
    'IRG Reference Documents:',
    ...IRG_REFERENCES.map(ref => `  - ${ref.doc} (${ref.date}): ${ref.href}`),
    '',
  )
  return lines.join('\n')
}

/** Builds a ZIP archive containing the TSV (with UTF-8 BOM), JSON, README.txt, and evidence images. */
export function buildIrgSubmissionZip(
  row: IrgSubmissionRow,
  evidenceFiles: readonly EvidenceArchiveFile[],
  skippedEvidence: readonly string[] = [],
): Uint8Array {
  const usedNames = new Set<string>()
  const includedNames: string[] = []
  const files: Zippable = {}

  for (let i = 0; i < evidenceFiles.length; i++) {
    const item = evidenceFiles[i]
    let name = safeArchiveFilename(item.name, `evidence-${i + 1}.png`)
    if (usedNames.has(name.toLowerCase())) {
      const dot = name.lastIndexOf('.')
      const stem = dot > 0 ? name.slice(0, dot) : name
      const ext = dot > 0 ? name.slice(dot) : ''
      let n = 2
      while (usedNames.has(`${stem}-${n}${ext}`.toLowerCase())) n++
      name = `${stem}-${n}${ext}`
    }
    usedNames.add(name.toLowerCase())
    includedNames.push(name)
    // Evidence images are already compressed (PNG/WebP/JPEG), so store at level 0.
    files[`evidence/${name}`] = [item.bytes, { level: 0 }]
  }

  const safeCode = safeArchiveFilename(row.recordCode, 'record')
  files[`${safeCode}-irg.tsv`] = strToU8(`\uFEFF${formatIrgSubmissionTsv(row)}`)
  files[`${safeCode}-irg.json`] = strToU8(formatIrgSubmissionJson(row))
  files['README.txt'] = strToU8(formatIrgPackageReadme(row, includedNames, skippedEvidence))

  return zipSync(files, { level: 6 })
}

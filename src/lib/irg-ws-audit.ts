// Audits unencoded RCC records against static/irg-ws2024.tsv to surface exact IDS matches
// lacking an `irg-ws` encoding claim, grouped by WS2024 review status (active, pending, unified, withdrawn).
import { recordCode } from './code'
import { splitIds } from './ids'
import { sanitizeTsvCell } from './irg-submission'
import type { IrgWsEntry, IrgWsStatus } from './irg-ws-candidates'
import { plain } from './similar'

export type AuditRecordInput = {
  id: number
  code?: string | null
  status?: string | null
  ids?: string | null
  marks?: readonly string[] | null
  hidden_at?: string | null
  merged_into?: number | null
  claims?: readonly { kind?: string; value?: string; data?: Record<string, unknown> | null }[] | null
}

export type AuditMatch = {
  recordId: number
  recordCode: string
  matchedIds: string
  wsCode: string
  wsStatus: IrgWsStatus
  unifiedTo: string | null
  wsSources: string[]
  wsHref: string
}

export type AuditReport = {
  totalRecords: number
  alreadyLinked: number
  encodedSkipped: number
  unencodedChecked: number
  matchedRecords: number
  byStatus: Record<IrgWsStatus, AuditMatch[]>
}

const STATUS_ORDER: readonly IrgWsStatus[] = ['unified', 'active', 'pending', 'withdrawn']

function collectIds(record: AuditRecordInput): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const add = (raw: string | null | undefined) => {
    for (const seq of splitIds(raw)) {
      const key = plain(seq)
      if (!key || seen.has(key)) continue
      seen.add(key)
      out.push(key)
    }
  }
  add(record.ids)
  for (const claim of record.claims ?? []) {
    if (claim.kind === 'ids' && typeof claim.value === 'string') add(claim.value)
  }
  return out
}

function hasIrgWsLink(record: AuditRecordInput): boolean {
  if (record.marks?.includes('irg-ws')) return true
  for (const claim of record.claims ?? []) {
    if (claim.kind === 'encoding' && claim.data?.charset === 'irg-ws') return true
  }
  return false
}

/** Matches live unencoded records lacking an `irg-ws` claim against WS2024 entries by exact normalized IDS. */
export function auditAgainstWs2024(
  records: readonly AuditRecordInput[],
  wsEntries: readonly IrgWsEntry[],
): AuditReport {
  const byIds = new Map<string, IrgWsEntry[]>()
  for (const entry of wsEntries) {
    const seqs = splitIds(entry.ids)
    for (const raw of seqs.length ? seqs : [entry.ids]) {
      const key = plain(raw)
      if (!key) continue
      let list = byIds.get(key)
      if (!list) byIds.set(key, list = [])
      if (!list.includes(entry)) list.push(entry)
    }
  }

  const byStatus: Record<IrgWsStatus, AuditMatch[]> = {
    active: [],
    pending: [],
    unified: [],
    withdrawn: [],
  }
  let totalRecords = 0
  let alreadyLinked = 0
  let encodedSkipped = 0
  let unencodedChecked = 0
  let matchedRecords = 0

  for (const record of records) {
    if (record.hidden_at || record.merged_into) continue
    totalRecords++
    if (hasIrgWsLink(record)) {
      alreadyLinked++
      continue
    }
    if (record.status === 'encoded') {
      encodedSkipped++
      continue
    }
    unencodedChecked++

    const code = record.code?.trim() || recordCode(record.id)
    const seenWs = new Set<string>()
    let matchedThisRecord = false
    for (const seq of collectIds(record)) {
      for (const ws of byIds.get(seq) ?? []) {
        if (seenWs.has(ws.serial)) continue
        seenWs.add(ws.serial)
        matchedThisRecord = true
        byStatus[ws.status].push({
          recordId: record.id,
          recordCode: code,
          matchedIds: seq,
          wsCode: ws.code,
          wsStatus: ws.status,
          unifiedTo: ws.unifiedTo,
          wsSources: ws.sources,
          wsHref: ws.href,
        })
      }
    }
    if (matchedThisRecord) matchedRecords++
  }

  for (const status of STATUS_ORDER) {
    byStatus[status].sort((a, b) => a.recordId - b.recordId || a.wsCode.localeCompare(b.wsCode))
  }

  return { totalRecords, alreadyLinked, encodedSkipped, unencodedChecked, matchedRecords, byStatus }
}

const escapeMdCell = (value: string) => value.replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ')
const mdCode = (value: string) => {
  const escaped = escapeMdCell(value)
  return escaped.includes('`') ? `\`\` ${escaped} \`\`` : `\`${escaped}\``
}

const HEADINGS: Record<IrgWsStatus, string> = {
  unified: 'Unified in WS2024 (check if already encoded or unifiable)',
  active: 'In review in WS2024 (candidates to link as irg-ws)',
  pending: 'Pending in WS2024',
  withdrawn: 'Withdrawn from WS2024',
}

/** Formats an audit report as GitHub-flavored Markdown with direct record and ORT links. */
export function formatAuditMarkdown(report: AuditReport, origin = 'https://rare.glyphatlas.org'): string {
  const base = origin.replace(/\/+$/, '')
  const lines: string[] = [
    '# IRG WS2024 Audit Report',
    '',
    `- Live records scanned: **${report.totalRecords}**`,
    `- Already linked to \`irg-ws\`: **${report.alreadyLinked}**`,
    `- Encoded records skipped: **${report.encodedSkipped}**`,
    `- Unencoded records checked: **${report.unencodedChecked}**`,
    `- Unencoded records with exact WS2024 IDS matches: **${report.matchedRecords}**`,
    `  - Unified: **${report.byStatus.unified.length}** · In review: **${report.byStatus.active.length}** · Pending: **${report.byStatus.pending.length}** · Withdrawn: **${report.byStatus.withdrawn.length}**`,
    '',
    '> Verify glyph identity on the ORT page before adding an `irg-ws` claim, since distinct characters can share an IDS.',
    '',
  ]

  for (const status of STATUS_ORDER) {
    const rows = report.byStatus[status]
    if (!rows.length) continue
    lines.push(`## ${HEADINGS[status]} (${rows.length})`, '')
    lines.push('| Record | IDS | WS2024 | Status / Target | IRG Sources |')
    lines.push('| --- | --- | --- | --- | --- |')
    for (const row of rows) {
      const target = row.unifiedTo ? `${row.wsStatus} (${row.unifiedTo})` : row.wsStatus
      lines.push(
        `| [${escapeMdCell(row.recordCode)}](${base}/en/${row.recordCode}) | ${mdCode(row.matchedIds)} | [${row.wsCode}](${row.wsHref}) | ${escapeMdCell(target)} | ${escapeMdCell(row.wsSources.join(', '))} |`,
      )
    }
    lines.push('')
  }

  return lines.join('\n')
}

/** Formats an audit report as a spreadsheet-safe TSV. */
export function formatAuditTsv(report: AuditReport, origin = 'https://rare.glyphatlas.org'): string {
  const base = origin.replace(/\/+$/, '')
  const header = ['Record', 'Record URL', 'IDS', 'WS2024', 'WS2024 URL', 'Status', 'Unified To', 'IRG Sources'].join('\t')
  const rows: string[] = [header]
  for (const status of STATUS_ORDER) {
    for (const row of report.byStatus[status]) {
      rows.push([
        row.recordCode,
        `${base}/en/${row.recordCode}`,
        row.matchedIds,
        row.wsCode,
        row.wsHref,
        row.wsStatus,
        row.unifiedTo ?? '',
        row.wsSources.join(', '),
      ].map(sanitizeTsvCell).join('\t'))
    }
  }
  return rows.join('\n') + '\n'
}

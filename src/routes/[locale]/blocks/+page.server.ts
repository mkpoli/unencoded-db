import { STATUSES, type Status } from '$lib/scripts'
import { allUnicodeBlockCounts, counts } from '$lib/server/entries'
import { env } from '$lib/server/guard'
import { PLANNED, PLANNED_BLOCKS } from '$lib/unicode-blocks'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const db = env(event).DB
  const [byStatus, totals] = await Promise.all([
    allUnicodeBlockCounts(db),
    counts(db),
  ])
  const sections = STATUSES
    .map((status: Status) => ({
      status,
      total: totals[`f:${status}`] ?? 0,
      slices: byStatus[status],
    }))
    .filter(section => section.slices.length > 0)
  const planned = PLANNED_BLOCKS
    .map(block => ({ block, n: totals[`u:${PLANNED}:${block}`] ?? 0 }))
    .filter(item => item.n > 0)
  return { sections, planned }
}

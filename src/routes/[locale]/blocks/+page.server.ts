import { STATUSES, type Status } from '$lib/scripts'
import { allUnicodeBlockCounts, counts } from '$lib/server/entries'
import { env } from '$lib/server/guard'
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
  return { sections }
}

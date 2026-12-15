import { recordCode, recordPath } from '$lib/code'
import { csvCell, DATASET_LICENSE, DATASET_PUBLISHER } from '$lib/server/export'
import { env } from '$lib/server/guard'
import { traditionData } from '$lib/server/traditions'
import { groupsFor, overlaps } from '$lib/traditions'
import type { RequestHandler } from './$types'

export const GET: RequestHandler = async event => {
  const { records, partial } = await traditionData(env(event).DB)
  const combined = event.url.searchParams.get('group') === 'sawndip'
  const rows = overlaps(records, combined).shared.map(({ id, ids, tags }) => [
    recordCode(id), ids, tags.join(' | '), groupsFor(tags, combined).join(' | '),
    event.url.origin + '/' + event.params.locale + recordPath(id), partial, DATASET_PUBLISHER, DATASET_LICENSE,
  ])
  const header = ['record', 'ids', 'tags', 'groups', 'url', 'partial', 'publisher', 'license']
  return new Response([header, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n', {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="shared-records.csv"',
      'cache-control': 'no-store',
    },
  })
}

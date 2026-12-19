import { error } from '@sveltejs/kit'
import { env } from '$lib/server/guard'
import { contributors, contributorStanding, parseLeaderboardKind, PEOPLE_PAGE, PEOPLE_PAGES } from '$lib/server/people'
import { positiveId } from '../../_submission.server'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const kind = parseLeaderboardKind(event.url.searchParams.get('kind'))
  if (!kind) error(404)
  const asked = event.url.searchParams.get('page')
  const page = asked === null ? 1 : positiveId(asked)
  if (!page || page > PEOPLE_PAGES) error(404)
  const db = env(event).DB
  const [found, mine] = await Promise.all([
    contributors(db, page, kind),
    event.locals.person ? contributorStanding(db, event.locals.person.id, kind) : Promise.resolve(null),
  ])
  if (page > 1 && !found.people.length) error(404)
  return { ...found, kind, mine, first: (page - 1) * PEOPLE_PAGE + 1 }
}

import type { RequestEvent } from '@sveltejs/kit'
import { favouriteIds } from '$lib/server/favourites'
import { ipHash } from '$lib/server/guard'
import { checkOf } from '$lib/server/checks'
import { addressHeld, holdOf } from '$lib/server/hold'
import { namedRecords } from '$lib/server/named-records'
import { unreadCount } from '$lib/server/notifications'

// Where a record is added or changed: a new visitor learns here that they have to sign in first.
const FORMS = /^\/\[locale\]\/(new|batch|\[code=recordCode\]\/(links|remove|duplicate|sighting\/.+))$/

// Where a person whose new records wait for a moderator learns so.
const ADDS = new Set(['/[locale]/new', '/[locale]/batch', '/[locale]/imports', '/[locale]/imports/checks/[id]'])

// Read again on every navigation, so the reader's settings follow the cookie when another tab changes it.
export const load = async (event: RequestEvent) => {
  const { locals, platform, url } = event
  void url.href
  const db = platform?.env.DB
  const hold = locals.person && !locals.person.moderator && db ? await holdOf(db, locals.person) : null
  return {
    person: locals.person ? { id: locals.person.id, name: locals.person.name, atlas: locals.person.atlas, moderator: locals.person.moderator } : null,
    favourites: locals.person && db ? (await favouriteIds(db, locals.person.id)).ids : [],
    unread: locals.person && db ? await unreadCount(db, locals.person.id) : 0,
    // Why this person may not add or edit now, or 'signin' where a new visitor has to sign in first.
    hold: hold ? { ...hold, named: await namedRecords(db!, hold) } : (db && !locals.person?.atlas && FORMS.test(event.route.id ?? '') && await addressHeld(db, await ipHash(event), locals.person) ? 'signin' as const : null),
    check: db && ADDS.has(event.route.id ?? '') ? await checkOf(db, locals.person) : null,
    theme: locals.theme,
    glyphStyle: locals.glyphStyle,
    tileSize: locals.tileSize,
    listView: locals.listView,
    signIn: Boolean(platform?.env.ATLAS_ISSUER && platform.env.ATLAS_CLIENT_ID && platform.env.ATLAS_CLIENT_SECRET),
  }
}

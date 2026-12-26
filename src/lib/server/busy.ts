import { error } from '@sveltejs/kit'
import { isLocale, translate } from '$lib/i18n'

// D1 refuses requests for a while when it is overloaded, a ten-second window, and while an import runs.
const BUSY = /D1 DB is overloaded|Currently processing a long-running import/i

export const isBusy = (cause: unknown): boolean =>
  cause instanceof Error && (BUSY.test(cause.message) || isBusy(cause.cause))

/** Seconds a caller is asked to wait before another try. */
export const BUSY_SECONDS = 10

const RETRY_MS = 2000

const pause = () => new Promise<void>(done => setTimeout(done, RETRY_MS + Math.random() * 1000))

/** Run `read` once more after two to three seconds when the database was busy. Only for work that changes nothing:
 * a write may have been saved before its error came back. */
export async function retryBusy<T>(read: () => Promise<T>): Promise<T> {
  try { return await read() } catch (cause) {
    if (!isBusy(cause)) throw cause
  }
  await pause()
  return read()
}

/** The answer to an agent's request that was turned away before anything was done. */
export const busyReply = (id: string | number | null) =>
  Response.json({ jsonrpc: '2.0', id, error: { code: -32603, message: `The database is busy and nothing was done. Try again in ${BUSY_SECONDS} seconds.` } }, { status: 503, headers: { 'retry-after': String(BUSY_SECONDS), 'cache-control': 'no-store' } })

const turnAway = (cause: unknown): never => {
  console.warn('page busy:', (cause as Error).message)
  error(503, 'busy')
}

const READS = (sql: string) => /^\s*(?:SELECT|WITH)\b/i.test(sql) && !/\b(?:INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql)

/** The database for one request that shows something. Reads turned away while it is busy are sent once more, after one
 * wait that they share; a read still turned away ends the request with a 503. Writes are sent once, as they are. */
export function patientReads(db: D1Database): D1Database {
  type Kept = { statement: D1PreparedStatement; reads: boolean }
  const kept = new WeakMap<object, Kept>()
  let waiting: Promise<void> | null = null, waited = false
  const ask = async <T>(reads: boolean, run: () => Promise<T>): Promise<T> => {
    const late = waited
    try { return await run() } catch (cause) {
      if (!isBusy(cause)) throw cause
      if (!reads || late) turnAway(cause)
    }
    await (waiting ??= pause().then(() => { waited = true }))
    try { return await run() } catch (cause) {
      if (isBusy(cause)) turnAway(cause)
      throw cause
    }
  }
  const wrap = (statement: D1PreparedStatement, reads: boolean): D1PreparedStatement => {
    const asked = (method: 'all' | 'first' | 'run' | 'raw') => (...args: unknown[]) => ask(reads, () => (statement[method] as (...args: unknown[]) => Promise<unknown>)(...args))
    const wrapped = { bind: (...values: unknown[]) => wrap(statement.bind(...values), reads), all: asked('all'), first: asked('first'), run: asked('run'), raw: asked('raw') } as unknown as D1PreparedStatement
    kept.set(wrapped, { statement, reads })
    return wrapped
  }
  return {
    prepare: (sql: string) => wrap(db.prepare(sql), READS(sql)),
    batch: (statements: D1PreparedStatement[]) => {
      const own = statements.map(statement => kept.get(statement)!)
      return ask(own.every(item => item.reads), () => db.batch(own.map(item => item.statement)))
    },
    exec: (sql: string) => db.exec(sql),
    dump: () => db.dump(),
    withSession: (...args: Parameters<D1Database['withSession']>) => db.withSession(...args),
  } as D1Database
}

/** The whole page when the site cannot even draw its own, which reads who is signed in from the same database. */
export function busyPage(locale: string) {
  const lang = isLocale(locale) ? locale : 'en', text = translate(lang, 'error.busy')
  return new Response(`<!doctype html><html lang="${lang}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${text}</title><style>:root{color-scheme:light dark}body{font:1rem/1.6 system-ui,sans-serif;max-width:34rem;margin:20vh auto;padding:0 1.25rem}</style><p>${text}</p></html>`, {
    status: 503,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'retry-after': String(BUSY_SECONDS) },
  })
}

/** The same for a request that wants data, in the shape SvelteKit gives an error. */
export const busyData = () => Response.json({ message: 'busy' }, { status: 503, headers: { 'cache-control': 'no-store', 'retry-after': String(BUSY_SECONDS) } })

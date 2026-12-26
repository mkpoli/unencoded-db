// D1 refuses requests for a while when it is overloaded, a ten-second window, and while an import runs.
const BUSY = /D1 DB is overloaded|Currently processing a long-running import/i

export const isBusy = (cause: unknown): boolean =>
  cause instanceof Error && (BUSY.test(cause.message) || isBusy(cause.cause))

/** Seconds a caller is asked to wait before another try. */
export const BUSY_SECONDS = 10

const RETRY_MS = 2000

/** Run `read` once more after two to three seconds when the database was busy. Only for work that changes nothing:
 * a write may have been saved before its error came back. */
export async function retryBusy<T>(read: () => Promise<T>): Promise<T> {
  try { return await read() } catch (cause) {
    if (!isBusy(cause)) throw cause
  }
  await new Promise<void>(done => setTimeout(done, RETRY_MS + Math.random() * 1000))
  return read()
}

/** The answer to an agent's request that was turned away before anything was done. */
export const busyReply = (id: string | number | null) =>
  Response.json({ jsonrpc: '2.0', id, error: { code: -32603, message: `The database is busy and nothing was done. Try again in ${BUSY_SECONDS} seconds.` } }, { status: 503, headers: { 'retry-after': String(BUSY_SECONDS), 'cache-control': 'no-store' } })

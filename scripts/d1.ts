import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const RETRY_DELAYS_MS = [2_000, 4_000, 8_000, 12_000, 16_000]

export const isD1Overloaded = (output: string) => /\b7429\b|D1 DB is overloaded/i.test(output)

type RunResult = { exitCode: number; stdout: string; stderr: string }

export function runWithD1Retry(
  run: () => RunResult,
  { delays = RETRY_DELAYS_MS, sleep = (ms: number) => Bun.sleepSync(ms) } = {},
) {
  for (let attempt = 0; ; attempt++) {
    const result = run()
    if (result.exitCode === 0) return result.stdout
    const message = result.stderr || result.stdout
    if (attempt >= delays.length || !isD1Overloaded(message)) throw new Error(message)
    sleep(delays[attempt])
  }
}

export function executeD1(where: string, ...args: string[]) {
  return runWithD1Retry(() => {
    const run = Bun.spawnSync(['bunx', 'wrangler', 'd1', 'execute', 'DB', where, '--yes', ...args], { cwd: join(import.meta.dir, '..') })
    return { exitCode: run.exitCode, stdout: run.stdout.toString(), stderr: run.stderr.toString() }
  })
}

/** SQL up to this many bytes is sent as a query. D1 takes 100 KB a statement and Linux 128 KB an argument. */
export const QUERY_BYTES_MAX = 90_000

/** How SQL reaches D1. A query answers readers before and after it; a file is an import, and D1 refuses every
 * other request until an import ends. Either way the statements are applied together or not at all. */
export const sqlArgs = (sql: string, writeSql: (sql: string) => string) =>
  Buffer.byteLength(sql) <= QUERY_BYTES_MAX ? [`--command=${sql}`] : ['--file', writeSql(sql)]

/** SQL statements joined into as few pieces as `QUERY_BYTES_MAX` allows, in their order. A longer statement is a piece of its own. */
export function sqlPieces(statements: readonly string[], max = QUERY_BYTES_MAX) {
  const pieces: string[] = []
  let size = 0
  for (const statement of statements) {
    const bytes = Buffer.byteLength(statement) + 1
    if (pieces.length && size + bytes <= max) { pieces[pieces.length - 1] += `\n${statement}`; size += bytes }
    else { pieces.push(statement); size = bytes }
  }
  return pieces
}

export function importD1(where: string, sql: string) {
  const folder = mkdtempSync(join(tmpdir(), 'citation-sweep-'))
  try {
    executeD1(where, ...sqlArgs(sql, text => {
      const file = join(folder, 'sweep.sql')
      writeFileSync(file, text)
      return file
    }))
  } finally { rmSync(folder, { recursive: true, force: true }) }
}

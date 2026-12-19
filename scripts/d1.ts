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

export function importD1(where: string, sql: string) {
  const folder = mkdtempSync(join(tmpdir(), 'citation-sweep-'))
  try {
    const file = join(folder, 'sweep.sql')
    writeFileSync(file, sql)
    executeD1(where, '--file', file)
  } finally { rmSync(folder, { recursive: true, force: true }) }
}

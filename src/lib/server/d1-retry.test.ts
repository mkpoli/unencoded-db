import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { WS2024_ACTIVE } from '$lib/ext-k'
import { isD1Overloaded, QUERY_BYTES_MAX, runWithD1Retry, sqlArgs, sqlPieces } from '../../../scripts/d1'
import { extKTagsSql } from './ext-k-tags'

describe('scripts/d1 overload retry', () => {
  test('detects Cloudflare D1 7429 overload errors', () => {
    expect(isD1Overloaded('D1 DB is overloaded. Too many resources consumed within a 10 second window. [code: 7429]')).toBe(true)
    expect(isD1Overloaded('{"error":{"code":7429}}')).toBe(true)
    expect(isD1Overloaded('SQLITE_CONSTRAINT: UNIQUE constraint failed')).toBe(false)
  })

  test('retries on 7429 with configured backoff delays and succeeds when D1 recovers', () => {
    const slept: number[] = []
    let calls = 0
    const out = runWithD1Retry(
      () => {
        calls++
        if (calls < 3) return { exitCode: 1, stdout: '', stderr: 'D1 DB is overloaded [code: 7429]' }
        return { exitCode: 0, stdout: '[{"results":[]}]', stderr: '' }
      },
      { delays: [10, 20, 40], sleep: ms => slept.push(ms) },
    )
    expect(out).toBe('[{"results":[]}]')
    expect(calls).toBe(3)
    expect(slept).toEqual([10, 20])
  })

  test('fails immediately on non-overload errors without sleeping', () => {
    const slept: number[] = []
    let calls = 0
    expect(() =>
      runWithD1Retry(
        () => {
          calls++
          return { exitCode: 1, stdout: '', stderr: 'syntax error near SELECT' }
        },
        { delays: [10, 20], sleep: ms => slept.push(ms) },
      ),
    ).toThrow('syntax error near SELECT')
    expect(calls).toBe(1)
    expect(slept).toEqual([])
  })

  test('throws after exhausting retry budget on persistent 7429', () => {
    const slept: number[] = []
    expect(() =>
      runWithD1Retry(
        () => ({ exitCode: 1, stdout: '', stderr: 'D1 DB is overloaded [code: 7429]' }),
        { delays: [10, 20], sleep: ms => slept.push(ms) },
      ),
    ).toThrow('7429')
    expect(slept).toEqual([10, 20])
  })
})

describe('scripts/d1 writes', () => {
  const never = () => { throw new Error('sent as an import') }

  test('the sweeps every release runs are queries, which leave the site answering', () => {
    const extK = extKTagsSql(WS2024_ACTIVE)
    // In one argument with its flag: the SQL opens with `--`, which reads as a flag of its own otherwise.
    expect(sqlArgs(extK, never)).toEqual([`--command=${extK}`])
    const dates = readFileSync(join(import.meta.dir, '../../../scripts/reindex-dates.sql'), 'utf8')
    expect(sqlArgs(dates, never)).toEqual([`--command=${dates}`])
  })

  test('SQL too long for a query is written to a file, measured in bytes', () => {
    const written: string[] = [], write = (sql: string) => { written.push(sql); return 'sweep.sql' }
    const long = '字'.repeat(QUERY_BYTES_MAX / 3)
    expect(sqlArgs(long, write)).toEqual([`--command=${long}`])
    expect(sqlArgs(`${long}字`, write)).toEqual(['--file', 'sweep.sql'])
    expect(written).toEqual([`${long}字`])
  })

  test('statements are grouped in order up to the limit, and a longer one stands alone', () => {
    expect(sqlPieces([])).toEqual([])
    expect(sqlPieces(['aa', 'bb', 'cc'], 6)).toEqual(['aa\nbb', 'cc'])
    expect(sqlPieces(['a', 'long-one', 'b', 'c'], 6)).toEqual(['a', 'long-one', 'b\nc'])
  })
})

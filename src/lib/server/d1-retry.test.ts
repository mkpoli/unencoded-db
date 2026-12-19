import { describe, expect, test } from 'bun:test'
import { isD1Overloaded, runWithD1Retry } from '../../../scripts/d1'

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

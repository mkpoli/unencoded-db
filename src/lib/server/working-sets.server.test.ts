import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanIds } from '$lib/ids'
import { inWorkingSet } from './working-sets'

const assets = { fetch: async (url: URL) => new Response(readFileSync(join(import.meta.dir, '../../../static', url.pathname), 'utf8')) } as unknown as Fetcher
const listed = (ids: string) => inWorkingSet(cleanIds(ids), assets, 'https://example.org')

test('a description is found as the route writes it, in the current and the archived sets', async () => {
  expect(await listed('⿰氵娥')).toBe(true)
  // WS2024-02515 holds a compatibility character, which cleaning writes with a variation selector.
  expect(cleanIds('⿸疒\u{F967}')).toBe('⿸疒不\u{FE00}')
  expect(await listed('⿸疒\u{F967}')).toBe(true)
  expect(await listed('⿰木⿰木⿰木木')).toBe(false)
})

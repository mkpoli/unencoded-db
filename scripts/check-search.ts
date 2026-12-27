import { recordCode } from '../src/lib/code'
import { PAGE } from '../src/lib/order'
import { executeD1 } from './d1'

// Run after a deploy, from a home connection: Cloudflare answers GitHub runners with 403.
// Search the deployed site for records it holds, as a visitor without a session does. Up to five records are read by key:
// the newest, and others spread over the catalogue with a single sighting, which every order by evidence lists last.
const [origin] = process.argv.slice(2)
if (!origin) throw new Error('usage: bun scripts/check-search.ts <origin>')

const pick = (part: number) => `SELECT * FROM (SELECT id, ids, description FROM entries WHERE id <= (SELECT max(id) FROM entries) * ${part} AND id > (SELECT max(id) FROM entries) * ${part} - 200 AND ids IS NOT NULL AND sightings = 1 AND hidden_at IS NULL AND merged_into IS NULL ORDER BY id DESC LIMIT 1)`
type Picked = { id: number; ids: string; description: string | null }
// D1 takes at most five terms in a compound SELECT.
const records = JSON.parse(executeD1('--remote', '--json', '--command', [1, 0.8, 0.6, 0.4, 0.2].map(pick).join(' UNION ')))[0].results as Picked[]
if (!records.length) throw new Error('No record to search for.')

// An address no page cache holds yet, so the answer is the new version's.
const fresh = Date.now().toString(36)
const address = (typed: string, path = '') => `${origin}/en${path}?${new URLSearchParams({ q: typed, exact: '1', check: fresh })}`
const failures: string[] = []
async function finds(id: number, typed: string) {
  const page = await fetch(address(typed))
  const html = await page.text()
  const code = recordCode(id)
  const listed = new Set([...html.matchAll(/href="[^"]*\/(R\+[0-9A-F]+)"/g)].map(match => match[1]))
  // A search with more matches than a page may list this one further on.
  if (!page.ok || !(listed.has(code) || listed.size >= PAGE)) failures.push(`${code} is not on the first page for ${typed} (HTTP ${page.status}, ${listed.size} listed)`)
  // The same address as the browser's own read, once the page cache answers for the page.
  for (let i = 0; i < 5; i++) {
    await Bun.sleep(500)
    const again = await fetch(address(typed))
    await again.body?.cancel()
    if (again.headers.get('x-page-cache') !== 'MISS') break
  }
  const data = await fetch(address(typed, '/__data.json'))
  if (!data.headers.get('content-type')?.includes('json')) failures.push(`the data of ${typed} is ${data.headers.get('content-type')} (HTTP ${data.status})`)
}
for (const { id, ids, description } of records) {
  await finds(id, ids)
  const phrase = description?.match(/\p{Script=Han}{6,}/u)?.[0].slice(0, 12)
  if (phrase) await finds(id, phrase)
}
if (failures.length) throw new Error(`Search does not find what the site holds:\n${failures.join('\n')}`)
console.log(`${records.length} records found on the first page of a search.`)

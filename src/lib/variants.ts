// Browser-side CJK variant character & unencoded IDS lookup backed by sharded `han-variants` blocks
// (`/variants/<block>.tsv` for single code points, `/variants-ids/<2hex>.tsv` for unencoded IDS).
import { createVariantStore, type LookupOptions, type LookupResult } from 'han-variants'

async function fetchTsv(path: string): Promise<string | null> {
  const response = await fetch(path)
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`${path}: ${response.status}`)
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
  if (contentType.includes('text/html')) throw new Error(`${path}: html`)
  return response.text()
}

const store = createVariantStore(
  block => fetchTsv(`/variants/${block}.tsv`),
  { loadIdsBlock: bucket => fetchTsv(`/variants-ids/${bucket}.tsv`) },
)

export const variantsOf = (form: string, options?: LookupOptions): Promise<LookupResult> =>
  store.lookup(form, options)

export const expandVariants = (form: string, limit = 24): Promise<string[]> =>
  store.expand(form, { limit, hops: 2 })

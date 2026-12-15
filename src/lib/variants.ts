// Browser-side CJK variant character lookup backed by sharded `han-variants` blocks (`/variants/<block>.tsv`).
import { createVariantStore, type LookupOptions, type LookupResult } from 'han-variants'

const store = createVariantStore(async block => {
  const response = await fetch(`/variants/${block}.tsv`)
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`variants ${block}: ${response.status}`)
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
  if (contentType.includes('text/html')) throw new Error(`variants ${block}: html`)
  return response.text()
})

export const variantsOf = (char: string, options?: LookupOptions): Promise<LookupResult> =>
  store.lookup(char, options)

export const expandVariants = (char: string, limit = 24): Promise<string[]> =>
  store.expand(char, { limit, hops: 2 })

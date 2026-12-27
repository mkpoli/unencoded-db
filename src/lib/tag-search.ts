import type { Tag } from './tags'

const norm = (value: string) => value.normalize('NFKC').trim().toLowerCase()

function tagForms(tag: Tag): string[] {
  const forms = [tag.name, tag.label, ...Object.values(tag.names), ...tag.aliases]
  const seen = new Set<string>()
  const out: string[] = []
  for (const form of forms) {
    if (typeof form !== 'string') continue
    const key = norm(form)
    if (key && !seen.has(key)) { seen.add(key); out.push(key) }
  }
  return out
}

/** Tags whose name, label, localized name or alias matches what is typed (for search suggestions). */
export function matchTags(query: string, tags: readonly Tag[], limit = 8): Tag[] {
  const needle = norm(query).replace(/^#+/, '')
  if (!needle) return []
  const scored: { tag: Tag; rank: number }[] = []
  for (const tag of tags) {
    let best = 3
    for (const form of tagForms(tag)) {
      if (form === needle) { best = 0; break }
      if (form.startsWith(needle)) best = Math.min(best, 1)
      else if (form.includes(needle)) best = Math.min(best, 2)
    }
    if (best < 3) scored.push({ tag, rank: best })
  }
  scored.sort((a, b) => a.rank - b.rank || b.tag.n - a.tag.n || a.tag.name.localeCompare(b.tag.name))
  return scored.slice(0, limit).map(item => item.tag)
}

/** Canonical tag names whose name, label, localized name or alias exactly matches the query (case/NFKC-insensitive). */
export function exactTagMatches(query: string, tags: readonly Tag[], limit = 8): string[] {
  const needle = norm(query)
  if (!needle) return []
  const found: string[] = []
  for (const tag of tags) {
    if (tagForms(tag).includes(needle)) {
      found.push(tag.name)
      if (found.length >= limit) break
    }
  }
  return found
}

export const HASH_TAGS_MAX = 5

/**
 * Extract `#tag` tokens from an unquoted search query, resolving each against tag names, labels,
 * localized names and aliases. Unrecognized `#tokens` stay in `rest` so they are searched as text.
 */
export function extractHashTags(query: string, tags: readonly Tag[]): { tags: string[]; rest: string } {
  const byForm = new Map<string, string>()
  for (const tag of tags) {
    for (const form of tagForms(tag)) {
      if (!byForm.has(form)) byForm.set(form, tag.name)
    }
  }
  const found: string[] = []
  const seen = new Set<string>()
  const rest: string[] = []
  for (const match of query.trim().matchAll(/"([^"]+)"|(\S+)/gu)) {
    if (match[1] !== undefined) {
      rest.push(`"${match[1]}"`)
    } else if (match[2] !== undefined) {
      const token = match[2]
      if (token.startsWith('#') && token.length > 1 && found.length < HASH_TAGS_MAX) {
        const resolved = byForm.get(norm(token.slice(1)))
        if (resolved) {
          if (!seen.has(resolved)) { seen.add(resolved); found.push(resolved) }
          continue
        }
      }
      rest.push(token)
    }
  }
  return { tags: found, rest: rest.join(' ') }
}

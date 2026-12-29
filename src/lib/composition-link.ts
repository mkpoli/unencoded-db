export const OWN_HOST = 'rare.glyphatlas.org'

/** A page of this site, or a short link to one: what the compendium says is no evidence for itself. */
export function isOwnLink(value: string): boolean {
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return false
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '')
  let path = url.pathname
  try { path = decodeURIComponent(path) } catch { /* a path that is not text stays as it is */ }
  return host === OWN_HOST || (host === 'mkpo.li' && /^\/+r(?:\/|$)/i.test(path))
}

// The start page of an IDS site and the pages it composes from a typed description show any description at
// all, so a link to one says nothing about where a character is used. A character page such as
// zi.tools/zi/東 lists sources and is an ordinary link.
export function isCompositionLink(value: string): boolean {
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return false
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '')
  // ids.mkpo.li answers a typed description at its root; its reference pages, such as /ucv, have plain names.
  if (host === 'ids.mkpo.li') return /^\/*(?:%[0-9a-f]{2}.*)?$/i.test(url.pathname)
  return host === 'zi.tools' && /^\/*(?:secondary=.*)?$/.test(url.pathname)
}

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
  if (host === 'ids.mkpo.li') return true
  return host === 'zi.tools' && /^\/*(?:secondary=.*)?$/.test(url.pathname)
}

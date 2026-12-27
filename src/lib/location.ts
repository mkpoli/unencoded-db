// Sighting location normalization and coordinate helpers.
// Kept separate from the source's publication place or citation site.

export const LOCATION_MAX = 200

export function cleanLocation(raw: unknown): string | null {
  const value = String(raw ?? '').normalize('NFC').replace(/\s+/gu, ' ').trim()
  return value ? value.slice(0, LOCATION_MAX) : null
}

function parseCoord(raw: unknown, min: number, max: number): number | null {
  if (raw === null || raw === undefined) return null
  const text = String(raw).trim()
  if (!text) return null
  const value = Number(text)
  if (!Number.isFinite(value) || value < min || value > max) return null
  return Math.round(value * 100000) / 100000
}

export function cleanCoordinates(latRaw: unknown, lngRaw: unknown): { lat: number | null; lng: number | null } {
  const lat = parseCoord(latRaw, -90, 90)
  const lng = parseCoord(lngRaw, -180, 180)
  if (lat === null || lng === null) return { lat: null, lng: null }
  return { lat, lng }
}

export function formatCoords(lat: number, lng: number): string {
  const ns = lat >= 0 ? 'N' : 'S'
  const ew = lng >= 0 ? 'E' : 'W'
  return `${Math.abs(lat).toFixed(2)}°${ns}, ${Math.abs(lng).toFixed(2)}°${ew}`
}

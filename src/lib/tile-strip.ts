import type { TileCut, TileCutsPage } from './server/tile-cuts'

export type TileStripOverflow = 'crops' | 'uncropped' | null

export type TileStripState = {
  showWrap: boolean
  visibleCuts: readonly TileCut[]
  overflow: TileStripOverflow
  extraCropped: number
  extraCroppedDisplay: string
  uncroppedCount: number
  uncroppedDisplay: string
}

/**
 * Derive the 4-slot evidence strip layout for a browse tile.
 * - Up to 4 cropped cuts fit with no overflow trigger when there are no uncropped images.
 * - When overflow exists (more than 4 cropped cuts, or any uncropped images), reserve slot 4:
 *   - `+N` (solid) counts hidden cropped cuts only (`extraCropped > 0`).
 *   - `⋯` (dashed) represents uncropped images when 3 or fewer cropped cuts exist (`extraCropped === 0`).
 */
export function tileStripState(cuts: TileCutsPage | undefined, hasGlyphPlate: boolean): TileStripState {
  const rawCuts = cuts?.items ?? []
  const uncroppedCount = cuts?.uncropped ?? 0
  const hasMore = Boolean(cuts?.hasMore)
  const totalCropped = Math.max(cuts?.cropped ?? rawCuts.length, rawCuts.length)
  const showWrap = rawCuts.length > 0
    ? (hasGlyphPlate || rawCuts.length > 1 || hasMore || uncroppedCount > 0)
    : (uncroppedCount > 0 && (hasGlyphPlate || uncroppedCount > 1))
  const needsOverflow = hasMore || uncroppedCount > 0
  const visibleCuts = needsOverflow ? rawCuts.slice(0, 3) : rawCuts
  const extraCropped = needsOverflow
    ? Math.max(totalCropped - visibleCuts.length, hasMore ? 1 : 0)
    : 0
  const overflow: TileStripOverflow = extraCropped > 0 ? 'crops' : uncroppedCount > 0 ? 'uncropped' : null
  const extraCroppedDisplay = extraCropped > 99 ? '99+' : String(extraCropped)
  const uncroppedDisplay = uncroppedCount > 99 ? '99+' : String(uncroppedCount)
  return { showWrap, visibleCuts, overflow, extraCropped, extraCroppedDisplay, uncroppedCount, uncroppedDisplay }
}

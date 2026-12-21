import type { TileCut, TileCutsPage } from './server/tile-cuts'

export type TileStripOverflow = 'uncropped' | 'more' | null

export type TileStripState = {
  showWrap: boolean
  visibleCuts: readonly TileCut[]
  overflow: TileStripOverflow
  uncroppedCount: number
  uncroppedDisplay: string
}

/**
 * Derive the 4-slot evidence strip layout for a browse tile.
 * Reserves the 4th slot for an overflow popover trigger whenever uncropped images exist
 * (`+N`, dashed) or additional cropped cuts exist (`…`, solid).
 */
export function tileStripState(cuts: TileCutsPage | undefined, hasGlyphPlate: boolean): TileStripState {
  const rawCuts = cuts?.items ?? []
  const uncroppedCount = cuts?.uncropped ?? 0
  const hasMore = Boolean(cuts?.hasMore)
  const showWrap = rawCuts.length > 0
    ? (hasGlyphPlate || rawCuts.length > 1 || hasMore || uncroppedCount > 0)
    : (uncroppedCount > 0 && (hasGlyphPlate || uncroppedCount > 1))
  const overflow: TileStripOverflow = uncroppedCount > 0 ? 'uncropped' : hasMore ? 'more' : null
  const visibleCuts = overflow ? rawCuts.slice(0, 3) : rawCuts
  const uncroppedDisplay = uncroppedCount > 99 ? '99+' : String(uncroppedCount)
  return { showWrap, visibleCuts, overflow, uncroppedCount, uncroppedDisplay }
}

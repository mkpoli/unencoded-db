import { describe, expect, test } from 'bun:test'
import { tileStripState } from './tile-strip'
import type { TileCut } from './server/tile-cuts'

const cut = (n: number): TileCut => ({ key: `k${n}`, srcKey: `s${n}.png`, crop: null })

describe('tileStripState', () => {
  test('shows up to 4 cropped cuts with no overflow when hasMore is false and uncropped is 0', () => {
    const items = [cut(1), cut(2), cut(3), cut(4)]
    const state = tileStripState({ items, hasMore: false, nextAfter: null, cropped: 4 }, true)
    expect(state.showWrap).toBe(true)
    expect(state.overflow).toBeNull()
    expect(state.extraCropped).toBe(0)
    expect(state.visibleCuts).toHaveLength(4)
  })

  test('shows +N counting only hidden cropped cuts when >4 cropped cuts and 0 uncropped', () => {
    const items = [cut(1), cut(2), cut(3), cut(4)]
    const state = tileStripState({ items, hasMore: true, nextAfter: '4', cropped: 6 }, true)
    expect(state.showWrap).toBe(true)
    expect(state.overflow).toBe('crops')
    expect(state.extraCropped).toBe(3)
    expect(state.extraCroppedDisplay).toBe('3')
    expect(state.visibleCuts.map(c => c.key)).toEqual(['k1', 'k2', 'k3'])
  })

  test('shows +N counting only hidden cropped cuts even when uncropped images also exist', () => {
    const items = [cut(1), cut(2), cut(3), cut(4)]
    const state = tileStripState({ items, hasMore: true, nextAfter: '4', cropped: 5, uncropped: 3 }, true)
    expect(state.showWrap).toBe(true)
    expect(state.overflow).toBe('crops')
    expect(state.extraCropped).toBe(2)
    expect(state.extraCroppedDisplay).toBe('2')
    expect(state.visibleCuts.map(c => c.key)).toEqual(['k1', 'k2', 'k3'])
  })

  test('shows +1 when 4 cropped cuts and uncropped images displace the 4th cut', () => {
    const items = [cut(1), cut(2), cut(3), cut(4)]
    const state = tileStripState({ items, hasMore: false, nextAfter: null, cropped: 4, uncropped: 2 }, true)
    expect(state.overflow).toBe('crops')
    expect(state.extraCropped).toBe(1)
    expect(state.extraCroppedDisplay).toBe('1')
    expect(state.visibleCuts.map(c => c.key)).toEqual(['k1', 'k2', 'k3'])
  })

  test('shows dashed ellipsis for uncropped items when 3 or fewer cropped cuts exist', () => {
    const items = [cut(1), cut(2), cut(3)]
    const state = tileStripState({ items, hasMore: false, nextAfter: null, cropped: 3, uncropped: 5 }, true)
    expect(state.showWrap).toBe(true)
    expect(state.overflow).toBe('uncropped')
    expect(state.extraCropped).toBe(0)
    expect(state.visibleCuts.map(c => c.key)).toEqual(['k1', 'k2', 'k3'])
    expect(state.uncroppedDisplay).toBe('5')
  })

  test('handles uncropped-only entries and caps displays at 99+', () => {
    const uncroppedOnly = tileStripState({ items: [], hasMore: false, nextAfter: null, uncropped: 100 }, true)
    expect(uncroppedOnly.showWrap).toBe(true)
    expect(uncroppedOnly.overflow).toBe('uncropped')
    expect(uncroppedOnly.visibleCuts).toHaveLength(0)
    expect(uncroppedOnly.uncroppedDisplay).toBe('99+')

    const manyCrops = tileStripState({ items: [cut(1), cut(2), cut(3), cut(4)], hasMore: true, nextAfter: '4', cropped: 103 }, true)
    expect(manyCrops.overflow).toBe('crops')
    expect(manyCrops.extraCroppedDisplay).toBe('99+')
  })

  test('hides strip when cover photo already shows the sole cut and there is no glyph plate', () => {
    expect(tileStripState({ items: [cut(1)], hasMore: false, nextAfter: null, cropped: 1 }, false).showWrap).toBe(false)
    expect(tileStripState({ items: [], hasMore: false, nextAfter: null, uncropped: 1 }, false).showWrap).toBe(false)
    expect(tileStripState({ items: [], hasMore: false, nextAfter: null, uncropped: 2 }, false).showWrap).toBe(true)
  })
})

import { describe, expect, test } from 'bun:test'
import { tileStripState } from './tile-strip'
import type { TileCut } from './server/tile-cuts'

const cut = (n: number): TileCut => ({ key: `k${n}`, srcKey: `s${n}.png`, crop: null })

describe('tileStripState', () => {
  test('shows up to 4 cropped cuts with no overflow when hasMore is false and uncropped is 0', () => {
    const items = [cut(1), cut(2), cut(3), cut(4)]
    const state = tileStripState({ items, hasMore: false, nextAfter: null }, true)
    expect(state.showWrap).toBe(true)
    expect(state.overflow).toBeNull()
    expect(state.visibleCuts).toHaveLength(4)
  })

  test('reserves 4th slot with solid overflow trigger when >4 cropped cuts and 0 uncropped', () => {
    const items = [cut(1), cut(2), cut(3), cut(4)]
    const state = tileStripState({ items, hasMore: true, nextAfter: '4' }, true)
    expect(state.showWrap).toBe(true)
    expect(state.overflow).toBe('more')
    expect(state.visibleCuts.map(c => c.key)).toEqual(['k1', 'k2', 'k3'])
  })

  test('reserves 4th slot with dashed uncropped trigger when uncropped > 0', () => {
    const items = [cut(1), cut(2), cut(3), cut(4)]
    const state = tileStripState({ items, hasMore: true, nextAfter: '4', uncropped: 5 }, true)
    expect(state.showWrap).toBe(true)
    expect(state.overflow).toBe('uncropped')
    expect(state.visibleCuts.map(c => c.key)).toEqual(['k1', 'k2', 'k3'])
    expect(state.uncroppedDisplay).toBe('5')
  })

  test('caps uncropped display at 99+ and handles uncropped-only entries', () => {
    const state = tileStripState({ items: [], hasMore: false, nextAfter: null, uncropped: 100 }, true)
    expect(state.showWrap).toBe(true)
    expect(state.overflow).toBe('uncropped')
    expect(state.visibleCuts).toHaveLength(0)
    expect(state.uncroppedDisplay).toBe('99+')
  })

  test('hides strip when cover photo already shows the sole cut and there is no glyph plate', () => {
    expect(tileStripState({ items: [cut(1)], hasMore: false, nextAfter: null }, false).showWrap).toBe(false)
    expect(tileStripState({ items: [], hasMore: false, nextAfter: null, uncropped: 1 }, false).showWrap).toBe(false)
    expect(tileStripState({ items: [], hasMore: false, nextAfter: null, uncropped: 2 }, false).showWrap).toBe(true)
  })
})

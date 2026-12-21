import { describe, expect, test } from 'bun:test'
import { BOX_MIN, clampBox, draftBox, duplicateBox, moveBox, nudgeBox, resizeBox } from './crop-edit'

describe('crop-edit geometry', () => {
  test('moveBox translates and clamps inside image bounds without shrinking', () => {
    expect(moveBox([100, 100, 60, 50], 25, -30, 500, 400)).toEqual([125, 70, 60, 50])
    expect(moveBox([100, 100, 60, 50], -200, -200, 500, 400)).toEqual([0, 0, 60, 50])
    expect(moveBox([100, 100, 60, 50], 900, 900, 500, 400)).toEqual([440, 350, 60, 50])
  })

  test('resizeBox adjusts edges and corners while keeping opposite edge anchored and >= BOX_MIN', () => {
    expect(resizeBox([100, 100, 80, 60], 'e', 20, 0, 500, 400)).toEqual([100, 100, 100, 60])
    expect(resizeBox([100, 100, 80, 60], 'w', 20, 0, 500, 400)).toEqual([120, 100, 60, 60])
    expect(resizeBox([100, 100, 80, 60], 'n', 0, -25, 500, 400)).toEqual([100, 75, 80, 85])
    expect(resizeBox([100, 100, 80, 60], 's', 0, 30, 500, 400)).toEqual([100, 100, 80, 90])
    // Pushing west edge past east edge clamps at BOX_MIN without flipping.
    expect(resizeBox([100, 100, 80, 60], 'w', 500, 0, 500, 400)).toEqual([180 - BOX_MIN, 100, BOX_MIN, 60])
    // Pushing south-east past image edge clamps to image bounds.
    expect(resizeBox([100, 100, 80, 60], 'se', 900, 900, 500, 400)).toEqual([100, 100, 400, 300])
  })

  test('resizeBox with square=true locks 1:1 aspect ratio on corner handles within bounds', () => {
    expect(resizeBox([100, 100, 80, 60], 'se', 40, 10, 500, 400, true)).toEqual([100, 100, 120, 120])
    expect(resizeBox([100, 100, 80, 60], 'nw', -40, -10, 500, 400, true)).toEqual([60, 40, 120, 120])
    // Bounded by top edge (100px above bottom=160 -> max side 160).
    expect(resizeBox([100, 100, 80, 60], 'nw', -200, -200, 500, 400, true)).toEqual([20, 0, 160, 160])
  })

  test('draftBox supports freeform and square-locked drawing', () => {
    expect(draftBox(100, 100, 160, 130, 500, 400, false)).toEqual([100, 100, 60, 30])
    expect(draftBox(100, 100, 160, 130, 500, 400, true)).toEqual([100, 100, 60, 60])
    expect(draftBox(100, 100, 60, 80, 500, 400, true)).toEqual([60, 60, 40, 40])
  })

  test('nudgeBox moves or resizes by integer deltas and clamps cleanly', () => {
    expect(nudgeBox([50, 50, 40, 40], -10, 5, 0, 0, 200, 200)).toEqual([40, 55, 40, 40])
    expect(nudgeBox([50, 50, 40, 40], 0, 0, 10, -10, 200, 200)).toEqual([50, 50, 50, 30])
    expect(nudgeBox([50, 50, 40, 40], 0, 0, -99, -99, 200, 200)).toEqual([50, 50, BOX_MIN, BOX_MIN])
  })

  test('duplicateBox offsets cleanly and flips direction near image edges', () => {
    expect(duplicateBox([100, 100, 60, 60], 500, 400)).toEqual([115, 115, 60, 60])
    expect(duplicateBox([435, 335, 60, 60], 500, 400)).toEqual([420, 320, 60, 60])
  })

  test('clampBox enforces minimum size and image bounds', () => {
    expect(clampBox([-10, -5, 2, 500], 200, 150)).toEqual([0, 0, BOX_MIN, 150])
  })
})

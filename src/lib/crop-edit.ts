// Pure pixel-space geometry helpers for interactive crop-box editing (move, 8-handle resize,
// keyboard nudging, square-locked drawing/resizing, and duplication).
import type { Box } from './picture'

export const BOX_MIN = 4

export type ResizeHandle = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se'
export type EditHandle = 'move' | ResizeHandle

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** Clamp a box inside [0, imgW] × [0, imgH] with at least BOX_MIN on each side. */
export function clampBox(box: Box, imgW: number, imgH: number): Box {
  const maxW = Math.max(BOX_MIN, Math.round(imgW))
  const maxH = Math.max(BOX_MIN, Math.round(imgH))
  const w = clamp(Math.round(box[2]), BOX_MIN, maxW)
  const h = clamp(Math.round(box[3]), BOX_MIN, maxH)
  const x = clamp(Math.round(box[0]), 0, Math.max(0, maxW - w))
  const y = clamp(Math.round(box[1]), 0, Math.max(0, maxH - h))
  return [x, y, w, h]
}

/** Build a box from drag start and current image-pixel coordinates, optionally locked to a 1:1 square. */
export function draftBox(startX: number, startY: number, curX: number, curY: number, imgW: number, imgH: number, square = false): Box {
  let dx = curX - startX
  let dy = curY - startY
  if (square) {
    const side = Math.max(Math.abs(dx), Math.abs(dy))
    dx = (dx < 0 ? -1 : 1) * side
    dy = (dy < 0 ? -1 : 1) * side
    // Clamp the projected end point inside image bounds while keeping 1:1 ratio.
    const maxPosX = dx >= 0 ? imgW - startX : startX
    const maxPosY = dy >= 0 ? imgH - startY : startY
    const bounded = Math.min(side, maxPosX, maxPosY)
    dx = (dx < 0 ? -1 : 1) * bounded
    dy = (dy < 0 ? -1 : 1) * bounded
  }
  const x0 = clamp(Math.min(startX, startX + dx), 0, imgW)
  const y0 = clamp(Math.min(startY, startY + dy), 0, imgH)
  const x1 = clamp(Math.max(startX, startX + dx), 0, imgW)
  const y1 = clamp(Math.max(startY, startY + dy), 0, imgH)
  return [Math.round(x0), Math.round(y0), Math.round(x1 - x0), Math.round(y1 - y0)]
}

/** Move a box by (dx, dy) in image pixels without changing its size, clamped inside the image. */
export function moveBox(box: Box, dx: number, dy: number, imgW: number, imgH: number): Box {
  const w = Math.min(Math.round(box[2]), Math.round(imgW))
  const h = Math.min(Math.round(box[3]), Math.round(imgH))
  const x = clamp(Math.round(box[0] + dx), 0, Math.max(0, Math.round(imgW) - w))
  const y = clamp(Math.round(box[1] + dy), 0, Math.max(0, Math.round(imgH) - h))
  return [x, y, w, h]
}

/** Resize a box from one of its 8 edge/corner handles, keeping the opposite edge anchored. */
export function resizeBox(
  box: Box,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  imgW: number,
  imgH: number,
  square = false,
): Box {
  const W = Math.round(imgW)
  const H = Math.round(imgH)
  let left = Math.round(box[0])
  let top = Math.round(box[1])
  let right = left + Math.round(box[2])
  let bottom = top + Math.round(box[3])

  const hasW = handle.includes('w')
  const hasE = handle.includes('e')
  const hasN = handle.includes('n')
  const hasS = handle.includes('s')

  if (hasW) left = clamp(Math.round(box[0] + dx), 0, right - BOX_MIN)
  if (hasE) right = clamp(Math.round(box[0] + box[2] + dx), left + BOX_MIN, W)
  if (hasN) top = clamp(Math.round(box[1] + dy), 0, bottom - BOX_MIN)
  if (hasS) bottom = clamp(Math.round(box[1] + box[3] + dy), top + BOX_MIN, H)

  if (square && (hasW || hasE) && (hasN || hasS)) {
    const curW = right - left
    const curH = bottom - top
    const maxW = hasW ? right : W - left
    const maxH = hasN ? bottom : H - top
    const side = clamp(Math.max(curW, curH), BOX_MIN, Math.min(maxW, maxH))
    if (hasW) left = right - side
    else right = left + side
    if (hasN) top = bottom - side
    else bottom = top + side
  }

  return [left, top, right - left, bottom - top]
}

/** Nudge a box's position (dx, dy) or size (dw, dh) by integer pixels, clamped inside the image. */
export function nudgeBox(box: Box, dx: number, dy: number, dw: number, dh: number, imgW: number, imgH: number): Box {
  const W = Math.round(imgW)
  const H = Math.round(imgH)
  if (dw === 0 && dh === 0) return moveBox(box, dx, dy, W, H)
  const left = clamp(Math.round(box[0] + dx), 0, Math.max(0, W - BOX_MIN))
  const top = clamp(Math.round(box[1] + dy), 0, Math.max(0, H - BOX_MIN))
  const w = clamp(Math.round(box[2] + dw), BOX_MIN, W - left)
  const h = clamp(Math.round(box[3] + dh), BOX_MIN, H - top)
  return [left, top, w, h]
}

/** Duplicate a box slightly offset so it stays visible and inside image bounds. */
export function duplicateBox(box: Box, imgW: number, imgH: number): Box {
  const step = Math.max(8, Math.round(Math.min(box[2], box[3]) * 0.25))
  const W = Math.round(imgW)
  const H = Math.round(imgH)
  const dx = box[0] + box[2] + step <= W ? step : -step
  const dy = box[1] + box[3] + step <= H ? step : -step
  return moveBox(box, dx, dy, W, H)
}

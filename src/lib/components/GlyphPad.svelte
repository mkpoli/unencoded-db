<script lang="ts">
  // Freehand SVG stroke pad in 0..1000 viewBox space for forms an IDS cannot describe.
  import { untrack } from 'svelte'
  import { HAND_GLYPH_STROKE_WIDTH, splitHandStrokes, strokesToPath, type Point } from '$lib/hand-glyph'
  import { t } from '$lib/t'

  let { value = $bindable<string | null>(null) }: { value?: string | null } = $props()

  let strokes = $state<string[]>(untrack(() => splitHandStrokes(value)))
  let active = $state<Point[]>([])
  let svg = $state<SVGSVGElement>()
  let drawing = false

  const livePath = $derived(active.length ? strokesToPath([active]) : '')
  const combined = $derived([...strokes, ...(livePath ? [livePath] : [])].join(''))

  function sync() {
    const joined = strokes.join('')
    value = joined || null
  }

  function pointOf(event: PointerEvent): Point {
    const rect = svg!.getBoundingClientRect()
    const x = ((event.clientX - rect.left) / rect.width) * 1000
    const y = ((event.clientY - rect.top) / rect.height) * 1000
    return [Math.max(0, Math.min(1000, Math.round(x))), Math.max(0, Math.min(1000, Math.round(y)))]
  }

  function down(event: PointerEvent) {
    if (event.button !== 0 && event.pointerType === 'mouse') return
    event.preventDefault()
    svg?.setPointerCapture(event.pointerId)
    drawing = true
    active = [pointOf(event)]
  }

  function move(event: PointerEvent) {
    if (!drawing) return
    const pt = pointOf(event)
    const prev = active[active.length - 1]
    if (prev && Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) < 8) return
    active = [...active, pt]
  }

  function up(event: PointerEvent) {
    if (!drawing) return
    drawing = false
    if (svg?.hasPointerCapture(event.pointerId)) svg.releasePointerCapture(event.pointerId)
    if (active.length) {
      const encoded = strokesToPath([active])
      if (encoded) {
        strokes = [...strokes, encoded]
        sync()
      }
    }
    active = []
  }

  function undo() {
    if (!strokes.length) return
    strokes = strokes.slice(0, -1)
    sync()
  }

  function clear() {
    strokes = []
    active = []
    sync()
  }
</script>

<div class="pad">
  <svg
    bind:this={svg}
    class="canvas"
    viewBox="0 0 1000 1000"
    role="img"
    aria-label={t('field.handGlyph')}
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
  >
    <g class="guide" aria-hidden="true">
      <line x1="500" y1="0" x2="500" y2="1000" />
      <line x1="0" y1="500" x2="1000" y2="500" />
      <line x1="0" y1="0" x2="1000" y2="1000" />
      <line x1="1000" y1="0" x2="0" y2="1000" />
    </g>
    {#if combined}
      <path d={combined} fill="none" stroke="currentColor" stroke-width={HAND_GLYPH_STROKE_WIDTH} stroke-linecap="round" stroke-linejoin="round" />
    {/if}
  </svg>
  <div class="pad-tools">
    <button type="button" class="tool" disabled={!strokes.length} onclick={undo}>{t('field.handGlyphUndo')}</button>
    <button type="button" class="tool" disabled={!strokes.length} onclick={clear}>{t('field.handGlyphClear')}</button>
  </div>
</div>

<style>
  .pad { display: flex; flex-direction: column; gap: 8px }
  .canvas { display: block; width: 100%; aspect-ratio: 1; border: 1px solid var(--accent); border-radius: 10px; background: var(--surface); color: var(--ink); touch-action: none; cursor: crosshair; user-select: none }
  .guide line { stroke: var(--line); stroke-width: 4; stroke-dasharray: 18 18 }
  .pad-tools { display: flex; flex-wrap: wrap; gap: 6px }
  .tool { min-height: 30px; padding: 0 10px; border: 1px solid var(--line-strong); border-radius: 7px; background: var(--surface); color: var(--ink); font: inherit; font-size: 12.5px; cursor: pointer }
  .tool:hover:not(:disabled) { border-color: var(--ink) }
  .tool:disabled { color: var(--muted); border-color: var(--line); cursor: default }
</style>

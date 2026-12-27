<script lang="ts">
  // A picture with boxes drawn over the characters, up to BOXES_MAX, in the picture's own pixels. It can
  // be enlarged and moved while marking, so a character on a whole page can be found and boxed. Existing
  // boxes can be selected, dragged to move, resized from 8 edge/corner handles, nudged with arrow keys,
  // duplicated, and undone. Box numbers sit outside the box, clear of the character they name. One scrim
  // dims the picture around the boxes, however many there are. `onchange` runs on commit; `actions` adds
  // buttons after the marking ones.
  import type { Snippet } from 'svelte'
  import type { Box } from '$lib/picture'
  import { BOX_MIN, draftBox, duplicateBox, moveBox, nudgeBox, resizeBox, type EditHandle, type ResizeHandle } from '$lib/crop-edit'
  import { BOXES_MAX } from '$lib/limits'
  import { t } from '$lib/t'
  import type { Pan } from '$lib/zoom'
  import ZoomablePicture from './ZoomablePicture.svelte'

  const HANDLES: readonly ResizeHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
  const UNDO_MAX = 30

  let { src, width, height, boxes = $bindable([]), marking = $bindable(false), disabled = false, onchange, actions }: {
    src: string; width: number; height: number; boxes?: Box[]; marking?: boolean; disabled?: boolean
    onchange?: (boxes: Box[]) => void; actions?: Snippet
  } = $props()

  type ActiveDrag =
    | { mode: 'draw'; startX: number; startY: number }
    | { mode: 'edit'; index: number; handle: EditHandle; startX: number; startY: number; origin: Box; moved: boolean }

  let draft = $state<Box | null>(null)
  let active = $state<ActiveDrag | null>(null)
  let preview = $state<{ index: number; box: Box } | null>(null)
  let selected = $state<number | null>(null)
  let undoStack = $state<Box[][]>([])
  let announcement = $state('')
  let announceTimer: ReturnType<typeof setTimeout> | undefined
  let image = $state<HTMLImageElement>()
  let frame = $state<HTMLElement>()
  let zoom = $state(1)
  let pan = $state<Pan>({ x: 0, y: 0 })
  let ready = $state(false)
  let fitted = $state({ width: 0, height: 0 })
  const maskId = $props.id()

  $effect(() => {
    if (selected !== null && (selected < 0 || selected >= boxes.length)) selected = boxes.length ? boxes.length - 1 : null
  })

  function announce(message: string) {
    announcement = ''
    clearTimeout(announceTimer)
    queueMicrotask(() => {
      announcement = message
      announceTimer = setTimeout(() => { announcement = '' }, 1200)
    })
  }

  function pushUndo(snapshot: readonly Box[]) {
    undoStack = [...undoStack.slice(-(UNDO_MAX - 1)), snapshot.map(box => [...box] as Box)]
  }

  function commit(next: Box[], message?: string) {
    pushUndo(boxes)
    boxes = next
    onchange?.(boxes)
    if (message) announce(message)
  }

  function undo() {
    if (disabled || !undoStack.length) return
    const previous = undoStack[undoStack.length - 1]
    undoStack = undoStack.slice(0, -1)
    boxes = previous
    if (selected !== null && selected >= boxes.length) selected = boxes.length ? boxes.length - 1 : null
    onchange?.(boxes)
    announce(t('field.markUndo'))
  }

  const pointPx = (event: PointerEvent) => {
    const rect = image!.getBoundingClientRect()
    return {
      x: Math.min(width, Math.max(0, ((event.clientX - rect.left) / rect.width) * width)),
      y: Math.min(height, Math.max(0, ((event.clientY - rect.top) / rect.height) * height)),
    }
  }

  function down(event: PointerEvent) {
    if (disabled) return false
    const target = event.target as HTMLElement | null
    const handleEl = target?.closest<HTMLElement>('[data-handle]')
    const boxEl = target?.closest<HTMLElement>('[data-box-index]')
    if (boxEl) {
      const index = Number(boxEl.dataset.boxIndex)
      if (Number.isInteger(index) && index >= 0 && index < boxes.length) {
        const handle = (handleEl?.dataset.handle as EditHandle | undefined) ?? 'move'
        const at = pointPx(event)
        selected = index
        active = { mode: 'edit', index, handle, startX: at.x, startY: at.y, origin: [...boxes[index]] as Box, moved: false }
        preview = { index, box: [...boxes[index]] as Box }
        boxEl.focus({ preventScroll: true })
        return true
      }
    }
    if (!marking || boxes.length >= BOXES_MAX) {
      selected = null
      return false
    }
    const at = pointPx(event)
    selected = null
    active = { mode: 'draw', startX: at.x, startY: at.y }
    draft = null
    return true
  }

  function move(event: PointerEvent) {
    if (!active) return
    const at = pointPx(event)
    if (active.mode === 'draw') {
      draft = draftBox(active.startX, active.startY, at.x, at.y, width, height, event.shiftKey)
      return
    }
    const dx = at.x - active.startX
    const dy = at.y - active.startY
    if (!active.moved && Math.hypot(dx, dy) < 1) return
    active.moved = true
    const next = active.handle === 'move'
      ? moveBox(active.origin, dx, dy, width, height)
      : resizeBox(active.origin, active.handle, dx, dy, width, height, event.shiftKey)
    preview = { index: active.index, box: next }
  }

  function up() {
    if (!active) return
    const finished = active
    active = null
    if (finished.mode === 'draw') {
      const drawn = draft
      draft = null
      if (!drawn || drawn[2] < BOX_MIN || drawn[3] < BOX_MIN) return
      const next = [...boxes, drawn]
      selected = next.length - 1
      commit(next)
      return
    }
    const updated = preview
    preview = null
    if (!updated || !finished.moved) return
    const prev = boxes[finished.index]
    if (prev && prev.every((v, i) => v === updated.box[i])) return
    const next = boxes.map((box, i) => (i === finished.index ? updated.box : box))
    commit(next, t(finished.handle === 'move' ? 'field.markMoved' : 'field.markResized', { n: finished.index + 1 }))
  }

  function cancelActive() {
    active = null
    draft = null
    preview = null
  }

  function remove(index: number) {
    const next = boxes.filter((_, at) => at !== index)
    if (selected === index) selected = next.length ? Math.min(index, next.length - 1) : null
    else if (selected !== null && selected > index) selected = selected - 1
    commit(next, t('field.markRemoved', { n: index + 1 }))
  }

  function duplicate(index: number) {
    if (disabled || boxes.length >= BOXES_MAX || !boxes[index]) return
    const copy = duplicateBox(boxes[index], width, height)
    const next = [...boxes, copy]
    selected = next.length - 1
    commit(next, t('field.markDuplicated', { n: next.length }))
  }

  function clear() {
    selected = null
    commit([])
  }

  function boxKeydown(event: KeyboardEvent, index: number) {
    if (disabled) return
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault()
      undo()
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      if (active) cancelActive()
      else selected = null
      return
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      remove(index)
      return
    }
    const step = event.shiftKey ? 10 : 1
    const dirs: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }
    const dir = dirs[event.key]
    if (!dir) return
    event.preventDefault()
    event.stopPropagation()
    const current = boxes[index]
    if (!current) return
    const nextBox = event.altKey
      ? nudgeBox(current, 0, 0, dir[0], dir[1], width, height)
      : nudgeBox(current, dir[0], dir[1], 0, 0, width, height)
    if (nextBox.every((v, i) => v === current[i])) return
    const next = boxes.map((box, i) => (i === index ? nextBox : box))
    commit(next, t(event.altKey ? 'field.markResized' : 'field.markMoved', { n: index + 1 }))
  }

  function stageKeydown(event: KeyboardEvent) {
    if (disabled) return
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && undoStack.length) {
      event.preventDefault()
      undo()
    } else if (event.key === 'Escape' && active) {
      event.preventDefault()
      cancelActive()
    }
  }

  const displayed = $derived.by(() => {
    const list = preview ? boxes.map((box, i) => (i === preview!.index ? preview!.box : box)) : boxes
    return draft ? [...list, draft] : list
  })

  // How much of the picture one screen pixel covers, so a number can go on the side with room for it.
  const measured = $derived(image && (ready || image.complete))
  const pxX = $derived(measured ? fitted.width * zoom / width : 0)
  const pxY = $derived(measured ? fitted.height * zoom / height : 0)
  const room = (box: Box) => {
    const left = (frame?.clientWidth ?? 0) / 2 - fitted.width * zoom / 2 + pan.x + box[0] * pxX
    const top = (frame?.clientHeight ?? 0) / 2 - fitted.height * zoom / 2 + pan.y + box[1] * pxY
    return {
      above: top,
      below: (frame?.clientHeight ?? 0) - (top + box[3] * pxY),
      right: (frame?.clientWidth ?? 0) - left,
      left: left + box[2] * pxX,
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="stage-wrap" onkeydown={stageKeydown}>
  <ZoomablePicture {src} {width} {height} alt="" bind:image bind:frame bind:zoom bind:pan bind:fitted marking={marking && !disabled} {disabled}
    onstart={down} onmove={move} onend={up} onload={() => ready = true}>
    {#snippet overlay()}
      {#if displayed.length}
        <svg class="scrim" viewBox="0 0 {width} {height}" preserveAspectRatio="none" aria-hidden="true">
          <mask id={maskId}>
            <rect {width} {height} fill="#fff" />
            {#each displayed as box}<rect x={box[0]} y={box[1]} width={box[2]} height={box[3]} fill="#000" />{/each}
          </mask>
          <rect {width} {height} mask="url(#{maskId})" />
        </svg>
      {/if}
      {#each displayed as box, index}
        {@const isDraft = Boolean(draft && index === displayed.length - 1)}
        {@const isSelected = !isDraft && selected === index}
        {@const isMoving = !isDraft && active?.mode === 'edit' && active.index === index && active.handle === 'move'}
        {@const space = room(box)}
        {@const numbered = boxes.length > 1 || Boolean(draft)}
        {#if isDraft || disabled}
          <div class="box" class:draft={isDraft} style:left="{box[0] / width * 100}%" style:top="{box[1] / height * 100}%" style:width="{box[2] / width * 100}%" style:height="{box[3] / height * 100}%">
            {#if numbered}<span class="number" class:below={space.above < 18 && space.above < space.below} class:right={space.right < 30 && space.right < space.left}>{index + 1}</span>{/if}
          </div>
        {:else}
          <div
            class="box editable"
            class:selected={isSelected}
            class:moving={isMoving}
            role="button"
            tabindex="0"
            data-box-index={index}
            aria-label={t('field.markBox', { n: index + 1 })}
            aria-pressed={isSelected}
            style:left="{box[0] / width * 100}%"
            style:top="{box[1] / height * 100}%"
            style:width="{box[2] / width * 100}%"
            style:height="{box[3] / height * 100}%"
            onfocus={() => selected = index}
            onkeydown={(e) => boxKeydown(e, index)}
          >
            {#if numbered}<span class="number" class:below={space.above < 18 && space.above < space.below} class:right={space.right < 30 && space.right < space.left}>{index + 1}</span>{/if}
            {#each HANDLES as handle}
              <span
                class="handle {handle}"
                class:corner={handle.length === 2}
                data-handle={handle}
                aria-hidden="true"
              ></span>
            {/each}
          </div>
        {/if}
      {/each}
    {/snippet}
  </ZoomablePicture>
  <span class="sr-only" aria-live="polite">{announcement}</span>
</div>
<div class="row">
  {#if !disabled}
    <button type="button" class="button" aria-pressed={marking} class:on={marking} onclick={() => marking = !marking}>{t('field.mark')}</button>
    {#each boxes as _, index}
      <span class="box-chip" class:selected={selected === index}>
        <button type="button" class="chip-select" aria-pressed={selected === index} onclick={() => selected = selected === index ? null : index}>{index + 1}</button>
        <button type="button" class="chip-remove" title={t('field.markRemove', { n: index + 1 })} aria-label={t('field.markRemove', { n: index + 1 })} onclick={() => remove(index)}>×</button>
      </span>
    {/each}
    {#if selected !== null && boxes.length < BOXES_MAX}
      <button type="button" class="button" onclick={() => duplicate(selected!)}>{t('field.markDuplicate')}</button>
    {/if}
    {#if undoStack.length}
      <button type="button" class="button" onclick={undo}>{t('field.markUndo')}</button>
    {/if}
    {#if boxes.length > 1}<button type="button" class="button" onclick={clear}>{t('field.markClear')}</button>{/if}
  {/if}
  {@render actions?.()}
</div>
{#if (marking || selected !== null) && !disabled}<p class="hint">{t('field.markHint')}</p>{/if}

<style>
  .stage-wrap { --picture-height: 62vh; display: flex; justify-content: center; padding: 10px; border-radius: 10px; background: var(--surface-sunken) }
  .scrim { position: absolute; inset: 0; width: 100%; height: 100%; fill: rgb(0 0 0 / 28%); pointer-events: none }
  .box { position: absolute; border: calc(2px * var(--inv, 1)) solid var(--mark); pointer-events: none; box-sizing: border-box }
  .box.editable { pointer-events: auto; cursor: grab; touch-action: none; -webkit-user-select: none; user-select: none }
  .box.editable:hover { border-color: var(--accent) }
  .box.editable.selected { border-color: var(--accent); outline: calc(2px * var(--inv, 1)) solid light-dark(rgb(255 255 255 / 85%), rgb(0 0 0 / 70%)); outline-offset: calc(-1px * var(--inv, 1)); z-index: 1 }
  .box.editable.moving { cursor: grabbing }
  .box.editable:focus-visible { outline: calc(3px * var(--inv, 1)) solid var(--focus-ring); outline-offset: calc(1px * var(--inv, 1)) }
  .box.draft { border-style: dashed }
  .number { position: absolute; bottom: calc(100% + 2px * var(--inv, 1)); left: calc(-2px * var(--inv, 1)); padding: 0 calc(4px * var(--inv, 1)); border-radius: calc(2px * var(--inv, 1)); background: var(--mark); color: #fff; font-size: calc(11px * var(--inv, 1)); font-weight: 600; line-height: 1.5; white-space: nowrap; pointer-events: none }
  .box.selected .number { background: var(--accent) }
  .number.below { bottom: auto; top: calc(100% + 2px * var(--inv, 1)) }
  .number.right { left: auto; right: calc(-2px * var(--inv, 1)) }

  .handle { position: absolute; width: calc(10px * var(--inv, 1)); height: calc(10px * var(--inv, 1)); border: calc(1.5px * var(--inv, 1)) solid var(--accent); border-radius: calc(2px * var(--inv, 1)); background: var(--surface, #fff); box-sizing: border-box; opacity: 0; pointer-events: auto; touch-action: none; -webkit-user-select: none; user-select: none; transition: opacity 120ms ease }
  .box.editable:hover .handle.corner, .box.selected .handle { opacity: 1 }
  .handle.nw { top: calc(-5px * var(--inv, 1)); left: calc(-5px * var(--inv, 1)); cursor: nwse-resize }
  .handle.ne { top: calc(-5px * var(--inv, 1)); right: calc(-5px * var(--inv, 1)); cursor: nesw-resize }
  .handle.sw { bottom: calc(-5px * var(--inv, 1)); left: calc(-5px * var(--inv, 1)); cursor: nesw-resize }
  .handle.se { bottom: calc(-5px * var(--inv, 1)); right: calc(-5px * var(--inv, 1)); cursor: nwse-resize }
  .handle.n { top: calc(-5px * var(--inv, 1)); left: 50%; transform: translateX(-50%); cursor: ns-resize }
  .handle.s { bottom: calc(-5px * var(--inv, 1)); left: 50%; transform: translateX(-50%); cursor: ns-resize }
  .handle.e { right: calc(-5px * var(--inv, 1)); top: 50%; transform: translateY(-50%); cursor: ew-resize }
  .handle.w { left: calc(-5px * var(--inv, 1)); top: 50%; transform: translateY(-50%); cursor: ew-resize }

  .box-chip { display: inline-flex; align-items: stretch; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; background: var(--surface) }
  .box-chip.selected { border-color: var(--accent); background: var(--accent-light) }
  .chip-select, .chip-remove { border: 0; background: none; color: inherit; font: inherit; font-size: 13px; line-height: 1.4; padding: 7px 10px; cursor: pointer }
  .box-chip.selected .chip-select, .box-chip.selected .chip-remove { color: var(--accent); font-weight: 600 }
  .chip-remove { padding-inline: 8px; border-inline-start: 1px solid var(--line); color: var(--muted) }
  .box-chip.selected .chip-remove { border-inline-start-color: color-mix(in srgb, var(--accent) 30%, transparent) }
  .chip-select:hover, .chip-remove:hover { background: var(--surface-sunken) }

  @supports (height: 1dvh) { .stage-wrap { --picture-height: 62dvh } }
  .button.on { border-color: var(--accent); color: var(--accent); background: var(--accent-light) }
</style>

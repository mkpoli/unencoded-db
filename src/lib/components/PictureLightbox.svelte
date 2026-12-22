<script lang="ts">
  // Full-viewport modal viewer for sighting evidence pictures: keeps zoom controls in a top bar
  // outside the image so the whole viewport stays unobstructed for wide scans and tall strips.
  // When `onsave` is provided, users can toggle inline crop-box editing directly in the lightbox.
  import { tick } from 'svelte'
  import { BOX_MIN, clampBox, draftBox, duplicateBox, moveBox, nudgeBox, resizeBox, type EditHandle, type ResizeHandle } from '$lib/crop-edit'
  import { BOXES_MAX } from '$lib/limits'
  import { boxesOf, type Box } from '$lib/picture'
  import type { SaveMarksResult } from '$lib/save-marks'
  import type { StoredImage } from '$lib/server/entries'
  import { media, t } from '$lib/t'
  import { ZOOM_MAX, ZOOM_STEP, type Pan } from '$lib/zoom'
  import ZoomablePicture from './ZoomablePicture.svelte'

  const HANDLES: readonly ResizeHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
  const UNDO_MAX = 30

  let {
    pictures,
    alt,
    preparing,
    ondownload,
    onsave,
  }: {
    pictures: readonly StoredImage[]
    alt: (position: number) => string
    preparing?: (position: number) => boolean
    ondownload?: (picture: StoredImage, position: number) => void
    onsave?: (position: number, picture: StoredImage, boxes: readonly Box[]) => Promise<SaveMarksResult>
  } = $props()

  type ActiveDrag =
    | { mode: 'draw'; startX: number; startY: number }
    | { mode: 'edit'; index: number; handle: EditHandle; startX: number; startY: number; origin: Box; moved: boolean }

  const uid = $props.id()
  const titleId = `${uid}-title`
  const maskId = `${uid}-mask`
  const discardMsgId = `${uid}-discard`

  let dialog = $state<HTMLDialogElement>()
  let viewer = $state<ZoomablePicture>()
  let discardBtn = $state<HTMLButtonElement>()
  let active = $state<number | null>(null)
  let zoom = $state(1)
  let maxZoom = $state(ZOOM_MAX)
  let pan = $state<Pan>({ x: 0, y: 0 })
  let fitted = $state({ width: 0, height: 0 })
  let image = $state<HTMLImageElement>()
  let frame = $state<HTMLElement>()
  let ready = $state(false)
  let markIndex = $state(0)

  let editing = $state(false)
  let draftBoxes = $state<Box[]>([])
  let marking = $state(false)
  let draft = $state<Box | null>(null)
  let activeDrag = $state<ActiveDrag | null>(null)
  let preview = $state<{ index: number; box: Box } | null>(null)
  let selected = $state<number | null>(null)
  let undoStack = $state<Box[][]>([])
  let saving = $state(false)
  let saveError = $state<string | null>(null)
  let confirmDiscard = $state(false)
  let announcement = $state('')
  let announceTimer: ReturnType<typeof setTimeout> | undefined

  const current = $derived(active !== null ? pictures[active] ?? null : null)
  const boxes = $derived(current ? boxesOf(current.box) : [])
  const src = $derived(current ? media(current.image_key) : '')
  const caption = $derived(active !== null ? alt(active) : '')
  const dirty = $derived(editing && JSON.stringify(draftBoxes) !== JSON.stringify(boxes))

  $effect(() => {
    if (selected !== null && (selected < 0 || selected >= draftBoxes.length)) {
      selected = draftBoxes.length ? draftBoxes.length - 1 : null
    }
  })

  function announce(message: string) {
    announcement = ''
    clearTimeout(announceTimer)
    queueMicrotask(() => {
      announcement = message
      announceTimer = setTimeout(() => { announcement = '' }, 1400)
    })
  }

  function resetEditState() {
    editing = false
    draftBoxes = []
    marking = false
    draft = null
    activeDrag = null
    preview = null
    selected = null
    undoStack = []
    saving = false
    saveError = null
    confirmDiscard = false
  }

  export async function open(position: number) {
    if (!pictures.length) return
    active = Math.max(0, Math.min(pictures.length - 1, position))
    zoom = 1
    pan = { x: 0, y: 0 }
    ready = false
    markIndex = 0
    resetEditState()
    await tick()
    if (dialog && !dialog.open) dialog.showModal()
  }

  function closed() {
    active = null
    zoom = 1
    pan = { x: 0, y: 0 }
    ready = false
    markIndex = 0
    resetEditState()
  }

  function step(delta: number) {
    if (editing || active === null || pictures.length < 2) return
    active = (active + delta + pictures.length) % pictures.length
    zoom = 1
    pan = { x: 0, y: 0 }
    ready = false
    markIndex = 0
  }

  function jumpToMark() {
    const list = editing ? draftBoxes : boxes
    if (!current || !list.length) return
    const box = list[markIndex % list.length]
    markIndex = (markIndex + 1) % list.length
    viewer?.focusOn(box, { width: current.image_w, height: current.image_h })
  }

  function startEdit() {
    if (!onsave || !current || saving) return
    draftBoxes = boxes.map(box => [...box] as Box)
    undoStack = []
    selected = null
    draft = null
    activeDrag = null
    preview = null
    saveError = null
    confirmDiscard = false
    marking = draftBoxes.length === 0
    editing = true
  }

  async function requestCancelEdit(force = false) {
    if (saving) return
    if (!force && dirty) {
      confirmDiscard = true
      await tick()
      discardBtn?.focus()
      return
    }
    resetEditState()
  }

  async function saveEdit() {
    if (!onsave || active === null || !current || saving || !dirty) return
    saving = true
    saveError = null
    confirmDiscard = false
    const result = await onsave(active, current, draftBoxes)
    saving = false
    if (result.ok) {
      resetEditState()
      announce(t('picture.savedMarks'))
    } else {
      saveError = result.error
    }
  }

  function pushUndo(snapshot: readonly Box[]) {
    undoStack = [...undoStack.slice(-(UNDO_MAX - 1)), snapshot.map(box => [...box] as Box)]
  }

  function commit(next: Box[], message?: string) {
    pushUndo(draftBoxes)
    draftBoxes = next
    saveError = null
    confirmDiscard = false
    if (message) announce(message)
  }

  function undo() {
    if (saving || !undoStack.length) return
    cancelActive()
    const previous = undoStack[undoStack.length - 1]
    undoStack = undoStack.slice(0, -1)
    draftBoxes = previous
    if (selected !== null && selected >= draftBoxes.length) selected = draftBoxes.length ? draftBoxes.length - 1 : null
    saveError = null
    confirmDiscard = false
    announce(t('field.markUndo'))
  }

  const pointPx = (event: PointerEvent) => {
    const rect = image!.getBoundingClientRect()
    const w = current!.image_w
    const h = current!.image_h
    return {
      x: Math.min(w, Math.max(0, ((event.clientX - rect.left) / rect.width) * w)),
      y: Math.min(h, Math.max(0, ((event.clientY - rect.top) / rect.height) * h)),
    }
  }

  function down(event: PointerEvent) {
    if (!editing || saving || !current || !image) return false
    const target = event.target as HTMLElement | null
    const handleEl = target?.closest<HTMLElement>('[data-handle]')
    const boxEl = target?.closest<HTMLElement>('[data-box-index]')
    if (boxEl) {
      const index = Number(boxEl.dataset.boxIndex)
      if (Number.isInteger(index) && index >= 0 && index < draftBoxes.length) {
        const handle = (handleEl?.dataset.handle as EditHandle | undefined) ?? 'move'
        const at = pointPx(event)
        selected = index
        activeDrag = { mode: 'edit', index, handle, startX: at.x, startY: at.y, origin: [...draftBoxes[index]] as Box, moved: false }
        preview = { index, box: [...draftBoxes[index]] as Box }
        boxEl.focus({ preventScroll: true })
        return true
      }
    }
    if (!marking || draftBoxes.length >= BOXES_MAX) {
      selected = null
      return false
    }
    const at = pointPx(event)
    selected = null
    activeDrag = { mode: 'draw', startX: at.x, startY: at.y }
    draft = null
    return true
  }

  function move(event: PointerEvent) {
    if (!activeDrag || !current || !image) return
    const at = pointPx(event)
    const w = current.image_w
    const h = current.image_h
    if (activeDrag.mode === 'draw') {
      draft = draftBox(activeDrag.startX, activeDrag.startY, at.x, at.y, w, h, event.shiftKey)
      return
    }
    const dx = at.x - activeDrag.startX
    const dy = at.y - activeDrag.startY
    if (!activeDrag.moved && Math.hypot(dx, dy) < 1) return
    activeDrag.moved = true
    const next = activeDrag.handle === 'move'
      ? moveBox(activeDrag.origin, dx, dy, w, h)
      : resizeBox(activeDrag.origin, activeDrag.handle, dx, dy, w, h, event.shiftKey)
    preview = { index: activeDrag.index, box: next }
  }

  function up() {
    if (!activeDrag) return
    const finished = activeDrag
    activeDrag = null
    if (finished.mode === 'draw') {
      const drawn = draft
      draft = null
      if (!drawn || drawn[2] < BOX_MIN || drawn[3] < BOX_MIN) return
      const next = [...draftBoxes, drawn]
      selected = next.length - 1
      commit(next)
      return
    }
    const updated = preview
    preview = null
    if (!updated || !finished.moved) return
    const prev = draftBoxes[finished.index]
    if (prev && prev.every((v, i) => v === updated.box[i])) return
    const next = draftBoxes.map((box, i) => (i === finished.index ? updated.box : box))
    commit(next, t(finished.handle === 'move' ? 'field.markMoved' : 'field.markResized', { n: finished.index + 1 }))
  }

  function cancelActive() {
    activeDrag = null
    draft = null
    preview = null
  }

  function removeBox(index: number) {
    if (saving) return
    cancelActive()
    const next = draftBoxes.filter((_, at) => at !== index)
    if (selected === index) selected = next.length ? Math.min(index, next.length - 1) : null
    else if (selected !== null && selected > index) selected = selected - 1
    commit(next, t('field.markRemoved', { n: index + 1 }))
  }

  function duplicateSelected(index: number) {
    if (saving || !current || draftBoxes.length >= BOXES_MAX || !draftBoxes[index]) return
    cancelActive()
    const copy = duplicateBox(draftBoxes[index], current.image_w, current.image_h)
    const next = [...draftBoxes, copy]
    selected = next.length - 1
    commit(next, t('field.markDuplicated', { n: next.length }))
  }

  function clearBoxes() {
    if (saving) return
    cancelActive()
    selected = null
    commit([])
  }

  function addStarterBox() {
    if (saving || !current || draftBoxes.length >= BOXES_MAX) return
    cancelActive()
    const side = Math.max(BOX_MIN, Math.round(Math.min(current.image_w, current.image_h) * 0.25))
    const box = clampBox(
      [Math.round((current.image_w - side) / 2), Math.round((current.image_h - side) / 2), side, side],
      current.image_w,
      current.image_h,
    )
    const next = [...draftBoxes, box]
    selected = next.length - 1
    commit(next)
    tick().then(() => dialog?.querySelector<HTMLElement>(`[data-box-index="${next.length - 1}"]`)?.focus({ preventScroll: true }))
  }

  function boxKeydown(event: KeyboardEvent, index: number) {
    if (saving || !current) return
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault()
      event.stopPropagation()
      undo()
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (activeDrag) cancelActive()
      else {
        selected = null
        frame?.focus({ preventScroll: true })
      }
      return
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      event.stopPropagation()
      removeBox(index)
      return
    }
    const delta = event.shiftKey ? 10 : 1
    const dirs: Record<string, [number, number]> = {
      ArrowLeft: [-delta, 0],
      ArrowRight: [delta, 0],
      ArrowUp: [0, -delta],
      ArrowDown: [0, delta],
    }
    const dir = dirs[event.key]
    if (!dir) return
    event.preventDefault()
    event.stopPropagation()
    cancelActive()
    const box = draftBoxes[index]
    if (!box) return
    const nextBox = event.altKey
      ? nudgeBox(box, 0, 0, dir[0], dir[1], current.image_w, current.image_h)
      : nudgeBox(box, dir[0], dir[1], 0, 0, current.image_w, current.image_h)
    if (nextBox.every((v, i) => v === box[i])) return
    const next = draftBoxes.map((item, i) => (i === index ? nextBox : item))
    commit(next, t(event.altKey ? 'field.markResized' : 'field.markMoved', { n: index + 1 }))
  }

  function onDialogCancel(event: Event) {
    if (saving) {
      event.preventDefault()
      return
    }
    if (!editing) return
    event.preventDefault()
    if (activeDrag) {
      cancelActive()
      return
    }
    if (selected !== null) {
      selected = null
      return
    }
    void requestCancelEdit()
  }

  function keydown(event: KeyboardEvent) {
    if (active === null) return
    if (editing && !saving && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && undoStack.length) {
      event.preventDefault()
      undo()
      return
    }
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (editing && event.key === 'Escape') {
      event.preventDefault()
      if (saving) return
      if (activeDrag) { cancelActive(); return }
      if (selected !== null) {
        selected = null
        frame?.focus({ preventScroll: true })
        return
      }
      void requestCancelEdit()
      return
    }
    const target = event.target as HTMLElement | null
    if (target?.closest('.zoom')) {
      if (editing && marking && target === frame && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault()
        addStarterBox()
        return
      }
      if (!editing && zoom <= 1 && pictures.length > 1) {
        if (event.key === 'ArrowLeft') { event.preventDefault(); step(-1) }
        else if (event.key === 'ArrowRight') { event.preventDefault(); step(1) }
      }
      return
    }
    if (event.key === '+' || event.key === '=') { event.preventDefault(); viewer?.zoomBy(ZOOM_STEP) }
    else if (event.key === '-') { event.preventDefault(); viewer?.zoomBy(1 / ZOOM_STEP) }
    else if (event.key === '0' || event.key === 'Home') { event.preventDefault(); viewer?.reset() }
    else if (!editing && event.key === 'ArrowLeft' && pictures.length > 1) { event.preventDefault(); step(-1) }
    else if (!editing && event.key === 'ArrowRight' && pictures.length > 1) { event.preventDefault(); step(1) }
  }

  const displayed = $derived.by(() => {
    const list = preview ? draftBoxes.map((box, i) => (i === preview!.index ? preview!.box : box)) : draftBoxes
    return draft ? [...list, draft] : list
  })

  const measured = $derived(Boolean(image && current && (ready || image.complete)))
  const pxX = $derived(measured && current ? fitted.width * zoom / current.image_w : 0)
  const pxY = $derived(measured && current ? fitted.height * zoom / current.image_h : 0)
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

  const KNOWN_ERRORS = new Set(['conflict', 'slow', 'paused', 'banned', 'image', 'missing'])
  const errorText = (code: string) => KNOWN_ERRORS.has(code) ? t(`error.${code}`) : t('picture.saveFailed')

  // Light-dismiss fallback for browsers without native <dialog closedby="any"> support (e.g. Safari).
  $effect(() => {
    const node = dialog
    if (!node || typeof HTMLDialogElement === 'undefined' || 'closedBy' in HTMLDialogElement.prototype) return
    const outside = (event: PointerEvent) => {
      const rect = node.getBoundingClientRect()
      return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom
    }
    let pressedOutside = false
    const onDown = (event: PointerEvent) => { pressedOutside = outside(event) }
    const onUp = (event: PointerEvent) => {
      if (pressedOutside && outside(event) && !saving && !(editing && dirty)) {
        if (editing) resetEditState()
        else node.close()
      }
      pressedOutside = false
    }
    node.addEventListener('pointerdown', onDown)
    node.addEventListener('pointerup', onUp)
    return () => {
      node.removeEventListener('pointerdown', onDown)
      node.removeEventListener('pointerup', onUp)
    }
  })
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<dialog
  bind:this={dialog}
  {...({ closedby: editing && dirty ? 'none' : 'any' } as Record<string, string>)}
  aria-labelledby={titleId}
  oncancel={onDialogCancel}
  onclose={closed}
  onkeydown={keydown}
>
  {#if current && active !== null}
    <header class="bar">
      <div class="meta">
        {#if pictures.length > 1 && !editing}
          <div class="nav">
            <button type="button" class="tool icon" aria-label={t('picture.previous')} title={t('picture.previous')} onclick={() => step(-1)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
            </button>
            <span class="counter">{active + 1}/{pictures.length}</span>
            <button type="button" class="tool icon" aria-label={t('picture.next')} title={t('picture.next')} onclick={() => step(1)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
            </button>
          </div>
        {/if}
        <h1 id={titleId} class="caption">{caption}</h1>
      </div>

      <div class="controls">
        <div class="group" role="group" aria-label={t('field.imageZoom')}>
          <button type="button" class="tool icon" aria-label={t('field.imageZoomOut')} title={t('field.imageZoomOut')} disabled={zoom <= 1} onclick={() => viewer?.zoomBy(1 / ZOOM_STEP)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>
          </button>
          <button type="button" class="tool readout" aria-label={t('field.imageZoomFit')} title={t('field.imageZoomFit')} disabled={zoom <= 1} onclick={() => viewer?.reset()}>
            {Math.round(zoom * 100)}%
          </button>
          <button type="button" class="tool icon" aria-label={t('field.imageZoomIn')} title={t('field.imageZoomIn')} disabled={zoom >= maxZoom} onclick={() => viewer?.zoomBy(ZOOM_STEP)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
          </button>
        </div>

        {#if editing}
          {#if confirmDiscard}
            <button
              bind:this={discardBtn}
              type="button"
              class="tool danger"
              aria-describedby={discardMsgId}
              onclick={() => requestCancelEdit(true)}
            >
              {t('picture.discardMarks')}
            </button>
          {/if}
          <button type="button" class="tool" disabled={saving} onclick={() => requestCancelEdit()}>
            {t('form.cancel')}
          </button>
          <button type="button" class="tool primary" disabled={saving || !dirty} onclick={saveEdit}>
            {saving ? t('picture.savingMarks') : t('form.save')}
          </button>
        {:else}
          {#if boxes.length}
            <button type="button" class="tool" title={t('picture.focusMark')} aria-label={t('picture.focusMark')} onclick={jumpToMark}>
              <svg class="mark-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="1.5"/><circle cx="12" cy="12" r="2"/></svg>
              <span class="label">{t('picture.focusMark')}</span>
            </button>
          {/if}

          {#if onsave}
            <button type="button" class="tool" title={t('picture.editMarks')} aria-label={t('picture.editMarks')} onclick={startEdit}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>
              <span class="label">{t('picture.editMarks')}</span>
            </button>
          {/if}

          <a class="tool" href={src} target="_blank" rel="noopener" title={t('picture.openOriginal')} aria-label={t('picture.openOriginal')}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M10 14 20 4M20 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h5"/></svg>
            <span class="label">{t('picture.openOriginal')}</span>
          </a>

          {#if ondownload}
            <button type="button" class="tool" title={t('sighting.evidenceHint')} disabled={Boolean(preparing?.(active!))} onclick={() => ondownload(current, active!)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>
              <span class="label">{t('sighting.evidence')}</span>
            </button>
          {/if}

          <form method="dialog" class="close-form">
            <!-- svelte-ignore a11y_autofocus -->
            <button type="submit" class="tool icon close" aria-label={t('spelling.close')} title={t('spelling.close')} autofocus>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
            </button>
          </form>
        {/if}
      </div>
    </header>

    {#if editing}
      <div class="edit-bar">
        <div class="edit-tools">
          <button type="button" class="tool" aria-pressed={marking} class:on={marking} disabled={saving || draftBoxes.length >= BOXES_MAX} onclick={() => marking = !marking}>
            {t('field.mark')}
          </button>
          {#each draftBoxes as _, index}
            <span class="box-chip" class:selected={selected === index}>
              <button type="button" class="chip-select" aria-pressed={selected === index} disabled={saving} onclick={() => selected = selected === index ? null : index}>{index + 1}</button>
              <button type="button" class="chip-remove" title={t('field.markRemove', { n: index + 1 })} aria-label={t('field.markRemove', { n: index + 1 })} disabled={saving} onclick={() => removeBox(index)}>×</button>
            </span>
          {/each}
          {#if selected !== null && draftBoxes.length < BOXES_MAX}
            <button type="button" class="tool" disabled={saving} onclick={() => duplicateSelected(selected!)}>{t('field.markDuplicate')}</button>
          {/if}
          {#if undoStack.length}
            <button type="button" class="tool" disabled={saving} onclick={undo}>{t('field.markUndo')}</button>
          {/if}
          {#if draftBoxes.length > 1}
            <button type="button" class="tool" disabled={saving} onclick={clearBoxes}>{t('field.markClear')}</button>
          {/if}
        </div>
        <div class="edit-status">
          {#if saveError}
            <span class="status-msg bad" role="alert">{errorText(saveError)}</span>
          {:else}
            <span id={discardMsgId} class="status-msg warn" class:hidden-msg={!confirmDiscard}>
              {t('picture.unsavedMarks')}
            </span>
            {#if !confirmDiscard}
              <span class="status-msg hint">{t('field.markHint')}</span>
            {/if}
          {/if}
        </div>
      </div>
    {/if}

    <div class="stage">
      {#key `${active}:${current.image_key}`}
        <ZoomablePicture
          bind:this={viewer}
          {src}
          alt={caption}
          width={current.image_w}
          height={current.image_h}
          loading="eager"
          fill
          wheelZoom
          hideTools
          marking={editing && marking && !saving}
          disabled={saving}
          bind:image
          bind:frame
          bind:fitted
          bind:zoom
          bind:maxZoom
          bind:pan
          onstart={editing ? down : undefined}
          onmove={editing ? move : undefined}
          onend={editing ? up : undefined}
          onload={() => ready = true}
        >
          {#snippet overlay()}
            {#if editing}
              {#if displayed.length}
                <svg class="scrim" viewBox="0 0 {current.image_w} {current.image_h}" preserveAspectRatio="none" aria-hidden="true">
                  <mask id={maskId}>
                    <rect width={current.image_w} height={current.image_h} fill="#fff" />
                    {#each displayed as box}<rect x={box[0]} y={box[1]} width={box[2]} height={box[3]} fill="#000" />{/each}
                  </mask>
                  <rect width={current.image_w} height={current.image_h} mask="url(#{maskId})" />
                </svg>
              {/if}
              {#each displayed as box, index}
                {@const isDraft = Boolean(draft && index === displayed.length - 1)}
                {@const isSelected = !isDraft && selected === index}
                {@const isMoving = !isDraft && activeDrag?.mode === 'edit' && activeDrag.index === index && activeDrag.handle === 'move'}
                {@const space = room(box)}
                {@const numbered = draftBoxes.length > 1 || Boolean(draft)}
                {#if isDraft || saving}
                  <div class="box" class:draft={isDraft} style:left="{box[0] / current.image_w * 100}%" style:top="{box[1] / current.image_h * 100}%" style:width="{box[2] / current.image_w * 100}%" style:height="{box[3] / current.image_h * 100}%">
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
                    style:left="{box[0] / current.image_w * 100}%"
                    style:top="{box[1] / current.image_h * 100}%"
                    style:width="{box[2] / current.image_w * 100}%"
                    style:height="{box[3] / current.image_h * 100}%"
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
            {:else}
              {#each boxes as box}<span class="mark" style:left="{box[0] / current.image_w * 100}%" style:top="{box[1] / current.image_h * 100}%" style:width="{box[2] / current.image_w * 100}%" style:height="{box[3] / current.image_h * 100}%"></span>{/each}
            {/if}
          {/snippet}
        </ZoomablePicture>
      {/key}
      <span class="sr-only" aria-live="polite">{announcement}</span>
    </div>
  {/if}
</dialog>

<style>
  dialog:modal {
    overscroll-behavior: contain;
  }
  dialog::backdrop {
    overflow: hidden;
    overscroll-behavior: contain;
  }
  dialog[open] {
    display: flex;
    flex-direction: column;
    width: calc(100vw - 24px);
    max-width: none;
    height: calc(100vh - 24px);
    max-height: none;
    margin: auto;
    padding: 0;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
    color: var(--ink);
  }
  @supports (height: 1dvh) {
    dialog[open] { height: calc(100dvh - 24px) }
  }
  .bar {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    min-height: 48px;
    padding: 6px 10px;
    border-bottom: 1px solid var(--line);
    background: var(--surface);
  }
  .meta { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1 }
  .nav { display: inline-flex; align-items: center; gap: 2px; flex: none }
  .counter { min-width: 3ch; text-align: center; font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums }
  .caption {
    margin: 0;
    min-width: 0;
    font-size: 13.5px;
    font-weight: 500;
    line-height: 1.3;
    color: var(--ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .controls { display: flex; align-items: center; gap: 6px; flex: none }
  .group {
    display: inline-flex;
    align-items: center;
    gap: 1px;
    padding: 2px;
    border: 1px solid var(--line);
    border-radius: 7px;
    background: var(--surface-sunken);
  }
  .tool {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: 34px;
    padding: 4px 10px;
    border: 1px solid var(--line);
    border-radius: 7px;
    background: var(--surface);
    color: var(--ink);
    font-size: 12.5px;
    line-height: 1;
    cursor: pointer;
    white-space: nowrap;
  }
  .tool:hover:not(:disabled) { border-color: var(--line-strong); background: var(--surface-sunken) }
  .tool:disabled { opacity: .4; cursor: default }
  .tool.icon { min-width: 34px; padding: 4px }
  .tool.on { border-color: var(--accent); color: var(--accent); background: var(--accent-light) }
  .tool.primary { border-color: var(--accent); background: var(--accent); color: #fff; font-weight: 600 }
  .tool.primary:hover:not(:disabled) { filter: brightness(1.06); background: var(--accent); border-color: var(--accent) }
  .tool.danger { border-color: var(--wrong); color: var(--wrong) }
  .tool.danger:hover:not(:disabled) { background: color-mix(in srgb, var(--wrong) 10%, transparent); border-color: var(--wrong) }
  .group .tool { min-height: 28px; min-width: 28px; padding: 2px 6px; border: 0; border-radius: 5px; background: transparent }
  .group .tool:hover:not(:disabled) { background: var(--surface) }
  .group .readout { min-width: 48px; font-variant-numeric: tabular-nums; font-size: 12.5px }
  .tool svg { width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round }
  .tool .mark-icon { color: var(--mark) }
  .close-form { display: contents }

  .edit-bar {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    padding: 6px 10px;
    border-bottom: 1px solid var(--line);
    background: var(--surface-sunken);
  }
  .edit-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 6px }
  .edit-status { position: relative; min-height: 20px; display: flex; align-items: center; font-size: 12.5px }
  .status-msg { line-height: 1.35 }
  .status-msg.hint { color: var(--muted) }
  .status-msg.bad, .status-msg.warn { color: var(--wrong); font-weight: 500 }
  .status-msg.hidden-msg { visibility: hidden; position: absolute; pointer-events: none }

  .box-chip { display: inline-flex; align-items: stretch; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; background: var(--surface) }
  .box-chip.selected { border-color: var(--accent); background: var(--accent-light) }
  .chip-select, .chip-remove { border: 0; background: none; color: inherit; font: inherit; font-size: 12.5px; line-height: 1.2; padding: 6px 9px; cursor: pointer }
  .box-chip.selected .chip-select, .box-chip.selected .chip-remove { color: var(--accent); font-weight: 600 }
  .chip-remove { padding-inline: 7px; border-inline-start: 1px solid var(--line); color: var(--muted) }
  .box-chip.selected .chip-remove { border-inline-start-color: color-mix(in srgb, var(--accent) 30%, transparent) }
  .chip-select:hover:not(:disabled), .chip-remove:hover:not(:disabled) { background: var(--surface-sunken) }

  .stage {
    flex: 1;
    min-height: 0;
    width: 100%;
    position: relative;
    background: var(--surface-sunken);
    overflow: hidden;
  }
  .mark { position: absolute; border: calc(2px * var(--inv, 1)) solid var(--mark); pointer-events: none }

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

  @media (max-width: 900px) {
    .tool .label { display: none }
    .tool:not(.primary):not(.danger) { min-width: 34px; padding: 4px 8px }
  }
  @media (max-width: 600px) {
    dialog[open] { width: 100vw; height: 100vh; border: 0; border-radius: 0 }
    @supports (height: 1dvh) { dialog[open] { height: 100dvh } }
    .bar { padding: 6px 8px; gap: 6px }
    .caption { display: none }
    .controls { gap: 4px }
    .edit-bar { padding: 6px 8px }
  }
</style>

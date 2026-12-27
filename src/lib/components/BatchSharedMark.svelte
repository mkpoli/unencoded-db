<script lang="ts">
  // Per-character crop mark on the batch form's shared evidence image. Sends `row_shared_box`
  // and `row_shared_thumb` aligned with the row index, without re-uploading the full image.
  import { thumbnail, type Box } from '$lib/picture'
  import { t } from '$lib/t'
  import MarkStage from './MarkStage.svelte'

  let { src, width, height, getBitmap, onready }: {
    src: string
    width: number
    height: number
    getBitmap: () => Promise<ImageBitmap>
    onready?: (busy: boolean) => void
  } = $props()

  let boxes = $state<Box[]>([])
  let marking = $state(false)
  let thumbInput = $state<HTMLInputElement>()
  let pending = 0
  let working = false
  let bad = $state(false)

  function setWorking(next: boolean) {
    if (working === next) return
    working = next
    onready?.(next)
  }

  // Clear drawn boxes when the underlying shared image changes.
  let lastSrc = ''
  $effect(() => {
    if (src !== lastSrc) {
      lastSrc = src
      pending++
      setWorking(false)
      boxes = []
      if (thumbInput) thumbInput.files = new DataTransfer().files
    }
  })

  async function refreshThumb(marks: Box[]) {
    const turn = ++pending
    if (!marks.length) {
      setWorking(false)
      if (thumbInput) thumbInput.files = new DataTransfer().files
      return
    }
    setWorking(true)
    bad = false
    try {
      const file = await thumbnail(await getBitmap(), marks[0])
      if (turn !== pending || !thumbInput) return
      const transfer = new DataTransfer()
      transfer.items.add(file)
      thumbInput.files = transfer.files
    } catch {
      if (turn === pending) bad = true
    } finally {
      if (turn === pending) setWorking(false)
    }
  }
</script>

<div class="shared-mark">
  <input type="hidden" name="row_shared_box" value={boxes.length ? JSON.stringify(boxes) : ''} />
  <input bind:this={thumbInput} type="file" name="row_shared_thumb" hidden />
  <MarkStage {src} {width} {height} bind:boxes bind:marking onchange={refreshThumb} />
  {#if bad}<p class="notice bad small">{t('field.imageBad')}</p>{/if}
</div>

<style>
  .shared-mark { display: flex; flex-direction: column; gap: 8px; min-width: 0 }
  .shared-mark :global(.stage-wrap) { --picture-height: 44vh }
  @supports (height: 1dvh) { .shared-mark :global(.stage-wrap) { --picture-height: 44dvh } }
</style>

<script lang="ts">
  import { tick, untrack } from 'svelte'
  import EvidenceRule from '$lib/components/EvidenceRule.svelte'
  import Seo from '$lib/components/Seo.svelte'
  import BatchSharedMark from '$lib/components/BatchSharedMark.svelte'
  import PicturePicker from '$lib/components/PicturePicker.svelte'
  import SightingFields from '$lib/components/SightingFields.svelte'
  import WarningNotice from '$lib/components/WarningNotice.svelte'
  import SubmitBar from '$lib/components/SubmitBar.svelte'
  import TagFields from '$lib/components/TagFields.svelte'
  import { drawPdfPage, isPdf } from '$lib/pdf'
  import { prepare, thumbnail, type Prepared } from '$lib/picture'
  import { CLAIM_LIMITS } from '$lib/claims'
  import { RELATION_KINDS } from '$lib/related'
  import { SELF_MADE_TAG } from '$lib/scripts'
  import { DEFAULT_SCRIPT_TAG } from '$lib/tags'
  import { BATCH_ROWS_MAX, MEDIA_MAX } from '$lib/limits'
  import { overweight } from '$lib/weigh'
  import { href, media, t } from '$lib/t'

  let { data, form } = $props()
  const seed = $derived(data.seed)
  const values = $derived(form?.values ?? seed?.values ?? data.sourceSeed?.values)
  let busy = $state(0), found = $state(false)
  let next = 0
  // Typed rows come back with a rejected batch; uploaded pictures are chosen again.
  const makeRow = (ids = '', record = '', note = '', related = '', relationship = 'uncertain') => ({ key: next++, ids, record, note, related, relationship, existing: Boolean(record) })
  const typed = untrack(() => form?.values?.rows ?? [])
  let rows = $state(typed.length ? typed.map(item => makeRow(item.ids, item.record ?? '', item.note, item.related, item.relationship)) : [makeRow(), makeRow(), makeRow()])

  // Shared evidence image: either uploaded once or kept from the seed sighting.
  let sharedInput = $state<HTMLInputElement>()
  let sharedThumbInput = $state<HTMLInputElement>()
  let sharedPicture = $state<Prepared | null>(null)
  let sharedPreviewUrl = $state<string | null>(null)
  let sharedPdf = $state<{ file: Blob; pages: number; page: number } | null>(null)
  let sharedBusy = $state(false)
  let sharedTurn = 0
  let sharedBad = $state<'field.imageBad' | 'field.pdfTooLarge' | null>(null)
  let sharedOver = $state(false)
  let seededMedia = $state(untrack(() => seed?.media[0] ?? null))
  let seededBitmap: Promise<ImageBitmap> | null = null

  const activeShared = $derived(
    sharedPicture && sharedPreviewUrl
      ? { src: sharedPreviewUrl, width: sharedPicture.width, height: sharedPicture.height, seededKey: null as string | null }
      : seededMedia
        ? { src: media(seededMedia.image_key), width: seededMedia.image_w, height: seededMedia.image_h, seededKey: seededMedia.image_key }
        : null,
  )

  function setFiles(target: HTMLInputElement | undefined, file: File | null) {
    if (!target) return
    const transfer = new DataTransfer()
    if (file) transfer.items.add(file)
    target.files = transfer.files
  }

  async function takeShared(source: Blob | null | undefined, page = 1) {
    if (!source) return
    const turn = ++sharedTurn
    sharedBad = null
    sharedBusy = true
    try {
      let sheet: typeof sharedPdf = null, image = source
      if (await isPdf(source)) {
        const drawn = await drawPdfPage(source, page)
        sheet = { file: source, pages: drawn.pages, page }
        image = drawn.image
      }
      const prepared = await prepare(image, sheet !== null)
      const thumb = await thumbnail(prepared.bitmap, null)
      if (turn !== sharedTurn) return
      sharedPicture = prepared
      sharedPdf = sheet
      seededMedia = null
      seededBitmap = null
      setFiles(sharedInput, prepared.file)
      if (sharedPreviewUrl) URL.revokeObjectURL(sharedPreviewUrl)
      sharedPreviewUrl = URL.createObjectURL(prepared.file)
      setFiles(sharedThumbInput, thumb)
    } catch (error) {
      if (turn !== sharedTurn) return
      sharedBad = error instanceof Error && error.message === 'large' ? 'field.pdfTooLarge' : 'field.imageBad'
      clearShared()
    } finally {
      if (turn === sharedTurn) sharedBusy = false
    }
  }

  function clearShared() {
    sharedTurn++
    sharedBusy = false
    sharedPicture = null
    sharedPdf = null
    seededMedia = null
    seededBitmap = null
    setFiles(sharedInput, null)
    setFiles(sharedThumbInput, null)
    if (sharedPreviewUrl) URL.revokeObjectURL(sharedPreviewUrl)
    sharedPreviewUrl = null
  }

  function getSharedBitmap(): Promise<ImageBitmap> {
    if (sharedPicture) return Promise.resolve(sharedPicture.bitmap)
    if (seededMedia) {
      const key = seededMedia.image_key
      seededBitmap ??= fetch(media(key)).then(r => r.blob()).then(blob => createImageBitmap(blob))
      return seededBitmap
    }
    return Promise.reject(new Error('No shared image'))
  }

  async function turnSharedPdf(field: HTMLInputElement) {
    if (!sharedPdf) return
    const page = Number.parseInt(field.value, 10)
    if (!Number.isInteger(page) || page < 1 || page > sharedPdf.pages) {
      field.value = String(sharedPdf.page)
      return
    }
    if (page !== sharedPdf.page) await takeShared(sharedPdf.file, page)
  }

  function onPaste(event: ClipboardEvent) {
    if (event.defaultPrevented || activeShared) return
    const file = [...(event.clipboardData?.files ?? [])].find(item => item.type.startsWith('image/') || item.type === 'application/pdf')
    if (!file) return
    event.preventDefault()
    void takeShared(file)
  }

  let heavy = $state(false)
  let notice = $state<HTMLElement>()
  async function weigh(event: SubmitEvent) {
    heavy = overweight(event.currentTarget as HTMLFormElement)
    if (!heavy) return
    event.preventDefault()
    await tick()
    notice?.scrollIntoView({ block: 'center' })
  }

  const partial = $derived(form && 'partial' in form ? form.partial : null)
  const warning = $derived((form && 'warning' in form ? form.warning : null) ?? data.warning)
  const message = $derived(
    heavy
      ? t('error.tooLarge')
      : form?.error
        ? `${form.row ? `${t('batch.row', { n: form.row })} · ` : ''}${t(`error.${form.error}`, { most: MEDIA_MAX, max: BATCH_ROWS_MAX, n: form.row ?? 0 })}`
        : null,
  )
</script>

<svelte:window onpaste={onPaste} />
<Seo title={t('batch.title')} />
<div class="page narrow stack">
  <div class="stack heading"><h1>{t('batch.title')}</h1><p class="muted">{t('batch.intro')}</p><EvidenceRule /></div>
  {#if message}<p class="notice bad" role="alert" bind:this={notice}>{message}</p>{/if}
  {#if partial}
    <div class="notice bad stack" role="alert" bind:this={notice}>
      <p>{t('batch.partialSaved', { n: partial.saved.length })} {#each partial.saved as item, i (item.id)}{#if i > 0}{', '}{/if}<a class="text-link" href={href(`/${item.code}`)}>{item.code}</a>{/each}</p>
      <p>{t('batch.partialFailed')}</p>
      <ul>
        {#each partial.failed as item (`${item.row}:${item.error}`)}
          <li>{t('batch.row', { n: item.row })} · {t(`error.${item.error}`, { most: MEDIA_MAX, max: BATCH_ROWS_MAX, n: item.row })}</li>
        {/each}
      </ul>
    </div>
  {/if}
  <form class="stack" method="POST" enctype="multipart/form-data" onsubmit={weigh}>
    {#if warning}<WarningNotice {warning} />{/if}
    {#if seed}<input type="hidden" name="seed" value={seed.id} />{/if}
    <section class="panel stack">
      <div class="field">
        <label for="shared-image">{t('batch.sharedImage')}</label>
        <input bind:this={sharedInput} id="shared-image" class="visually-hidden" type="file" name="shared_image" accept="image/*,application/pdf" onchange={event => takeShared(event.currentTarget.files?.[0])} />
        <input bind:this={sharedThumbInput} type="file" name="shared_thumb" hidden />
        {#if activeShared?.seededKey}<input type="hidden" name="seed_media_key" value={activeShared.seededKey} />{/if}
        {#if activeShared}
          <div class="shared-preview">
            <img src={activeShared.src} alt="" width={activeShared.width} height={activeShared.height} />
            <div class="row">
              <button type="button" class="button" onclick={() => sharedInput?.click()}>{t('field.imageReplace')}</button>
              <button type="button" class="button" onclick={clearShared}>{t('field.imageRemove')}</button>
              {#if sharedPdf && sharedPdf.pages > 1}
                <label class="pages">{t('field.pdfPages')}
                  <input type="text" inputmode="numeric" size="4" autocomplete="off" value={sharedPdf.page} disabled={sharedBusy} onchange={event => turnSharedPdf(event.currentTarget)} onkeydown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur() } }} />
                  <span>/ {sharedPdf.pages}</span>
                </label>
              {/if}
            </div>
          </div>
        {:else}
          <label class="drop" class:over={sharedOver} for="shared-image" ondragover={event => { event.preventDefault(); sharedOver = true }} ondragleave={() => sharedOver = false} ondrop={event => { event.preventDefault(); sharedOver = false; takeShared(event.dataTransfer?.files?.[0]) }}>
            <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M4 7.5A1.5 1.5 0 0 1 5.5 6H8l1.5-2h5L16 6h2.5A1.5 1.5 0 0 1 20 7.5v10a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="12.5" r="3.5"/></svg>
            <span>{sharedBusy ? t('field.imageWorking') : t('batch.sharedImageDrop')}</span>
          </label>
        {/if}
        {#if sharedBad}<p class="notice bad small">{t(sharedBad)}</p>{/if}
      </div>
      <div class="field"><label for="import-name">{t('field.importName')}</label><input id="import-name" class="input" name="import_name" value={values && 'import_name' in values ? values.import_name : ''} maxlength="200" /></div>
      <SightingFields {values} made={form?.values?.tags?.includes(SELF_MADE_TAG) ?? false} onready={working => found = working} />
    </section>
    <details class="panel filing">
      <summary class="section-title">{t('field.filing')}</summary>
      <div class="filed"><TagFields tags={data.tags} groups={data.groups} selected={form?.values?.tags ?? [DEFAULT_SCRIPT_TAG]} collections={form?.values?.collections ?? []} /></div>
    </details>
    <section class="stack"><h2>{t('batch.rows')}</h2>
      {#each rows as item, index (item.key)}
        <fieldset class="panel stack">
          <legend>{t('batch.row', { n: index + 1 })}</legend>
          <div class="row mode-row">
            <label class="mode"><input type="radio" name="row_mode_{item.key}" checked={!item.existing} onchange={() => { item.existing = false; item.record = '' }} /> {t('batch.newRecord')}</label>
            <label class="mode"><input type="radio" name="row_mode_{item.key}" checked={item.existing} onchange={() => { item.existing = true; item.ids = ''; item.related = '' }} /> {t('batch.existingRecord')}</label>
          </div>
          {#if item.existing}
            <input type="hidden" name="ids" value="" />
            <input type="hidden" name="row_related_character" value="" />
            <input type="hidden" name="row_related_relationship" value="uncertain" />
            <div class="field"><label for="record-{item.key}">{t('batch.recordCode')}</label><input id="record-{item.key}" class="input" name="row_record" bind:value={item.record} maxlength="200" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" placeholder="R+14D1" /></div>
          {:else}
            <input type="hidden" name="row_record" value="" />
            <div class="field"><label for="ids-{item.key}">{t('field.ids')}</label><input id="ids-{item.key}" class="input ids" name="ids" bind:value={item.ids} maxlength="200" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" placeholder="⿰亻⿱七木" /></div>
            <div class="grid-2">
              <div class="field"><label for="related-{item.key}">{t('field.relatedCharacter')}</label><input id="related-{item.key}" class="input character" name="row_related_character" bind:value={item.related} maxlength={CLAIM_LIMITS.relation.length} autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" /></div>
              <div class="field"><label for="relationship-{item.key}">{t('field.relatedRelationship')}</label><select id="relationship-{item.key}" class="input" name="row_related_relationship" bind:value={item.relationship}>{#each RELATION_KINDS as kind}<option value={kind}>{t(`relationship.${kind}`)}</option>{/each}</select></div>
            </div>
          {/if}
          <div class="field"><label for="note-{item.key}">{t('field.note')}</label><input id="note-{item.key}" class="input" name="row_note" bind:value={item.note} maxlength="5000" /></div>
          {#if activeShared}
            <BatchSharedMark src={activeShared.src} width={activeShared.width} height={activeShared.height} getBitmap={getSharedBitmap} onready={working => busy += working ? 1 : -1} />
          {:else}
            <PicturePicker label="{t('field.image')} {index + 1}" onready={working => busy += working ? 1 : -1} />
          {/if}
          {#if rows.length > 1}<div><button type="button" class="button" onclick={() => rows.splice(index, 1)}>{t('batch.remove')}</button></div>{/if}
        </fieldset>
      {/each}
      {#if rows.length < BATCH_ROWS_MAX}<div><button type="button" class="button" onclick={() => rows.push(makeRow())}>{t('batch.add')}</button></div>{/if}
    </section>
    <SubmitBar busy={busy > 0 || sharedBusy || found} label={t('batch.save')} cancel={href()} initialDirty={Boolean(form?.error || form?.values)} sticky />
  </form>
</div>
<style>
  .heading { gap:8px } .panel { padding:20px; border:1px solid var(--line); border-radius:10px; background:var(--surface); min-width:0; margin:0 }
  .character { font-size:18px; line-height:1.2 }
  .grid-2 .input { block-size:max(44px, var(--target-size)) }
  .filing summary { cursor:pointer } .filed { margin-top:14px }
  legend { padding:0 6px; font-weight:600 }
  .visually-hidden { position:absolute; clip-path:inset(50%); overflow:hidden; width:1px; height:1px; margin:-1px; padding:0; border:0; white-space:nowrap }
  .drop { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; min-height:120px; padding:18px; border:1.5px dashed var(--line-strong); border-radius:10px; background:var(--surface); color:var(--muted); text-align:center; cursor:pointer }
  .drop:hover, .drop.over { border-color:var(--accent); color:var(--ink); background:var(--accent-light) }
  .visually-hidden:focus-visible ~ .drop { outline:3px solid var(--focus-ring); outline-offset:2px }
  .shared-preview { display:flex; flex-direction:column; gap:10px; padding:10px; border-radius:10px; background:var(--surface-sunken) }
  .shared-preview img { max-width:100%; max-height:220px; width:auto; height:auto; object-fit:contain; align-self:center; border-radius:6px }
  .pages { display:flex; align-items:center; gap:6px; font-size:0.9rem; color:var(--muted) }
  .pages input { width:auto }
  .mode-row { gap:14px }
  .mode { display:inline-flex; align-items:center; gap:6px; font-size:0.9rem; cursor:pointer }
  .mode input { accent-color:var(--accent) }
  @media(max-width:700px) { .panel { padding:16px } }
</style>

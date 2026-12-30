<script lang="ts">
  import WarningNotice from '$lib/components/WarningNotice.svelte'
  import Seo from '$lib/components/Seo.svelte'
  import EvidenceRule from '$lib/components/EvidenceRule.svelte'
  import PictureList from '$lib/components/PictureList.svelte'
  import SightingFields from '$lib/components/SightingFields.svelte'
  import CharacterFields from '$lib/components/CharacterFields.svelte'
  import CompositionField from '$lib/components/CompositionField.svelte'
  import IdentityFields from '$lib/components/IdentityFields.svelte'
  import SenseFields from '$lib/components/SenseFields.svelte'
  import RelationFields from '$lib/components/RelationFields.svelte'
  import { createSenseDraft } from '$lib/sense-draft.svelte'
  import TagFields from '$lib/components/TagFields.svelte'
  import { DEFAULT_SCRIPT_TAG, localized } from '$lib/tags'
  import SubmitBar from '$lib/components/SubmitBar.svelte'
  import { compositionOf, newClaim, primaryLayoutOf, valuesOf } from '$lib/claims'
  import { ADD_SIGHTINGS_MAX, MEDIA_MAX } from '$lib/limits'
  import { overweight } from '$lib/weigh'
  import { SELF_MADE_TAG, SIGHTING_START } from '$lib/scripts'
  import { loadSeedPictures } from '$lib/seed-pictures'
  import { href, locale, media, t } from '$lib/t'
  import type { Fill } from '$lib/encoded'
  import type { SightingFields as SightingValues } from '$lib/server/entries'
  import { onMount, tick, untrack } from 'svelte'
  let { form, data } = $props()
  let filled = $state<Fill | null>(null)
  const values = $derived(form?.values)
  const scriptOptions = $derived(localized(data.tags, locale()).filter(tag => tag.type === 'script' && tag.name !== 'han').map(tag => ({ name: tag.name, label: tag.label })))

  // The sightings of the form, the first of which stays. A rejected form brings back what was typed in
  // each; pictures are chosen again.
  let next = 0
  const sighting = (seen: Partial<SightingValues> = {}) => ({ key: next++, seen })
  const typed = untrack(() => form?.values.sightings ?? [])
  let sightings = $state(typed.length ? typed.map(sighting) : [sighting(untrack(() => form ? {} : data.seed?.values ?? data.atlasPrefill?.sighting ?? {}))])
  const lists: Record<number, PictureList | null> = {}
  const sections: Record<number, HTMLElement | null> = {}
  const fieldRefs: Record<number, SightingFields | null> = {}
  let preparing = $state<Record<number, boolean>>({}), found = $state<Record<number, boolean>>({})
  let seeding = $state(false)
  const busy = $derived(seeding || sightings.some(item => preparing[item.key] || found[item.key]))
  let sightingSources = $state<Record<number, number | null>>({})
  let sightingDates = $state<Record<number, { report_date: string | null; original_date: string | null }>>({})
  const activeSourceIds = $derived([...new Set(sightings.map(item => sightingSources[item.key]).filter((id): id is number => id != null))])
  let sourceTags = $state<string[]>([])
  $effect(() => {
    const ids = activeSourceIds
    if (!ids.length) { sourceTags = []; return }
    const params = new URLSearchParams()
    for (const id of ids) params.append('source', String(id))
    const controller = new AbortController()
    fetch('/api/sources/tags?' + params, { signal: controller.signal })
      .then(response => response.ok ? response.json() as Promise<{ tags?: string[] }> : null)
      .then(payload => { if (!controller.signal.aborted) sourceTags = payload?.tags ?? [] })
      .catch(() => { if (!controller.signal.aborted) sourceTags = [] })
    return () => controller.abort()
  })
  // A claim names a sighting of this form by its place on the page, which changes when one is removed.
  const evidence = $derived(sightings.map((item, index) => ({ token: String(item.key), value: String(index + 1), label: t('add.sighting', { n: index + 1 }) })))

  async function add() {
    const added = sighting()
    sightings.push(added)
    await tick()
    sections[added.key]?.focus()
  }
  async function remove(key: number) {
    const at = sightings.findIndex(item => item.key === key)
    if (at < 0) return
    const removedPlace = at + 1
    sightings.splice(at, 1)
    delete sightingSources[key]
    delete sightingDates[key]
    delete fieldRefs[key]
    for (const other of sightings) {
      fieldRefs[other.key]?.remapDraftCites(place => place === removedPlace ? null : place > removedPlace ? place - 1 : place)
    }
    await tick()
    sections[sightings[Math.max(0, at - 1)].key]?.focus()
  }

  // The pictures of the sighting the form starts from, fetched so that a new box can be drawn on each.
  onMount(() => {
    if (form) return
    const urls = data.seed?.pictures.length
      ? data.seed.pictures.map(media)
      : data.atlasPrefill?.pictures ?? []
    if (!urls.length) return
    return loadSeedPictures(urls, blob => lists[sightings[0].key]?.add(blob), working => seeding = working)
  })
  const initialClaims = untrack(() => {
    if (form) return form.values.claims ?? []
    const pre = data.atlasPrefill
    if (!pre) return []
    const list = []
    if (pre.ids) list.push(newClaim('ids', pre.ids))
    if (pre.grapheme) list.push(newClaim('relation', pre.grapheme, { relationship: 'variant' }))
    return list
  })
  const claims = $derived(values?.claims ?? initialClaims)
  const descriptions = untrack(() => valuesOf(form ? (form.values.claims ?? []) : initialClaims, 'ids'))
  const layout = untrack(() => primaryLayoutOf(form?.values.claims ?? []))
  let primary = $state(descriptions[0] ?? '')
  const composition = $derived.by(() => { const found = compositionOf(claims); return found ? JSON.stringify(found) : '' })
  const senses = createSenseDraft({ claims: untrack(() => claims), evidence: untrack(() => evidence) })
  onMount(() => senses.start())
  $effect(() => {
    if (filled) senses.applyFill(filled)
  })

  // A form heavier than the server takes is stopped here, where what was typed is still on the page.
  let heavy = $state(false)
  let notice = $state<HTMLElement>()
  let formEl = $state<HTMLFormElement>()
  async function weigh(event: SubmitEvent) {
    invalidRevealed = false
    heavy = overweight(event.currentTarget as HTMLFormElement)
    if (!heavy) return
    event.preventDefault()
    await tick()
    notice?.scrollIntoView({ block: 'center' })
  }
  // The warning to confirm: the one that came back with the form, or the one open when the page was read.
  const warning = $derived(form?.warning ?? data.warning)
  const message = $derived(heavy ? t('error.tooLarge') : form?.error ? `${form.sighting ? `${t('add.sighting', { n: form.sighting })} · ` : ''}${t(`error.${form.error}`, { max: ADD_SIGHTINGS_MAX, most: MEDIA_MAX })}` : null)

  // A field the browser rejects, or one the server names, is marked and brought into view. The server
  // error arrives with the rejected form, so the page opens the line and section that holds the field.
  let invalidRevealed = false
  // These notes say what to change, so they stay in view above the marked fields.
  const NOTED = new Set(['compositionLink', 'ownLink'])
  const FIELD_SELECTORS: Record<string, string[]> = {
    ids: ['.descriptions input:not([type="hidden"])'],
    strokes: ['input[name="strokes"]'],
    readings: ['input[name="reading_doculect"]', 'input[name="reading"]', 'textarea[name="meaning"]'],
    encodings: ['input[name="encoding_charset"]', 'input[name="encoding_code"]', 'select[name="encoding_charset"]'],
    documents: ['input[name="document_number"]', 'input[name="document_page"]', 'input[name="document_url"]'],
    relatedCharacters: ['input[name="related_character"][required]'],
    ivd: ['input[name="ivd_sequence"]', 'select[name="ivd_status"]'],
    creators: ['input[name="creator"]'],
    tags: ['input[name="tags"]'],
    tag: ['input[name="tag_new"]', 'input[name="tags"]'],
  }

  function errorField(error: string, sighting: number): { target: HTMLElement; marks: HTMLElement[] } | null {
    const scope = sighting ? formEl?.querySelectorAll<HTMLElement>('[data-sighting]')[sighting - 1] ?? null : formEl
    const inSighting = (selector: string) => scope?.querySelector<HTMLElement>(selector) ?? null
    if (error === 'place') {
      const place = inSighting('input[name="place"]')
      return place ? { target: place, marks: [place] } : null
    }
    if (error === 'evidence' || NOTED.has(error)) {
      const url = inSighting('input[name="url"]'), pictures = inSighting('[data-pictures]')
      const target = url ?? pictures
      return target ? { target, marks: [url, pictures].filter((item): item is HTMLElement => Boolean(item)) } : null
    }
    if (error === 'image') {
      const pictures = inSighting('[data-pictures]')
      if (!pictures) return null
      const files = [...pictures.querySelectorAll<HTMLInputElement>('input[type="file"]')]
      return { target: files[0] ?? pictures, marks: [pictures, ...files] }
    }
    if (error === 'selfMade') {
      const box = inSighting('input[name="self_made"]'), marks = ['reaction_by', 'reaction_where', 'url'].map(name => inSighting(`input[name="${name}"]`)).filter((item): item is HTMLInputElement => item instanceof HTMLInputElement && !item.value.trim())
      const target = marks[0] ?? box
      return target ? { target, marks } : null
    }
    if (error === 'viaSource' || error === 'viaImage') {
      const field = inSighting(`input[name="${error === 'viaSource' ? 'via_author' : 'via_image'}"]`)
      return field ? { target: field, marks: [field] } : null
    }
    if (error === 'ivd' && formEl) {
      const sequence = formEl.querySelector<HTMLElement>('input[name="ivd_sequence"]')
      const status = formEl.querySelector<HTMLElement>('select[name="ivd_status"]')
      if (sequence) return { target: sequence, marks: [sequence, status].filter((item): item is HTMLElement => Boolean(item)) }
    }
    if (error === 'ids' && formEl) {
      const descriptions = formEl.querySelector<HTMLElement>('.descriptions')
      const field = descriptions?.querySelector<HTMLElement>('input:not([type="hidden"])')
      if (descriptions && field) return { target: field, marks: [descriptions] }
    }
    const selectors = FIELD_SELECTORS[error]
    if (!formEl || !selectors) return null
    for (const selector of selectors) {
      const marks = [...formEl.querySelectorAll<HTMLElement>(selector)]
      if (marks.length) return { target: marks[0], marks }
    }
    return null
  }

  async function reveal(target: HTMLElement) {
    for (let node: Element | null = target; node; node = node.parentElement) {
      if (node instanceof HTMLDetailsElement) node.open = true
    }
    await tick()
    target.scrollIntoView({ block: 'center' })
    if (target.matches('[data-pictures]')) {
      target.querySelector<HTMLInputElement>('input[type="file"]')?.focus({ preventScroll: true })
      return
    }
    const control = target.matches('input:not([type=hidden]), select, textarea')
      ? target
      : target.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea')
    control?.focus({ preventScroll: true })
  }

  function invalid(event: Event) {
    const control = event.target
    if (!(control instanceof HTMLElement)) return
    control.setAttribute('aria-invalid', 'true')
    control.closest('[data-pictures]')?.setAttribute('aria-invalid', 'true')
    if (invalidRevealed) return
    invalidRevealed = true
    void reveal(control)
  }

  function clearInvalid(event: Event) {
    const control = event.target
    if (!(control instanceof HTMLElement)) return
    if (control.closest('.descriptions')) formEl?.querySelector('.descriptions')?.removeAttribute('aria-invalid')
    else control.removeAttribute('aria-invalid')
    control.closest('[data-pictures]')?.removeAttribute('aria-invalid')
    // The choice and its sequence are one answer, and so are a code and its set.
    if (control.matches('[name="ivd_status"], [name="ivd_sequence"]')) formEl?.querySelectorAll('[name="ivd_status"], [name="ivd_sequence"]').forEach(item => item.removeAttribute('aria-invalid'))
    if (control.matches('[name="encoding_charset"], [name="encoding_code"]')) formEl?.querySelectorAll('[name="encoding_charset"], [name="encoding_code"]').forEach(item => item.removeAttribute('aria-invalid'))
    if (control.matches('[name="document_number"], [name="document_page"], [name="document_url"]')) formEl?.querySelectorAll('[name="document_number"], [name="document_page"], [name="document_url"]').forEach(item => item.removeAttribute('aria-invalid'))
    // A link or a picture answers the evidence rule for the whole sighting.
    const section = control.closest('[data-sighting]')
    if (section) {
      const url = section.querySelector<HTMLInputElement>('input[name="url"]')
      const via = [...section.querySelectorAll<HTMLInputElement>('input[name="via_url"]')].some(input => input.value.trim())
      const image = section.querySelector<HTMLInputElement>('input[name="image"]')
      if (url?.value.trim() || via || image?.files?.length) {
        url?.removeAttribute('aria-invalid')
        section.querySelector('[data-pictures]')?.removeAttribute('aria-invalid')
      }
    }
    invalidRevealed = false
  }

  async function showError(error: string, sighting: number) {
    await tick()
    const found = errorField(error, sighting)
    for (const mark of found?.marks ?? []) mark.setAttribute('aria-invalid', 'true')
    if (found && !NOTED.has(error)) await reveal(found.target)
    else notice?.focus()
  }

  // A rejected form comes back with the error it named; open the field it belongs to once.
  let reported = ''
  $effect(() => {
    const root = formEl, error = form?.error
    if (!root) return
    if (!error) { reported = ''; return }
    const key = `${error}:${form.sighting ?? 0}`
    if (reported === key) return
    reported = key
    void showError(error, form.sighting ?? 0)
  })
</script>

<Seo title={t('add.title')} />
<div class="page narrow stack">
  <header class="heading"><h1>{t('add.title')}</h1><a class="text-link" href={href('/batch')}>{t('batch.link')}</a></header>
  {#if data.atlasPrefill?.existingCode}
    <p class="notice" role="status">
      {t('add.atlasExisting', { code: data.atlasPrefill.existingCode })}
      <a href={href(`/${data.atlasPrefill.existingCode}`)}>{data.atlasPrefill.existingCode}</a>
    </p>
  {/if}
  {#if message}<p class="notice bad" role="alert" tabindex="-1" bind:this={notice}>{message}</p>{/if}
  <form class="form" method="POST" enctype="multipart/form-data" bind:this={formEl} onsubmit={weigh} oninvalidcapture={invalid} oninput={clearInvalid} onchange={clearInvalid}>
    {#if warning}<WarningNotice {warning} />{/if}
    {#if data.seed}<input type="hidden" name="seed" value={data.seed.id} />{/if}
    <section class="panel character">
      <CharacterFields values={descriptions} {layout} glyph={values?.glyph ?? null} bind:primary seed={data.seed ? { id: data.seed.id, entry: data.seed.entry } : null} onfill={facts => filled = facts}>
        <div class="sheet">
          <CompositionField ids={primary} value={composition} scripts={scriptOptions} />
          <IdentityFields {claims} radical={values?.radical} strokes={values?.strokes} fill={filled} ids={primary} />
        </div>
      </CharacterFields>
      <div class="related"><RelationFields senses={senses} {evidence} /></div>
    </section>
    <section class="panel"><SenseFields {evidence} {senses} /></section>
    <section class="group"><h2>{t('entry.sightings')}</h2>
      <EvidenceRule />
      {#each sightings as item, index (item.key)}
        <fieldset class="panel sighting" bind:this={sections[item.key]} tabindex="-1" data-sighting>
          <legend>{t('add.sighting', { n: index + 1 })}</legend>
          {#if index > 0}<button type="button" class="text-button remove" aria-label={t('add.sightingRemove', { n: index + 1 })} onclick={() => remove(item.key)}>{t('form.remove')}</button>{/if}
          <input type="hidden" name={SIGHTING_START} />
          <PictureList bind:this={lists[item.key]} max={MEDIA_MAX} onready={working => preparing[item.key] = working} />
          <SightingFields
            bind:this={fieldRefs[item.key]}
            values={item.seen}
            made={form?.error === 'selfMade' && index === (form.sighting || 1) - 1 && valuesOf(claims, 'tag').includes(SELF_MADE_TAG)}
            batchSiblings={sightings.length > 1 ? sightings.flatMap((other, otherIndex) => other.key === item.key ? [] : [{ place: otherIndex + 1, label: t('add.sighting', { n: otherIndex + 1 }), ...sightingDates[other.key] }]) : []}
            onphotos={files => lists[item.key]?.offer(files)}
            onsource={id => sightingSources[item.key] = id}
            ondates={dates => sightingDates[item.key] = dates}
            onready={working => found[item.key] = working}
          />
        </fieldset>
      {/each}
      {#if sightings.length < ADD_SIGHTINGS_MAX}<div><button type="button" class="text-button" onclick={add}>+ {t('entry.addSighting')}</button></div>{/if}
    </section>
    <details class="panel filing" open>
      <summary class="section-title">{t('field.filing')}</summary>
      <div class="group filed"><TagFields tags={data.tags} groups={data.groups} selected={values ? valuesOf(claims, 'tag') : [DEFAULT_SCRIPT_TAG]} collections={valuesOf(claims, 'collection')} suggested={sourceTags} /></div>
    </details>
    <section class="panel noted">
      <div class="titled"><label class="section-title" for="description">{t('field.notes')}</label><span class="subtitle" id="description-note">{t('field.description')}</span></div>
      <textarea class="input" id="description" name="description" rows="3" aria-describedby="description-note">{values?.description ?? ''}</textarea>
    </section>
    <SubmitBar {busy} label={t('nav.add')} cancel={href()} initialDirty={Boolean(form?.error)} sticky />
  </form>
</div>
<style>
  /* Three steps of space: a label and its control, the fields of a group, one group and the next. */
  .form { display:flex; flex-direction:column; gap:28px; min-width:0 }
  .group, .sighting { display:flex; flex-direction:column; gap:16px; min-width:0 }
  .heading { display:flex; flex-wrap:wrap; align-items:baseline; justify-content:space-between; gap:6px 16px }
  .panel { padding:20px; border:1px solid var(--line); border-radius:10px; background:var(--surface) }
  .character { display:flex; flex-direction:column; gap:20px }
  .sheet { display:flex; flex-direction:column; gap:10px; padding-top:10px; border-top:1px dashed var(--line) }
  .related { padding-top:18px; border-top:1px dashed var(--line) }
  .titled { display:flex; flex-direction:column; gap:8px; min-width:0 }
  .noted { display:flex; flex-direction:column; gap:8px }
  .noted .subtitle { margin-top:-4px; color:var(--muted); font-size:13px }
  .sighting { position:relative; margin:0 }
  .sighting:focus-visible { outline-offset:4px }
  legend { padding:0 6px; margin-inline-start:-6px; font-weight:600 }
  /* On the border, across from the legend: the border runs through the middle of the legend's line. */
  .remove { position:absolute; inset-block-start:-.75em; inset-inline-end:14px; translate:0 -50%; min-height:0; padding:0 6px; background:var(--paper); line-height:1.5 }
  .filing summary { cursor:pointer }
  .filed { margin-top:14px }
  @media(max-width:700px) {
    .panel { padding:16px }
  }
</style>

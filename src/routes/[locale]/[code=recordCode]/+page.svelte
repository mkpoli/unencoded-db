<script lang="ts">
  import ReactionFacts from '$lib/components/ReactionFacts.svelte'
  import AgentBadge from '$lib/components/AgentBadge.svelte'
  import RefuseForm from '$lib/components/RefuseForm.svelte'
  import RetireGate from '$lib/components/RetireGate.svelte'
  import RelatedRecords from '$lib/components/RelatedRecords.svelte'
  import SourceQuotations from '$lib/components/SourceQuotations.svelte'
  import EvidenceDate from '$lib/components/EvidenceDate.svelte'
  import { page } from '$app/state'
  import { claimLabel } from '$lib/claim-label'
  import { afterNavigate, goto } from '$app/navigation'
  import { onMount, tick, untrack, type Snippet } from 'svelte'
  import Seo from '$lib/components/Seo.svelte'
  import CharacterFields from '$lib/components/CharacterFields.svelte'
  import IdsGlyph from '$lib/components/IdsGlyph.svelte'
  import HandGlyph from '$lib/components/HandGlyph.svelte'
  import GlyphFace from '$lib/components/GlyphFace.svelte'
  import SpellingReport from '$lib/components/SpellingReport.svelte'
  import { GLYPH_STYLES } from '$lib/composer'
  import EvidenceCuts from '$lib/components/EvidenceCuts.svelte'
  import EvidenceGroups from '$lib/components/EvidenceGroups.svelte'
  import EvidencePictures from '$lib/components/EvidencePictures.svelte'
  import CopyButton from '$lib/components/CopyButton.svelte'
  import { ivdText } from '$lib/ivd'
  import EditLink from '$lib/components/EditLink.svelte'
  import FavouriteButton from '$lib/components/FavouriteButton.svelte'
  import ShareRecord from '$lib/components/ShareRecord.svelte'
  import { characterLinks, descriptionLinks } from '$lib/links'
  import { cleanIds, encodedCharacter } from '$lib/ids'
  import { idsLevels } from 'ids-input'
  import { layoutText } from '$lib/layout'
  import { describedTable } from '$lib/encoded'
  import { equivalentSpellings, spellingGroups } from '$lib/ids-variants'
  import CompositionField from '$lib/components/CompositionField.svelte'
  import IdentityFields from '$lib/components/IdentityFields.svelte'
  import SenseEditor from '$lib/components/SenseEditor.svelte'
  import SenseList from '$lib/components/SenseList.svelte'
  import TagFields from '$lib/components/TagFields.svelte'
  import SubmitBar from '$lib/components/SubmitBar.svelte'
  import { COMMENTS_SHOWN } from '$lib/comments'
  import Discussion from '$lib/components/Discussion.svelte'
  import QuotedWorkYear from '$lib/components/QuotedWorkYear.svelte'
  import SecondhandMark from '$lib/components/SecondhandMark.svelte'
  import CitePills from '$lib/components/CitePills.svelte'
  import ViaChain from '$lib/components/ViaChain.svelte'
  import Switch from '$lib/components/Switch.svelte'
  import ArchiveLinks from '$lib/components/ArchiveLinks.svelte'
  import type { Fill } from '$lib/encoded'
  import { compositionOf, documentsOf, encodingsOf, idsForms, primaryLayoutOf, supportedBy, valuesOf } from '$lib/claims'
  import { analyze, HYBRID_TAG, indexKey, partRoleTones, validPartKey } from '$lib/composition'
  import { formationLabel, roleLabel, roleTone } from '$lib/composition-labels'
  import { codePage, marksOf, registryLabel } from '$lib/registries'
  import { documentUrl, formatDocumentPage } from '$lib/unicode-docs'
  import { COLLECTIONS, TAG_TYPES, implicationClosure, localized, tagLabels, tagLookup } from '$lib/tags'
  import { boxesOf, evidenceFile, pictureAlt } from '$lib/picture'
  import { CHECKS, IRG_REFERENCES, readiness } from '$lib/readiness'
  import { buildIrgSubmission, formatIrgSubmissionJson, formatIrgSubmissionTsv } from '$lib/irg-submission'
  import { buildIrgSubmissionZip, IRG_ZIP_EVIDENCE_MAX, type EvidenceArchiveFile } from '$lib/irg-submission-zip'
  import { parseContexts, parseSightingTypes, secondhand } from '$lib/scripts'
  import { SITE_ORIGIN, snippet } from '$lib/seo'
  import { recordData } from '$lib/structured-data'
  import type { Sighting, StoredImage } from '$lib/server/entries'
  import { href, locale, media, t, day, when, yearName } from '$lib/t'
  import { browseHref } from '$lib/browse-params'
  import { EXT_K, plannedForExtK } from '$lib/ext-k'
  import { browseReturnHref, canReturnViaHistory, markReturningFrom } from '$lib/browse-return.svelte'
  import { kindName } from '$lib/source-kind'
  import { recordCode, recordName } from '$lib/code'
  import { formatCoords } from '$lib/location'
  import StemmaGraph from '$lib/components/StemmaGraph.svelte'
  import { buildEntryStemma } from '$lib/stemma'
  let { data, form } = $props()
  const entry = $derived(data.entry)
  const claims = $derived(data.claims)
  const derivedCount = $derived(data.sightings.filter(s => s.cites.some(c => c.status === 'witness')).length)
  const stemma = $derived(buildEntryStemma(entry.id, data.sightings, data.dates))
  const derivedShapeCodes = $derived(data.derivedShapeCodes ?? [])
  let activeSighting = $state<number | null>(null)
  $effect(() => {
    if (!stemma || typeof IntersectionObserver === 'undefined') { activeSighting = null; return }
    // Reassigning evidence can move a card to a new group without changing the source graph.
    void claims
    const cards = [...document.querySelectorAll<HTMLElement>('article[id^="sighting-"]')]
    if (!cards.length) return
    const ratios = new Map<number, number>()
    const observer = new IntersectionObserver(entries => {
      for (const item of entries) {
        const sid = Number(item.target.id.slice('sighting-'.length))
        if (Number.isInteger(sid)) ratios.set(sid, item.isIntersecting ? item.intersectionRatio : 0)
      }
      let best: number | null = null, bestRatio = 0
      for (const [sid, ratio] of ratios) {
        if (ratio > bestRatio) { bestRatio = ratio; best = sid }
      }
      activeSighting = best
    }, { threshold: [0, 0.25, 0.6], rootMargin: '-10% 0px -40% 0px' })
    for (const card of cards) observer.observe(card)
    return () => observer.disconnect()
  })
  // A source cited on several sightings points at the first in page order, the closest to the original.
  const witnessBySource = $derived(new Map(data.sightings.filter(s => s.source_id !== null).map(s => [s.source_id!, s.id] as const).reverse()))
  const editing = $derived(Boolean(form?.error && page.url.searchParams.has('/edit')))
  const commenting = $derived(Boolean(form?.error && page.url.searchParams.has('/comment')))
  const shownComments = $derived.by(() => { const shown = data.comments.filter(comment => !comment.hidden_at).length; return shown && (data.comments.length >= COMMENTS_SHOWN ? `${shown}+` : String(shown)) })
  const editValues = $derived(editing && form?.values && 'claims' in form.values ? form.values : { ...entry, claims })
  let filled = $state<Fill | null>(null)
  let editOpen = $state(untrack(() => editing || data.idsAdd !== null))
  $effect(() => { if (editing) editOpen = true })
  // Tags other records of the same sources carry, read once the form opens.
  let sourceTags = $state<string[]>([])
  let sourceTagsOf = ''
  $effect(() => {
    if (!editOpen) return
    const ids = [...new Set(data.sightings.map(sighting => sighting.source_id).filter((id): id is number => id !== null))]
    const key = `${entry.id}:${ids.join(',')}`
    if (key === sourceTagsOf) return
    sourceTagsOf = key
    if (!ids.length) { sourceTags = []; return }
    const params = new URLSearchParams({ exclude: String(entry.id) })
    for (const id of ids) params.append('source', String(id))
    fetch('/api/sources/tags?' + params)
      .then(response => response.ok ? response.json() as Promise<{ tags?: string[] }> : null)
      .then(payload => { if (sourceTagsOf === key) sourceTags = payload?.tags ?? [] })
      .catch(() => { if (sourceTagsOf === key) sourceTags = [] })
  })
  let fields = $state<CharacterFields>()
  // The description groups on the page, so each one's report shows its own drawing.
  let formsShown = $state<HTMLElement[]>([])
  // Repeated fragment clicks and client-side navigation can scroll without
  // the browser's usual step of opening a closed disclosure first.
  function reveal(hash: string) {
    if (!/^#(?:claim|sighting)-/.test(hash)) return
    const target = document.getElementById(hash.slice(1))
    const panel = target?.closest('details:not([open])')
    if (target && panel instanceof HTMLDetailsElement) {
      panel.open = true
      target.scrollIntoView({ block: 'start' })
    }
  }
  function revealFragment() { reveal(location.hash) }
  afterNavigate(revealFragment)
  function revealRepeated(event: MouseEvent) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const link = (event.target as Element).closest<HTMLAnchorElement>('a[href]')
    if (link?.href === location.href) reveal(link.hash)
  }

  // The links to a field open the form and focus the field's first control; without scripts the browser
  // opens the form around the fragment target.
  async function edit(event: MouseEvent) {
    const link = (event.target as Element).closest<HTMLAnchorElement>('a[data-edit]')
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    const field = link.dataset.edit!
    editOpen = true
    await tick()
    const target = document.getElementById(`edit-${field}`)
    if (!target) return
    if (target instanceof HTMLDetailsElement) {
      target.open = true
      // The radical line and the line of encodings after it share `edit-identity`.
      if (field === 'identity') {
        for (let line = target.nextElementSibling; line instanceof HTMLDetailsElement && line.classList.contains('fact'); line = line.nextElementSibling) line.open = true
      }
    }
    history.replaceState(history.state, '', `#edit-${field}`)
    target.scrollIntoView({ block: 'center' })
    if (field === 'ids') fields?.focus()
    else target.querySelector<HTMLElement>('input:not([type=hidden]), textarea, select')?.focus({ preventScroll: true })
  }
  // A spelling is added as a row under the descriptions in the form, to be saved there, or an empty row for a new one.
  async function addIds(value = '') {
    editOpen = true
    await tick()
    document.getElementById('edit-ids')?.scrollIntoView({ block: 'center' })
    await fields?.append(value)
  }
  function another(event: MouseEvent) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    history.replaceState(history.state, '', '#edit-ids')
    addIds()
  }
  onMount(() => { if (data.idsAdd && !held) addIds(data.idsAdd) })
  // Closing the form drops what was typed: a new draft mounts the fields again from the record as it stands.
  // Without scripts the link loads the record afresh, which does the same.
  let draft = $state(0)
  // Somebody whose editing is paused reads the record without its ways to edit, save that of adding a source it needs.
  // So does a reader of one that waits for a moderator.
  const held = $derived(Boolean(data.hold))
  // A record of an import nobody has marked, and that is not waiting to be, says nothing about a review.
  const reviewState = $derived(entry.reviewed_at === null ? 'awaiting' : entry.reviewed_by ? 'reviewed' : null)
  const maySource = $derived(!data.hold || data.hold !== 'signin' && data.hold.named.some(record => record.id === entry.id && record.state === 'open'))
  let editSummary = $state<HTMLElement>()
  async function cancelEdit(event: MouseEvent) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    // Only a refused save or a proposed description is held in the address; otherwise the page stays, with
    // whatever is being written in the discussion.
    if (editing || data.idsAdd) await goto(href(`/${recordCode(entry.id)}`), { replaceState: true, noScroll: true, keepFocus: true })
    else history.replaceState(history.state, '', location.pathname + location.search)
    filled = null
    primary = editIds[0] ?? ''
    draft++
    editOpen = false
    await tick()
    editSummary?.focus({ preventScroll: true })
    editSummary?.scrollIntoView({ block: 'nearest' })
  }
  const editIds = $derived(valuesOf(editValues.claims, 'ids'))
  let primary = $state(untrack(() => editIds[0] ?? ''))
  const editComposition = $derived.by(() => { const found = compositionOf(editValues.claims); return found ? JSON.stringify(found) : '' })

  // Every description the record states, each with its own layout. Descriptions that spell the same
  // form share one set of drawings; only the ones that name another form get a set of their own.
  type Form = { ids: string; layout: string | null }
  const forms = $derived(idsForms(claims).map((form): Form => ({ ids: form.ids, layout: layoutText(form.layout) || null })))
  const sequences = $derived(forms.map(form => form.ids))
  // The table says which of those spellings are one form; until it answers, the first description draws alone.
  let grouped = $state.raw<(Form & { spellings: string[] })[] | null>(null)
  const groups = $derived(grouped ?? forms.slice(0, 1).map(form => ({ ...form, spellings: [form.ids] })))
  // The other spellings of the first description the table gives, as far as the record does not hold them.
  let spellings = $state.raw<string[]>([])
  $effect(() => {
    const first = sequences[0]
    spellings = []
    if (!first) return
    let live = true
    describedTable().then(table => { if (live) spellings = equivalentSpellings(first, table, 5, false).slice(1) }).catch(() => {})
    return () => { live = false }
  })
  $effect(() => {
    const held = forms
    if (held.length < 2) { grouped = held.map(form => ({ ...form, spellings: [form.ids] })); return }
    let live = true
    grouped = null
    describedTable()
      .then(table => { if (live) grouped = spellingGroups(held, table).map(group => ({ ...group[0], spellings: group.map(form => form.ids) })) })
      .catch(() => { if (live) grouped = held.map(form => ({ ...form, spellings: [form.ids] })) })
    return () => { live = false }
  })
  const others = $derived(spellings.filter(spelling => !sequences.some(held => cleanIds(held) === spelling)))
  const analysis = $derived(sequences[0] ? analyze(sequences[0], compositionOf(claims)) : null)
  const roleColors = $derived(partRoleTones(sequences[0], analysis))
  let colorParts = $state(true)
  const ivd = $derived(valuesOf(claims, 'ivd')[0] ?? null)
  const encodings = $derived(encodingsOf(claims))
  const documents = $derived(documentsOf(claims))
  const recordLabel = $derived(`${recordCode(entry.id)} ${recordName(entry.id)}`)
  const unicode = $derived(encodings.find(encoding => encoding.charset === 'unicode'))
  const subject = $derived(entry.ids || (unicode && encodedCharacter(unicode.code)))
  const tagsByName = $derived(tagLookup(data.tags))
  const localizedTags = $derived(localized(data.tags, locale()))
  const labels = $derived(tagLabels(localizedTags))
  const scriptOptions = $derived(localizedTags.filter(tag => tag.type === 'script' && tag.name !== 'han').map(tag => ({ name: tag.name, label: tag.label })))
  const partScripts = $derived([...new Set((analysis?.parts ?? []).map(part => part.script ?? '').filter(Boolean))])
  const directScriptTags = $derived(new Set(valuesOf(claims, 'tag').filter(name => tagsByName.get(name)?.type === 'script')))
  const compositionImplied = $derived.by(() => {
    const out: { name: string; via: string }[] = []
    for (const script of partScripts) {
      if ([...directScriptTags].some(own => own !== script)) out.push({ name: HYBRID_TAG, via: script })
    }
    return out
  })
  const closure = $derived(implicationClosure(valuesOf(claims, 'tag'), data.tags, compositionImplied))
  const directTags = $derived([...closure.direct].sort((a, b) => TAG_TYPES.indexOf(tagsByName.get(a)?.type ?? 'general') - TAG_TYPES.indexOf(tagsByName.get(b)?.type ?? 'general')))
  const scriptLabels = $derived(directTags.filter(value => tagsByName.get(value)?.type === 'script').map(value => labels.get(value) ?? value))
  const seoTitle = $derived(subject ? `${snippet(subject, 36)} · ${recordLabel}` : recordLabel)
  const seoDescription = $derived([
    t('entry.record', { id: recordLabel }),
    scriptLabels.join(' / '),
    entry.status && t(`status.${entry.status}`),
    entry.description || entry.cover_place,
  ].filter(Boolean).join(' · '))
  // The picture the record's cover is drawn from, which need not be the first the page shows.
  const cover = $derived(data.sightings.flatMap(sighting => sighting.media).find(picture => picture.thumb_key === entry.cover_key) ?? data.sightings.find(sighting => sighting.media.length)?.media[0])
  const sources = $derived(data.sightings.filter(sighting => sighting.source_id !== null).map(sighting => ({ ...sighting, id: sighting.source_id! })))
  const vias = $derived(data.sightings.flatMap(sighting => sighting.vias))
  const structured = $derived(recordData({ locale: locale(), id: entry.id, name: seoTitle, description: seoDescription, siteName: t('app.name'), image: cover && media(cover.image_key), sources, vias, archives: data.archives }))
  const marks = $derived(marksOf(encodings))
  const extK = $derived(plannedForExtK(entry.status, claims))
  const collections = $derived(COLLECTIONS.filter(collection => valuesOf(claims, 'collection').includes(collection.slug)))
  const brief = (text: string) => [...text].length > 40 ? [...text].slice(0, 39).join('') + '…' : text
  const options = $derived(data.sightings.map(sighting => ({ token: String(sighting.id), value: String(sighting.id), label: `#${sighting.id} ${brief(sighting.place || sighting.title || sighting.url || '')}` })))
  const ready = $derived(readiness({ ids: entry.ids, radical: entry.radical, strokes: entry.strokes }, data.sightings))

  const sourceFields = [
    { key: 'author', label: 'field.author' },
    { key: 'title', label: 'field.title' },
    { key: 'container', label: 'field.container' },
    { key: 'source_kind', label: 'field.sourceKind' },
    { key: 'publication_kind', label: 'field.publicationKind' },
    { key: 'publisher', label: 'field.publisher' },
    { key: 'volume', label: 'field.volume' },
    { key: 'number', label: 'field.number' },
    { key: 'report_date', label: 'field.reportDate' },
    { key: 'original_date', label: 'field.originalDate' },
    { key: 'page', label: 'field.page' },
  ] as const
  const at = locale()

  let preparing = $state<Record<string, boolean>>({})
  let favError = $state('')
  let irgCopied = $state(false)
  let preparingIrgZip = $state(false)
  let zipRun = 0
  let irgCopyTimer: ReturnType<typeof setTimeout> | undefined
  $effect(() => {
    void entry.id
    favError = ''
    irgCopied = false
    zipRun++
    preparingIrgZip = false
    clearTimeout(irgCopyTimer)
    return () => clearTimeout(irgCopyTimer)
  })
  const irgSubmission = $derived(
    entry.status !== 'encoded'
      ? buildIrgSubmission(entry, claims, data.sightings, { recordUrl: `${SITE_ORIGIN}${href(`/${recordCode(entry.id)}`)}` })
      : null,
  )
  async function copyIrgRow() {
    if (!irgSubmission || typeof navigator === 'undefined' || !navigator.clipboard) return
    const id = entry.id
    try { await navigator.clipboard.writeText(formatIrgSubmissionTsv(irgSubmission, { includeHeader: false })) } catch { return }
    if (entry.id !== id) return
    irgCopied = true
    clearTimeout(irgCopyTimer)
    irgCopyTimer = setTimeout(() => { irgCopied = false }, 1500)
  }
  function downloadIrg(format: 'tsv' | 'json') {
    if (!irgSubmission) return
    const text = format === 'tsv' ? `\uFEFF${formatIrgSubmissionTsv(irgSubmission)}` : formatIrgSubmissionJson(irgSubmission)
    const mime = format === 'tsv' ? 'text/tab-separated-values;charset=utf-8' : 'application/json;charset=utf-8'
    const blob = new Blob([text], { type: mime })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `${recordCode(entry.id)}-irg.${format}`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  async function downloadIrgZip() {
    if (!irgSubmission || preparingIrgZip) return
    const run = ++zipRun
    const row = irgSubmission
    const code = recordCode(entry.id)
    preparingIrgZip = true
    try {
      const images: EvidenceArchiveFile[] = []
      const skipped: string[] = []
      for (const sighting of data.sightings) {
        for (let position = 0; position < sighting.media.length; position++) {
          if (zipRun !== run) return
          const stem = `${code}-${sighting.id}-${position + 1}`
          if (images.length >= IRG_ZIP_EVIDENCE_MAX) {
            skipped.push(`${stem} (over ${IRG_ZIP_EVIDENCE_MAX}-image package limit)`)
            continue
          }
          const picture = sighting.media[position]
          try {
            const file = await evidenceFile(media(picture.image_key), boxesOf(picture.box), stem)
            if (zipRun !== run) return
            images.push({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })
          } catch {
            if (zipRun !== run) return
            skipped.push(`${stem} (could not be prepared)`)
          }
        }
      }
      if (zipRun !== run) return
      const bytes = buildIrgSubmissionZip(row, images, skipped)
      const blob = new Blob([bytes as BlobPart], { type: 'application/zip' })
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = `${code}-irg-package.zip`
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    } catch {
      // Packaging failed unexpectedly; leave button re-enabled.
    } finally {
      if (zipRun === run) preparingIrgZip = false
    }
  }
  async function download(sighting: Sighting, picture: StoredImage, position: number) {
    const key = `${sighting.id}:${position}`
    if (preparing[key]) return
    preparing[key] = true
    try {
      const file = await evidenceFile(media(picture.image_key), boxesOf(picture.box), `${recordCode(entry.id)}-${sighting.id}-${position + 1}`)
      const link = document.createElement('a')
      link.href = URL.createObjectURL(file)
      link.download = file.name
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    } finally { delete preparing[key] }
  }
  const backHref = $derived(browseReturnHref(href()))
  function returnToBrowse(event: MouseEvent) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const direct = canReturnViaHistory()
    markReturningFrom(entry.id, !direct)
    if (!direct) return
    event.preventDefault()
    history.back()
  }
</script>

<svelte:window onclick={edit} onclickcapture={revealRepeated} onhashchange={revealFragment} />
{#if data.removed}
<Seo noindex title={t('entry.record', { id: recordCode(entry.id) })} />
<div class="page narrow stack">
  <div class="row"><a class="text-link back" href={backHref} onclick={returnToBrowse}>← {t('nav.browse')}</a><a class="text-link" href={href(`/${recordCode(entry.id)}/history`)}>{t('entry.history')}</a>{#if !data.removal?.into_id}<a class="text-link" href={href(`/${recordCode(entry.id)}/report`)}>{t('entry.report')}</a>{/if}</div>
  <div class="heading"><div class="stack title"><h1><span class="code">{recordCode(entry.id)}</span> <span class="code-name" lang="zh-Hant">{recordName(entry.id)}</span></h1><div class="row"><span class="badge retired">{t('retired.badge')}</span></div></div></div>
  <section class="panel stack removed-notice">
    <p class="notice bad" role="alert">{t('entry.removed')}</p>
    {#if data.removal}
      {@const removal = data.removal}
      <dl class="facts removal">
        {#if removal.into_id}<div class="into"><dt>{t('retired.into')}</dt><dd><a class="text-link" href={href(`/${recordCode(removal.into_id)}`)}><span class="code">{recordCode(removal.into_id)}</span> <span lang="zh-Hant">{recordName(removal.into_id)}</span></a></dd></div>{/if}
        {#if removal.reason || removal.note || removal.redacted}<div class="why"><dt>{t('entry.removeReason')}</dt><dd>{#if removal.reason}{t(`retired.reason.${removal.reason}`)}{/if}{#if removal.redacted}<p class="muted">{t('history.redacted')}</p>{:else if removal.note}<p>{removal.note}</p>{/if}</dd></div>{/if}
        {#if removal.by_id}<div><dt>{t(removal.into_id ? 'retired.mergedBy' : 'retired.by')}</dt><dd><a class="text-link" href={href(`/u/${removal.by_id}`)}>{removal.by_name}</a>{#if removal.by_agent}{' '}<AgentBadge name={removal.by_agent} model={removal.by_model} />{/if}</dd></div>{/if}
        {#if removal.at}<div><dt>{t('retired.at')}</dt><dd><time datetime={removal.at}>{when(removal.at)}</time></dd></div>{/if}
      </dl>
    {/if}
    <div class="row">
      {#if data.removal?.into_id}{@const into = recordCode(data.removal.into_id)}
        {#if data.removal.into_stands}{#if data.mayPutBack}<form method="POST" action="{href(`/${into}/history`)}?/unmerge"><input type="hidden" name="from" value={entry.id} /><button class="button" type="submit">{t('history.unmerge')}</button></form>
        {:else}<RetireGate label={t('history.unmerge')} changes={data.standing.changes} signedIn={data.standing.signedIn} />{/if}{/if}
      {:else if data.mayPutBack}<form method="POST" action="?/putBack"><button class="button" type="submit">{t('entry.putBack')}</button></form>
      {:else}<RetireGate label={t('entry.putBack')} changes={data.standing.changes} signedIn={data.standing.signedIn} />{/if}
      {#if data.lacksSource && maySource}<a class="button" href={href(`/${recordCode(entry.id)}/sighting/new`)}>{t('retired.addSource')}</a>{/if}
      <a class="text-link" href={href('/retired')}>{t('retired.title')}</a>
    </div>
    {#if data.proposedBack}<p class="muted">{t('retired.proposed')}</p>{/if}
    {#each data.added as sighting (sighting.id)}
      <div class="added">
        {#each sighting.pictures as picture, index (index)}<a href="/api/proposed-picture/{picture.image}" target="_blank" rel="noopener"><img src="/api/proposed-picture/{picture.thumb}" alt={sighting.cited[0].text || t('entry.sightings')} /></a>{/each}
        {#each sighting.cited as cited, index (index)}<p>{cited.text}{#if cited.url}{' '}<a class="text-link" href={cited.url} target="_blank" rel="noopener nofollow">{cited.url}</a>{/if}</p>{/each}
      </div>
    {/each}
  </section>
</div>
{:else}
<Seo noindex={Boolean(data.waiting)} data={structured} title={seoTitle} description={seoDescription} image={href(`/${recordCode(entry.id)}/card.png?v=${encodeURIComponent(entry.updated_at)}`)} imageAlt={seoTitle} />
<div class="page narrow stack">
  <div class="row"><a class="text-link back" href={backHref} onclick={returnToBrowse}>← {t('nav.browse')}</a><a class="text-link" href={href(`/${recordCode(entry.id)}/history`)}>{t('entry.history')}</a>{#if !data.waiting}<a class="text-link" href="#discussion">{t('discussion.title')}{#if shownComments}{' '}<span class="count">{shownComments}</span>{/if}</a><a class="text-link" href={href(`/${recordCode(entry.id)}/duplicate`)}>{t('entry.duplicate')}</a>{#if data.standing.may}<a class="text-link" href={href(`/${recordCode(entry.id)}/remove`)}>{t('entry.removeLink')}</a>{:else}<RetireGate link label={t('entry.removeLink')} changes={data.standing.changes} signedIn={data.standing.signedIn} /><a class="text-link" href={href(`/${recordCode(entry.id)}/remove`)}>{t('entry.proposeRemove')}</a>{/if}<a class="text-link" href={href(`/${recordCode(entry.id)}/report`)}>{t('entry.report')}</a>{/if}</div>
  <div class="heading"><div class="stack title"><h1><span class="code">{recordCode(entry.id)}</span> <span class="code-name" lang="zh-Hant">{recordName(entry.id)}</span></h1>{#if entry.status || extK || data.earliest}<div class="row">{#if entry.status}<span class="badge {entry.status}">{t(`status.${entry.status}`)}</span>{/if}{#if extK}<a class="badge planned" href={browseHref(href(), { block: EXT_K })} title={t('unicodeBlock.plannedNote')}>{t(`unicodeBlock.${EXT_K}`)}</a>{/if}{#if data.earliest}<a class="first-seen" href="#sighting-{data.earliest.sighting}" title={t(data.earliest.kind === 'original' ? 'field.originalDate' : 'field.reportDate')}>{t('entry.firstSeen', { year: yearName(Number(data.earliest.year), true) })}</a><SecondhandMark closeness={data.earliest.closeness} /><QuotedWorkYear work={data.earliest.quoted} dates={data.dates} linked />{/if}</div>{/if}</div>{#if !data.waiting}<div class="row"><ShareRecord id={entry.id} /><FavouriteButton id={entry.id} initial={data.favourites.includes(entry.id)} onerror={message => favError = message} /></div>{/if}</div>
  {#if favError}<p class="notice bad" role="alert">{favError}</p>{/if}
  {#if data.waiting}
    <section class="panel stack" id="check">
      <div class="row"><span class="badge">{t('review.awaiting')}</span><a class="text-link" href={href(`/imports/checks/${data.waiting.check}`)}>{t('check.title')}{#if data.person?.moderator}{' · '}{data.waiting.name}{/if}</a>{#if data.waiting.changed_at}<a class="text-link" href={href(`/${recordCode(entry.id)}/history`)}>{t('check.changed')} <time datetime={data.waiting.changed_at}>{when(data.waiting.changed_at)}</time></a>{/if}</div>
      {#if data.person?.moderator}
        <form method="POST" action="{href(`/imports/checks/${data.waiting.check}`)}?/pass"><input type="hidden" name="entry" value={entry.id} /><input type="hidden" name="version" value={data.waiting.version} /><button class="button primary" type="submit">{t('check.pass')}</button></form>
        <details><summary>{t('check.refuse')}</summary><RefuseForm action="{href(`/imports/checks/${data.waiting.check}`)}?/refuse" entry={entry.id} version={data.waiting.version} /></details>
      {:else}<p class="muted">{t('check.wait')}</p>{/if}
    </section>
  {:else if entry.hidden_at}<p class="notice bad">{t('entry.hidden')}</p>{/if}
  {#if entry.merged_into}<p class="notice quiet"><a class="text-link" href={href(`/${recordCode(entry.merged_into)}`)}>{t('entry.mergedInto', { id: recordCode(entry.merged_into) })}</a></p>{/if}
  {#if entry.import_id !== null && entry.import_name}
    <div class="import-bar">
      <span class="import-info">
        <span class="import-label">{t('imports.from')}</span>
        <a class="text-link" href={href(`/imports/${entry.import_id}`)}>{entry.import_name}</a>
      </span>
      {#if reviewState}<div class="review">
        <span class="badge">{t(reviewState === 'reviewed' ? 'review.reviewed' : 'review.awaiting')}</span>
        {#if !held}<form method="POST" action="?/review">
          <input type="hidden" name="reviewed" value={reviewState === 'reviewed' ? '0' : '1'} />
          <button class="button small" type="submit">{t(reviewState === 'reviewed' ? 'review.unmark' : 'review.markReviewed')}</button>
        </form>{/if}
      </div>{/if}
    </div>
  {/if}
  <section class="panel stack">
    <div class="head"><h2>{t('entry.structure')}</h2>{#if !held}<a class="button small" href="#edit-ids" data-edit="ids" aria-label={t('entry.editField', { field: t('entry.structure') })}>{t('entry.edit')}</a>{/if}</div>
    {#if sequences.length}
      <div class="identity">
        <ul class="forms">{#each groups as group, position (group.ids)}{@const levels = idsLevels(group.ids)}<li class="form" bind:this={formsShown[position]}><ul class="styles">{#each GLYPH_STYLES as style (style)}<li><GlyphFace {style}><IdsGlyph ids={group.ids} layout={group.layout} {style} partRoles={group.ids === sequences[0] ? roleColors : null} colorRoles={colorParts} /></GlyphFace></li>{/each}</ul><p class="sequence">{#each group.spellings as spelling, index (spelling)}<span class="ids" class:secondary={index > 0}>{spelling}</span><CopyButton text={spelling} />{/each}</p>{#if levels.plain !== levels.detailed || levels.structure !== levels.detailed}<div class="levels">{#if levels.plain !== levels.detailed}<span class="level"><span class="level-label">{t('entry.idsPlain')}</span><span class="ids secondary">{levels.plain}</span><CopyButton text={levels.plain} label={t('entry.idsPlain')} labeled /></span>{/if}{#if levels.structure !== levels.detailed && levels.structure !== levels.plain}<span class="level"><span class="level-label">{t('entry.idsStructure')}</span><span class="ids secondary">{levels.structure}</span><CopyButton text={levels.structure} label={t('entry.idsStructure')} labeled /></span>{/if}</div>{/if}<SpellingReport record={entry.id} sequence={group.ids} layout={group.layout} drawing={style => formsShown[position]?.querySelector(`.styles > li:nth-child(${GLYPH_STYLES.indexOf(style) + 1}) svg`) ?? null} /></li>{/each}</ul>
        <EditLink field="ids" name={t('field.ids')} />
        {#if !held}<div class="others">
          {#each others as spelling (spelling)}<button type="button" class="alt" onclick={() => addIds(spelling)}><span class="ids-text">{spelling}</span><span class="alt-add">+ {t('entry.idsAlternateAdd')}</span></button>{/each}
          <a class="text-link small" href="#edit-ids" onclick={another}>+ {t('entry.idsAnother')}</a>
        </div>{/if}
      </div>
      <EvidenceCuts
        sightings={data.sightings}
        dates={data.dates}
        subject={subject ?? null}
        recordCode={recordCode(entry.id)}
        earliestSightingId={data.earliest?.sighting ?? null}
        preparing={(sightingId, position) => Boolean(preparing[`${sightingId}:${position}`])}
        ondownload={(sighting, picture, position) => download(sighting, picture, position)}
      />
      <p class="sites">{#each descriptionLinks(sequences[0], at) as link}<a class="text-link small" href={link.href} target="_blank" rel="noopener" title={link.title}>{link.name} ↗</a>{/each}</p>
    {:else}
      <div class="identity">
        {#if entry.glyph}<span class="hand-hero"><HandGlyph path={entry.glyph} label={t('field.handGlyph')} /></span>{/if}
        {#if entry.cover_key}<a class="pictured" href={media(entry.cover_key)} target="_blank" rel="noopener"><img src={media(entry.cover_key)} alt={t('entry.record', { id: recordCode(entry.id) })} decoding="async" /></a>{/if}
        <EditLink field="ids" name={t('entry.addIds')} add />
      </div>
    {/if}
    {#if analysis?.tagged}
      <p class="formation"><span class="label">{t('field.formation')}</span><span class="method">{formationLabel(at, analysis.formation)}</span>{#each analysis.parts.filter(part => part.role || part.func || part.script) as part, index (index)}{@const key = indexKey(part.part, part.role)}{@const tone = roleTone(part.role)}{#if validPartKey(key)}<a class="part part-link" data-role={tone ?? undefined} href={href(`/part/${encodeURIComponent(key)}`)}><span class="part-glyph">{part.part}</span>{#if part.role}<span class="part-role">· {roleLabel(at, part.role)}</span>{/if}{#if part.func}<span class="part-func">{part.func}</span>{/if}{#if part.script}<span class="part-script">{labels.get(part.script) ?? part.script}</span>{/if}</a>{:else}<span class="part" data-role={tone ?? undefined}><span class="part-glyph">{part.part}</span>{#if part.role}<span class="part-role">· {roleLabel(at, part.role)}</span>{/if}{#if part.func}<span class="part-func">{part.func}</span>{/if}{#if part.script}<span class="part-script">{labels.get(part.script) ?? part.script}</span>{/if}</span>{/if}{/each}{#if roleColors}<Switch size="sm" class="color-toggle" checked={colorParts} onchange={value => colorParts = value}><span class="color-swatch" aria-hidden="true"></span><span>{t('entry.colorRoles')}</span></Switch>{/if}<EditLink field="composition" name={t('field.formation')} /></p>
    {:else if analysis && !held}
      <p class="formation"><span class="label">{t('field.formation')}</span><EditLink field="composition" name={t('entry.addFormation')} add /></p>
    {/if}
    <ul class="marks" aria-label={t('field.encodings')}>
      {#each marks as mark (mark.registry.id)}
        {@const name = t(`registry.${mark.registry.id}`)}
        {@const text = mark.code === null ? t('registry.out', { name }) : mark.since ? t('registry.since', { version: mark.since }) : t('registry.in', { name })}
        <li>{#if mark.href}<a class="badge encoded" href={mark.href} target="_blank" rel="noopener" title={mark.registry.label}>{text}</a>{:else}<span class="badge" class:encoded={mark.code !== null} title={mark.registry.label}>{text}</span>{/if}</li>
      {/each}
      {#if !held}<li><EditLink field="identity" name={t('field.encodings')} /></li>{/if}
    </ul>
    <dl class="facts">
      {#each encodings as encoding (encoding.charset + '|' + encoding.code)}
        {@const character = encoding.charset === 'unicode' ? encodedCharacter(encoding.code) : ''}
        {@const page = character ? null : codePage(encoding)}
        <div><dt>{registryLabel(encoding.charset)}</dt><dd>{#if character}<span class="character encoded">{character}</span><CopyButton text={character} />{' '}{/if}{#if page}<a class="mono text-link" href={page} target="_blank" rel="noopener">{encoding.code} ↗</a>{:else}<span class="mono">{encoding.code}</span>{/if}{#if character}<span class="sites">{#each characterLinks(character, at, data.irgSources[character]) as link}<a class="text-link small" href={link.href} target="_blank" rel="noopener" title={link.title}>{link.name} ↗</a>{/each}</span>{/if}</dd></div>
      {/each}
      {#if ivd}<div><dt>{t('field.ivd')}</dt><dd>{#if ivd === 'none'}{t('field.ivdNone')}{:else}<span class="mono ivs">{ivd}</span><CopyButton text={ivdText(ivd)} label={ivd} />{/if}</dd></div>{/if}
      {#if documents.length}<div><dt>{t('field.documents')}<EditLink field="identity" name={t('field.documents')} /></dt><dd><ul class="docs">{#each documents as doc (`${doc.doc}|${doc.page ?? ''}|${doc.url ?? ''}`)}{@const link = documentUrl(doc.doc, doc.url)}<li>{#if link}<a class="mono text-link" href={link} target="_blank" rel="noopener noreferrer">{doc.doc} ↗</a>{:else}<span class="mono">{doc.doc}</span>{/if}{#if doc.page}{' '}<span class="muted">{formatDocumentPage(doc.page)}</span>{/if}</li>{/each}</ul></dd></div>{/if}
      {#if data.filed.length}<div><dt>{t('field.radical')}<EditLink field="identity" name={t('field.radicalStrokes')} /></dt><dd class="radicals">{#each data.filed as radical, index (radical.path)}{#if index}<span class="muted" aria-hidden="true">›</span>{/if}<a class="character chip-link" href={browseHref(href(), { radical: radical.path })}>{radical.radical}</a>{/each}</dd></div>{:else if entry.radical}<div><dt>{t('field.radical')}<EditLink field="identity" name={t('field.radicalStrokes')} /></dt><dd>{entry.radical}</dd></div>{:else}<div><dt>{t('field.radical')}</dt><dd><EditLink field="identity" name={t('entry.addRadical')} add /></dd></div>{/if}
      {#if entry.strokes != null}<div><dt>{t('field.strokes')}</dt><dd>{entry.strokes}</dd></div>{/if}
      {#if derivedShapeCodes.length}
        <div>
          <dt title={t('input.derivedHint')}>{t('field.shapeCodes')}<EditLink field="identity" name={t('field.shapeCodes')} /></dt>
          <dd class="shape-codes">
            {#each derivedShapeCodes as item (`${item.method}:${item.code}`)}
              <a
                class="shape-pill"
                class:derived={!item.manual}
                href={href(`/input?method=${item.method}&q=${encodeURIComponent(item.code)}`)}
                title={item.manual ? t('input.manualHint') : t('input.derivedHint')}
              >
                <span class="shape-method">{t(`input.method.${item.method}`)}</span>
                <span class="mono">{item.code}</span>
              </a>
            {/each}
          </dd>
        </div>
      {:else}
        <div><dt>{t('field.shapeCodes')}</dt><dd><EditLink field="identity" name={t('field.shapeCodes')} add /></dd></div>
      {/if}
    </dl>
  </section>
  <section class="panel stack">
    <div class="head"><h2>{t('entry.explanation')}</h2>{#if !held}<a class="button small" href="#edit-senses" data-edit="senses" aria-label={t('entry.editField', { field: t('entry.explanation') })}>{t('entry.edit')}</a>{/if}</div>
    <div class="senses">
      <SenseList {claims} sightings={data.sightings.map(sighting => sighting.id)} records={data.related} />
      {#if claims.some(claim => claim.kind === 'meaning' || claim.kind === 'reading' || claim.kind === 'relation' || claim.kind === 'creator')}<span class="pen"><EditLink field="senses" name={t('field.senses')} /></span>
      {:else}<EditLink field="senses" name={t('entry.addSenses')} add />{/if}
    </div>
    <div class="line">
      {#if entry.description}<p class="description">{entry.description}</p><EditLink field="description" name={t('field.description')} />
      {:else}<EditLink field="description" name={t('entry.addDescription')} add />{/if}
    </div>
    {#if closure.all.length || collections.length}
      <p class="chips">
        {#each directTags as value (value)}
          {@const info = tagsByName.get(value)}
          <a class="tag-chip" data-tag-type={info?.type ?? 'general'} href={href(`/tag/${encodeURIComponent(value)}`)}>
            {labels.get(value) ?? info?.label ?? value}
          </a>
        {/each}
        {#each closure.implied as implied (implied.name)}
          {@const info = tagsByName.get(implied.name)}
          {@const viaNames = implied.via.map(v => labels.get(v) ?? v).join(', ')}
          <a
            class="tag-chip implied"
            data-tag-type={info?.type ?? 'general'}
            title={t('tags.carriedBy', { via: viaNames })}
            href={href(`/tag/${encodeURIComponent(implied.name)}`)}
          >
            {labels.get(implied.name) ?? info?.label ?? implied.name}
          </a>
        {/each}
        {#each partScripts as script (script)}
          <a
            class="tag-chip implied"
            data-tag-type="script"
            href={browseHref(href(), { contains: script })}
          >
            {t('browse.containsChip', { script: labels.get(script) ?? script })}
          </a>
        {/each}
        {#each collections as collection (collection.slug)}<a class="chip-link" href={browseHref(href(), { collection: collection.slug })}>{collection.label}</a>{/each}
        <EditLink field="filing" name={t('field.filing')} />
      </p>
    {:else}
      <p><EditLink field="filing" name={t('entry.addCategory')} add /></p>
    {/if}
  </section>
  {#if entry.by_name && entry.created_at}
    <p class="hint attribution">
      <span>{t('entry.firstAdded', { name: entry.by_name, date: day(entry.created_at) })}</span>
      {#if entry.by_agent}<AgentBadge name={entry.by_agent} model={entry.by_model ?? null} standalone={entry.by_agent === entry.by_name} />{/if}
    </p>
  {/if}
  {#if !held}<details class="panel edit-panel" id="edit" bind:open={editOpen}>
    <summary bind:this={editSummary}>{t('entry.edit')}</summary>
    <form class="stack form" method="POST" action="?/edit">
      {#if editing}<p class="notice bad" role="alert">{t(`error.${form?.error}`)}</p>{/if}
      <input type="hidden" name="rev" value={entry.rev} />
      {#key `${entry.id}:${entry.rev}:${editing}:${draft}`}
        <CharacterFields bind:this={fields} anchor="edit-ids" exclude={entry.id} encoded={editValues.claims.some(c => c.kind === 'encoding' || (c.kind === 'relation' && c.data?.relationship === 'homograph'))} values={editIds} layout={primaryLayoutOf(editValues.claims)} glyph={editValues.glyph} bind:primary onfill={facts => filled = facts}>
          <div class="sheet">
            <CompositionField anchor="edit-composition" ids={primary} value={editComposition} scripts={scriptOptions} />
            <IdentityFields anchor="edit-identity" claims={editValues.claims} radical={editValues.radical} strokes={editValues.strokes} fill={filled} ids={primary} />
          </div>
        </CharacterFields>
        <div class="field" id="edit-description"><label for="description">{t('field.description')}</label><textarea id="description" class="input" name="description">{editValues.description ?? ''}</textarea></div>
        <div id="edit-senses"><SenseEditor claims={editValues.claims} evidence={options} fill={filled} /></div>
        <details class="filing" id="edit-filing" open>
          <summary class="section-title">{t('field.filing')}</summary>
          <div class="stack filed"><TagFields tags={data.tags} groups={data.groups} selected={valuesOf(editValues.claims, 'tag')} collections={valuesOf(editValues.claims, 'collection')} suggested={sourceTags} /></div>
        </details>
        <div class="field"><label for="summary">{t('form.summary')}</label><input id="summary" class="input" name="summary" maxlength="500" /></div>
      {/key}
      <SubmitBar sticky disabled={editing && form?.error === 'conflict'} initialDirty={editing} resetKey={`${entry.id}:${entry.rev}:${editing}:${draft}`} cancel={href(`/${recordCode(entry.id)}`)} oncancel={cancelEdit} />
    </form>
  </details>{/if}
  {#if entry.status !== 'encoded'}
  <section class="panel stack">
    <h2>{t('ready.title')}</h2>
    <ul class="checks">{#each CHECKS as check}<li class:done={ready[check]}><span class="tick" aria-hidden="true">{ready[check] ? '✓' : '○'}</span>{t(`ready.${check}`)}</li>{/each}</ul>
    <p class="sites">{#each IRG_REFERENCES as ref (ref.id)}<a class="text-link small" href={ref.href} target="_blank" rel="noopener" title="{ref.doc} ({ref.date})">{t(ref.labelKey)} ↗</a>{/each}</p>
    <div class="row ready-actions">
      <button type="button" class="button small" onclick={copyIrgRow}>{irgCopied ? `✓ ${t('entry.copied')}` : t('ready.copyTsv')}</button>
      <button type="button" class="button small" onclick={() => downloadIrg('tsv')}>{t('ready.downloadTsv')}</button>
      <button type="button" class="button small" onclick={() => downloadIrg('json')}>{t('ready.downloadJson')}</button>
      <button type="button" class="button small" disabled={preparingIrgZip} onclick={downloadIrgZip}>{preparingIrgZip ? t('ready.preparingZip') : t('ready.downloadZip')}</button>
    </div>
  </section>
  {/if}
  <section class="stack">
    {#snippet heading(toggle: Snippet)}
    <div class="row sightings-head">
      <div class="row"><h2>{t('entry.sightings')} <span class="count">{data.sightings.length}</span></h2>{#if derivedCount > 0}<span class="badge">{t('entry.derivedCount', { derived: derivedCount, total: data.sightings.length })}</span>{/if}</div>
      <div class="row">{@render toggle()}{#if !held && !stemma && data.sightings.length >= 2}<a class="text-link small" href={href(`/${recordCode(entry.id)}/links`)}>{t('links.edit')}</a>{/if}</div>
    </div>
    {#if stemma}
      <div class="panel stemma-strip">
        <div class="row stemma-head">
          <div class="row stemma-meta">
            <h3>{t('stemma.title')}</h3>
            {#if stemma.unlinkedCount > 0}<span class="badge">{t('stemma.unlinked', { count: stemma.unlinkedCount })}</span>{/if}
          </div>
          <div class="row stemma-actions">
            {#if !held}<a class="text-link small" href={href(`/${recordCode(entry.id)}/links`)}>{t('links.edit')}</a>{/if}
            <a class="text-link small" href={href(`/${recordCode(entry.id)}/stemma`)}>{t('stemma.full')} →</a>
          </div>
        </div>
        <StemmaGraph graph={stemma} mode="strip" dates={data.dates} activeSightingId={activeSighting} />
      </div>
    {/if}
    {/snippet}
    {#snippet card(sighting: Sighting)}
      {@const types = parseSightingTypes(sighting.types)}
      {@const contexts = parseContexts(sighting.contexts)}
      {@const web = sighting.url && /^https?:\/\//i.test(sighting.url) ? sighting.url : null}
      {@const copies = (sighting.source_id && data.archives.get(sighting.source_id)) || []}
      {@const otherWitnesses = new Map([...witnessBySource].filter(([, sid]) => sid !== sighting.id))}
      <article class="panel stack" id="sighting-{sighting.id}">
        <EvidencePictures pictures={sighting.media} sighting={{ id: sighting.id, rev: sighting.rev }} alt={position => pictureAlt([subject, recordCode(entry.id), sighting.title, sighting.place], position, sighting.media.length)} preparing={position => Boolean(preparing[`${sighting.id}:${position}`])} ondownload={(picture, position) => download(sighting, picture, position)} />
        {#if sighting.place}<h3>{sighting.place}</h3>{/if}
        {#if types.length || sighting.closeness || data.earliest?.sighting === sighting.id}<div class="row badges">{#if data.earliest?.sighting === sighting.id}<span class="badge earliest">{t(secondhand(sighting.closeness) ? 'entry.earliestReport' : 'entry.earliest')}</span>{/if}{#if sighting.closeness}<span class="badge closeness" title={t(`closeness.${sighting.closeness}.hint`)}>{t(`closeness.${sighting.closeness}`)}</span>{/if}{#each types as type}<span class="badge">{t(`evidence.type.${type}`)}</span>{/each}</div>{/if}
        {#if web || copies.length}
          <div class="cited">
            {#if web}<a class="text-link url" href={web} target="_blank" rel="noopener noreferrer">{web} ↗</a>{/if}
            <ArchiveLinks archives={copies} />
          </div>
        {/if}
        {#if sighting.cites.length || sighting.cited_by.length}<CitePills entryId={entry.id} cites={sighting.cites} citedBy={sighting.cited_by} dates={data.dates} />{/if}
        {#if sighting.vias.length}<ViaChain vias={sighting.vias} dates={data.dates} archives={data.archives} witnesses={otherWitnesses} pictures />{/if}
        <dl class="facts">{#each sourceFields as field}{#if sighting[field.key]}<div><dt>{t(field.label)}</dt><dd>{#if field.key === 'report_date' || field.key === 'original_date'}<EvidenceDate text={sighting[field.key]} reading={data.dates.get(sighting[field.key] ?? '')} />{:else if field.key === 'source_kind'}{kindName(sighting.source_kind)}{:else if field.key === 'publication_kind'}{t(`publicationKind.${sighting.publication_kind}`)}{:else}{sighting[field.key]}{/if}</dd></div>{/if}{/each}
          {#if contexts.length}<div><dt>{t('field.context')}</dt><dd>{contexts.map(context => t(`context.${context}`)).join(' · ')}</dd></div>{/if}
          {#if sighting.style}<div><dt>{t('field.style')}</dt><dd>{t(`style.${sighting.style}`)}</dd></div>{/if}
          <ReactionFacts by={sighting.reaction_by} where={sighting.reaction_where} />
          {#if sighting.location || (sighting.lat != null && sighting.lng != null)}
            <div>
              <dt>{t('field.location')}</dt>
              <dd>
                {#if sighting.location}{sighting.location}{/if}{#if sighting.location && sighting.lat != null && sighting.lng != null}{' · '}{/if}{#if sighting.lat != null && sighting.lng != null}<a class="text-link" href={href(`/map#s${sighting.id}`)}>{formatCoords(sighting.lat, sighting.lng)}</a>{/if}
              </dd>
            </div>
          {/if}
        </dl>
        <SourceQuotations quotes={sighting.quotes} url={sighting.url} />
        {#if sighting.note}<p class="description">{sighting.note}</p>{/if}
        {#if supportedBy(claims, sighting.id).length}
          <p class="supports"><span class="muted">{t('sighting.supports')}</span>
            {#each supportedBy(claims, sighting.id) as claim (claim.key)}<a class="supported" href="#claim-{claim.key}"><span class="kind">{t(claim.kind === 'relation' ? 'field.relatedCharacter' : `field.${claim.kind}`)}</span><span class="text">{claimLabel(claim)}</span></a>{/each}
          </p>
        {/if}
        {#if sighting.by_name}
          <p class="hint attribution">
            <span>{t('sighting.by', { name: sighting.by_name })}</span>
            {#if sighting.by_agent}<AgentBadge name={sighting.by_agent} model={sighting.by_model ?? null} standalone={sighting.by_agent === sighting.by_name} />{/if}
          </p>
        {/if}
        <div class="row">
          {#if sighting.source_id}<a class="text-link small" href={href(`/source/${sighting.source_id}`)}>{t('source.view')}</a>{/if}
          {#if !held}
            <a class="text-link small" href={href(`/${recordCode(entry.id)}/sighting/${sighting.id}/edit`)}>{t('sighting.edit')}</a>
            {#if !data.waiting}<a class="text-link small" href={href(`/new?sighting=${sighting.id}`)}>{t('sighting.addAnother')}</a>
            <a class="text-link small" href={href(`/batch?sighting=${sighting.id}`)}>{t('sighting.addSeveral')}</a>{/if}
          {/if}
          {#if !data.waiting}<a class="text-link small" href="{href(`/${recordCode(entry.id)}?about=${sighting.id}`)}#discussion">{t('sighting.discuss')}</a>
          <a class="text-link small" href={href(`/${recordCode(entry.id)}/report?sighting=${sighting.id}`)}>{t('entry.report')}</a>{/if}
        </div>
      </article>
    {/snippet}
    {#key entry.id}
      <EvidenceGroups {claims} sightings={data.sightings} {heading} {card} />
    {/key}
    {#if maySource}<div class="row"><a class="button primary" href={href(`/${recordCode(entry.id)}/sighting/new`)}>{t('entry.addSighting')}</a></div>{/if}
  </section>
  {#if data.related.length}<section class="stack" id="related"><h2>{t('entry.related')}</h2><RelatedRecords records={data.related} /></section>{/if}
  {#if !data.waiting}<Discussion entry={entry.id} comments={data.comments} sightings={data.sightings.map(sighting => sighting.id)} about={commenting && form && 'about' in form ? form.about : data.about} moderator={Boolean(data.person?.moderator)} error={commenting ? form?.error : null} draft={commenting && form && 'comment' in form ? form.comment : ''} />{/if}
</div>
{/if}
<style>
  .ivs { white-space:nowrap }
  .removed-notice p { margin: 0 }
  .added { display: flex; flex-direction: column; gap: 8px; align-self: stretch; padding-block-start: 12px; border-block-start: 1px solid var(--line); overflow-wrap: anywhere }
  .added img { max-inline-size: 100%; max-block-size: 320px; border: 1px solid var(--line); border-radius: 6px }
  .removed-notice .facts { align-self: stretch }
  .removed-notice .into { grid-column: 1 / -1; font-size: 1.25em }
  .removed-notice .into dt { font-size: 13px }
  .removed-notice .why { grid-column: 1 / -1 }
  .removed-notice dd p { overflow-wrap: anywhere }
  .heading { display:flex; flex-wrap:wrap; align-items:flex-start; justify-content:space-between; gap:12px 16px }
  .head { display:flex; align-items:center; justify-content:space-between; gap:12px }
  .line { display:flex; align-items:flex-start; gap:6px } .line .description { margin:0; min-width:0 }
  .senses { position:relative; display:flex; flex-direction:column; gap:8px } .senses > .pen { position:absolute; inset-block-start:-2px; inset-inline-end:0 }
  dt :global(.pencil) { margin-inline-start:4px; vertical-align:-6px }
  summary { cursor:pointer; font-weight:600 } .form { margin-top:18px }
  .edit-panel { --submit-bar-bg:var(--surface); --submit-bar-bleed-x:20px; --submit-bar-bleed-bottom:20px; --submit-bar-radius:9px }
  .sheet { display:flex; flex-direction:column; gap:10px; padding-top:10px; border-top:1px dashed var(--line) } .filed { margin-top:14px }
  .count { font-variant-numeric:tabular-nums; color:var(--muted) }
  .back { align-self:start; color:var(--muted) } .title { gap:8px } .code { font-variant-numeric:tabular-nums } .code-name { margin-inline-start:6px; font-weight:400; color:var(--muted) } .panel { padding:20px; border:1px solid var(--line); border-radius:10px; background:var(--surface) }
  h3 { font-size:14px; font-weight:600 }
  .identity { display:flex; flex-wrap:wrap; align-items:center; gap:12px 18px; min-width:0 }
  .pictured { display:grid; grid-template:100% / 100%; place-items:center; width:160px; aspect-ratio:1; overflow:hidden; border-radius:6px; background:var(--surface-tile) }
  .pictured img { max-width:100%; max-height:100%; object-fit:contain }
  .hand-hero { display:grid; place-items:center; width:160px; aspect-ratio:1; padding:8px; border:1px solid var(--line); border-radius:6px; background:var(--surface-tile); color:var(--ink) }
  /* The description drawn in each style the site composes, side by side, in place of one plate. */
  .forms { display:flex; flex-wrap:wrap; align-items:flex-start; gap:14px 22px; min-width:0; margin:0; padding:0; list-style:none }
  .form { display:flex; flex-direction:column; gap:6px; min-width:0 }
  .styles { --face-size:96px; display:flex; flex-wrap:wrap; gap:10px; margin:0; padding:0; list-style:none }
  .sequence { display:flex; flex-wrap:wrap; align-items:center; gap:4px 8px; margin:0; font-size:22px; line-height:1.35 }
  .form + .form .sequence { font-size:16px; color:var(--muted) }
  .sequence .secondary { font-size:16px; color:var(--muted) }
  .levels { display:flex; flex-wrap:wrap; align-items:center; gap:6px 10px; margin:0; font-size:15px }
  .level { display:inline-flex; align-items:center; gap:6px; padding:2px 3px 2px 8px; border:1px solid var(--line); border-radius:8px; background:var(--surface-sunken, var(--surface)) }
  .level .ids { user-select:text; color:var(--ink) }
  .level-label { font-size:11.5px; font-weight:500; color:var(--muted) }
  .form :global(.report) { align-self:flex-start }
  .sites { display:flex; flex-wrap:wrap; gap:4px 12px; margin:0 } dd .sites { margin-top:4px }
  .others { display:flex; flex-wrap:wrap; align-items:center; gap:6px 8px; min-width:0 }
  .alt { display:inline-flex; align-items:center; gap:8px; max-width:100%; padding:2px 10px; border:1px solid var(--line); border-radius:999px; background:none; font:inherit; font-size:13px; color:var(--ink); cursor:pointer }
  .alt:hover, .alt:focus-visible { border-color:var(--accent); color:var(--accent) }
  .ids-text { overflow-wrap:anywhere } .alt-add { flex:none; color:var(--muted) } .alt:hover .alt-add { color:inherit }
  .formation { display:flex; flex-wrap:wrap; align-items:center; gap:6px 8px } .formation .label { color:var(--muted); font-size:12px; font-weight:400 }
  .method { font-weight:600 }
  .part { display:inline-flex; flex-wrap:wrap; align-items:center; gap:4px; padding:1px 8px; border:1px solid var(--role-line, var(--line)); border-radius:999px; background:var(--role-bg, transparent); color:var(--role-ink, var(--muted)); font-size:12.5px }
  .part[data-role="semantic"] { --role-ink:var(--role-semantic-ink); --role-bg:var(--role-semantic-bg); --role-line:var(--role-semantic-line) }
  .part[data-role="phonetic"] { --role-ink:var(--role-phonetic-ink); --role-bg:var(--role-phonetic-bg); --role-line:var(--role-phonetic-line) }
  .part[data-role="symbol"] { --role-ink:var(--role-symbol-ink); --role-bg:var(--role-symbol-bg); --role-line:var(--role-symbol-line) }
  .part[data-role="initial"] { --role-ink:var(--role-initial-ink); --role-bg:var(--role-initial-bg); --role-line:var(--role-initial-line) }
  .part[data-role="final"] { --role-ink:var(--role-final-ink); --role-bg:var(--role-final-bg); --role-line:var(--role-final-line) }
  .part[data-role="custom"] { --role-ink:var(--role-custom-ink); --role-bg:var(--role-custom-bg); --role-line:var(--role-custom-line) }
  .part-link:hover, .part-link:focus-visible { border-color:var(--role-ink, var(--accent)); color:var(--role-ink, var(--accent)); box-shadow:inset 0 0 0 1px var(--role-ink, var(--accent)) }
  .part-glyph { color:var(--role-ink, var(--ink)); font-weight:600 }
  .part-func { padding:0 6px; border-radius:999px; background:var(--surface); color:var(--role-ink, var(--accent)); font-size:11.5px }
  .part-script { padding:0 6px; border-radius:999px; border:1px solid var(--line); color:var(--muted); font-size:11.5px }
  .color-swatch { inline-size:10px; block-size:10px; border-radius:50%; background:linear-gradient(135deg, var(--role-semantic-ink) 50%, var(--role-phonetic-ink) 50%); flex:none }
  :global(.color-toggle[aria-checked="false"]) .color-swatch { background:var(--muted) }
  @media (forced-colors: active) {
    :global(.color-toggle[aria-checked="true"]) { border:2px solid Highlight; outline:1px solid Highlight }
    .color-swatch { forced-color-adjust:none; border:1px solid CanvasText; background:Canvas }
    :global(.color-toggle[aria-checked="true"]) .color-swatch { background:Highlight }
  }
  .description { white-space:pre-wrap; overflow-wrap:anywhere } .badges { gap:6px }
  .chips { display:flex; flex-wrap:wrap; align-items:center; gap:6px } .chip-link { padding:2px 10px; border:1px solid var(--line); border-radius:999px; font-size:13px } .chip-link:hover { border-color:var(--accent); color:var(--accent) } .chips .tag-chip:hover { filter: brightness(0.95) }
  .marks { display:flex; flex-wrap:wrap; gap:6px; margin:0; padding:0; list-style:none } .marks a:hover { text-decoration:underline }
  .facts { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(145px,100%),1fr)); gap:12px; margin:0 } .facts:empty { display:none }
  .docs { display:flex; flex-direction:column; gap:2px; margin:0; padding:0; list-style:none }
  .docs li { display:flex; flex-wrap:wrap; align-items:baseline; gap:2px 6px }
  dt { color:var(--muted); font-size:12px } dd { margin:2px 0 0; overflow-wrap:anywhere }
  .radicals { display:flex; flex-wrap:wrap; align-items:baseline; gap:6px }
  .character { font-size:20px; line-height:1.3 } .character.encoded { font-family:inherit; vertical-align:middle }
  .supports { display:flex; flex-wrap:wrap; align-items:baseline; gap:6px; margin:0; min-width:0 }
  .supported { display:inline-flex; align-items:baseline; gap:6px; min-width:0; max-width:100%; padding:1px 9px; border:1px solid var(--line); border-radius:999px; font-size:12.5px } .supported:hover { border-color:var(--accent); color:var(--accent) }
  .supported .kind { flex:none; color:var(--muted); font-size:11.5px } .supported .text { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
  article:target { outline:2px solid var(--accent); outline-offset:2px } article { scroll-margin-block:16px }
  .checks { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr)); gap:6px 16px; margin:0; padding:0; list-style:none; color:var(--muted) }
  .checks li { display:flex; gap:8px } .checks li.done { color:var(--ink) } .checks li.done .tick { color:var(--good) } .tick { flex:none; width:1em; text-align:center }
  .button.small { min-height:32px; padding:4px 10px; font-size:12.5px }
  .url { overflow-wrap:anywhere }
  .cited { display:flex; flex-direction:column; align-items:start; gap:4px; min-width:0 }
  @media(max-width:700px) { .panel { padding:16px } .edit-panel { --submit-bar-bleed-x:16px; --submit-bar-bleed-bottom:16px } .styles { --face-size:64px; gap:8px } }
  .first-seen { align-self:center; font-size:13px; color:var(--muted); font-variant-numeric:tabular-nums; text-decoration:underline; text-decoration-color:var(--line-strong); text-underline-offset:3px }
  .first-seen:hover { color:var(--ink) }
  .badge.earliest { background:var(--accent-light); color:var(--accent) }
  .import-bar { display:flex; flex-wrap:wrap; align-items:center; gap:6px 10px; font-size:12.5px }
  .import-info { display:flex; flex-wrap:wrap; align-items:center; gap:6px 10px; min-width:0 }
  .import-bar .review { display:flex; align-items:center; gap:10px }
  .import-label { color:var(--muted) }
  .badge.planned { background:none; box-shadow:inset 0 0 0 1px var(--accent); color:var(--accent); text-decoration:none }
  .badge.closeness { background:none; box-shadow:inset 0 0 0 1px var(--line) }
  .attribution { display:flex; flex-wrap:wrap; align-items:center; gap:6px }
  .sightings-head { justify-content:space-between; align-items:baseline }
  .stemma-strip { display:flex; flex-direction:column; gap:10px; padding:14px 16px }
  .stemma-head { justify-content:space-between; align-items:baseline }
  .stemma-meta, .stemma-actions { gap:10px }
  .shape-codes { display:flex; flex-wrap:wrap; gap:6px; margin-top:4px }
  .shape-pill { display:inline-flex; align-items:baseline; gap:6px; padding:2px 8px; border:1px solid var(--line-strong); border-radius:999px; font-size:12.5px; color:var(--ink); text-decoration:none }
  .shape-pill.derived { border-style:dashed; border-color:var(--line) }
  .shape-pill:hover { border-color:var(--accent); color:var(--accent) }
  .shape-method { color:var(--muted); font-size:11.5px }
</style>

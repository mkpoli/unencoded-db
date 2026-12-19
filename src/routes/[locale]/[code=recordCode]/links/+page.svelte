<script lang="ts">
  import { untrack } from 'svelte'
  import EvidenceDate from '$lib/components/EvidenceDate.svelte'
  import Seo from '$lib/components/Seo.svelte'
  import StemmaGraph from '$lib/components/StemmaGraph.svelte'
  import SubmitBar from '$lib/components/SubmitBar.svelte'
  import { recordCode } from '$lib/code'
  import { applyDraftToSightings, initialLinkDraft, sortSightingsChronologically, type LinkBoardDraft } from '$lib/entry-links'
  import { CITE_KINDS, datesOriginal, type CiteKind } from '$lib/scripts'
  import { buildEntryStemma } from '$lib/stemma'
  import { href, media, t } from '$lib/t'

  let { data, form } = $props()
  const code = $derived(recordCode(data.id))
  const title = $derived(t('links.pageTitle', { id: code }))
  const ordered = $derived(sortSightingsChronologically(data.sightings, data.dates))
  const ownIds = $derived(new Set(data.sightings.map(sighting => sighting.id)))

  let draft = $state<LinkBoardDraft>(untrack(() => ({ ...initialLinkDraft(data.sightings), ...(form?.draft ?? {}) })))
  $effect(() => {
    if (form?.draft) draft = { ...initialLinkDraft(data.sightings), ...form.draft }
  })

  const previewSightings = $derived(applyDraftToSightings(data.sightings, draft))
  const previewStemma = $derived(buildEntryStemma(data.id, previewSightings, data.dates))

  function sightingDate(sighting: { original_date: string | null; report_date: string | null; closeness?: string | null }) {
    return (datesOriginal(sighting.closeness) ? sighting.original_date : null) ?? sighting.report_date
  }

  function toggleEdge(sightingId: number, targetId: number, checked: boolean) {
    const row = draft[sightingId] ?? { edges: {}, cross: '', crossKind: 'quotes' as CiteKind, crossNote: '' }
    const nextEdges = { ...row.edges }
    if (checked) {
      if (!nextEdges[targetId]) nextEdges[targetId] = { kind: 'quotes', note: '' }
    } else {
      delete nextEdges[targetId]
    }
    draft = { ...draft, [sightingId]: { ...row, edges: nextEdges } }
  }

  function setEdgeKind(sightingId: number, targetId: number, kind: CiteKind) {
    const row = draft[sightingId]
    if (!row?.edges[targetId]) return
    draft = {
      ...draft,
      [sightingId]: {
        ...row,
        edges: { ...row.edges, [targetId]: { ...row.edges[targetId], kind } },
      },
    }
  }

  function setEdgeNote(sightingId: number, targetId: number, note: string) {
    const row = draft[sightingId]
    if (!row?.edges[targetId]) return
    draft = {
      ...draft,
      [sightingId]: {
        ...row,
        edges: { ...row.edges, [targetId]: { ...row.edges[targetId], note } },
      },
    }
  }
</script>

<Seo {title} />
<div class="page narrow stack">
  <div class="top">
    <a class="text-link back" href={href(`/${code}`)}>← {t('history.back')}</a>
    <h1 class="heading"><span>{title}</span>{#if data.entry.ids}<span class="ids muted">{data.entry.ids}</span>{/if}</h1>
  </div>

  {#if form?.error}
    <p class="notice bad" role="alert">{t(`error.${form.error}`)}</p>
  {/if}

  {#if previewStemma}
    <section class="panel stack preview">
      <div class="row preview-head">
        <h2>{t('links.preview')}</h2>
        <span class="badge">{t('stemma.edges', { count: previewStemma.edges.length })}</span>
      </div>
      <StemmaGraph graph={previewStemma} mode="strip" dates={data.dates} />
    </section>
  {/if}

  {#if ordered.length}
    <form class="stack" method="POST">
      {#each ordered as sighting (sighting.id)}
        {@const row = draft[sighting.id] ?? { edges: {}, cross: '', crossKind: 'quotes', crossNote: '' }}
        {@const date = sightingDate(sighting)}
        {@const siblings = ordered.filter(other => other.id !== sighting.id)}
        {@const crossWitnesses = sighting.cites.filter(cite => cite.status === 'witness' && cite.target && !ownIds.has(cite.target.id))}
        <section class="panel stack sighting-row">
          <input type="hidden" name="rev_{sighting.id}" value={sighting.rev} />
          <h2 class="row row-head">
            {#if sighting.media[0]?.thumb_key}
              <img class="thumb" src={media(sighting.media[0].thumb_key)} width="32" height="32" alt="" loading="lazy" decoding="async" />
            {/if}
            <span class="sid">#{sighting.id}</span>
            <span class="sname">{sighting.title || sighting.place || `#${sighting.id}`}</span>
            {#if date}<span class="year"><EvidenceDate text={date} reading={data.dates.get(date)} linked={false} /></span>{/if}
          </h2>

          {#if siblings.length || crossWitnesses.length}
            <div class="stack group">
              <span class="label">{t('field.cites')}</span>
              <div class="chips">
                {#each siblings as other (other.id)}
                  {@const edge = row.edges[other.id]}
                  {@const checked = Boolean(edge)}
                  {@const otherDate = sightingDate(other)}
                  <div class="chip-wrap" class:checked>
                    <label class="chip">
                      <input
                        type="checkbox"
                        name="cite_{sighting.id}"
                        value={other.id}
                        {checked}
                        onchange={event => toggleEdge(sighting.id, other.id, event.currentTarget.checked)}
                      />
                      <span class="chip-id">#{other.id}</span>
                      <span class="chip-name">{other.title || other.place || `#${other.id}`}</span>
                      {#if otherDate}<span class="chip-year"><EvidenceDate text={otherDate} reading={data.dates.get(otherDate)} linked={false} /></span>{/if}
                    </label>
                    <select
                      class="kind-select"
                      name="kind_{sighting.id}_{other.id}"
                      aria-label={t('field.citeKind')}
                      value={edge?.kind ?? 'quotes'}
                      onchange={event => setEdgeKind(sighting.id, other.id, event.currentTarget.value as CiteKind)}
                    >
                      {#each CITE_KINDS as kind}
                        <option value={kind}>{t(`cite.kind.${kind}`)}</option>
                      {/each}
                    </select>
                    {#if checked && edge?.kind === 'derived'}
                      <input
                        class="note-input"
                        name="note_{sighting.id}_{other.id}"
                        placeholder={t('field.citeNote')}
                        maxlength="5000"
                        required
                        value={edge.note}
                        oninput={event => setEdgeNote(sighting.id, other.id, event.currentTarget.value)}
                      />
                    {/if}
                  </div>
                {/each}
                {#each crossWitnesses as cite (cite.target!.id)}
                  {@const target = cite.target!}
                  {@const edge = row.edges[target.id]}
                  {@const checked = Boolean(edge)}
                  {@const targetDate = target.original_date ?? target.report_date}
                  <div class="chip-wrap cross" class:checked>
                    <label class="chip">
                      <input
                        type="checkbox"
                        name="cite_{sighting.id}"
                        value={target.id}
                        {checked}
                        onchange={event => toggleEdge(sighting.id, target.id, event.currentTarget.checked)}
                      />
                      <span class="code">{recordCode(target.entry_id)}</span>
                      <span class="chip-id">#{target.id}</span>
                      <span class="chip-name">{target.title || target.place || `#${target.id}`}</span>
                      {#if targetDate}<span class="chip-year"><EvidenceDate text={targetDate} reading={data.dates.get(targetDate)} linked={false} /></span>{/if}
                    </label>
                    {#if checked && edge}
                      <select
                        class="kind-select"
                        name="kind_{sighting.id}_{target.id}"
                        aria-label={t('field.citeKind')}
                        value={edge.kind}
                        onchange={event => setEdgeKind(sighting.id, target.id, event.currentTarget.value as CiteKind)}
                      >
                        {#each CITE_KINDS as kind}
                          <option value={kind}>{t(`cite.kind.${kind}`)}</option>
                        {/each}
                      </select>
                      {#if edge.kind === 'derived'}
                        <input
                          class="note-input"
                          name="note_{sighting.id}_{target.id}"
                          placeholder={t('field.citeNote')}
                          maxlength="5000"
                          required
                          value={edge.note}
                          oninput={event => setEdgeNote(sighting.id, target.id, event.currentTarget.value)}
                        />
                      {/if}
                    {/if}
                  </div>
                {/each}
              </div>
            </div>
          {/if}

          <div class="cross-add">
            <label class="label" for="cross-{sighting.id}">{t('links.crossRecord')}</label>
            <div class="cross-controls">
              <input
                id="cross-{sighting.id}"
                class="input cross-input"
                name="cross_{sighting.id}"
                placeholder={t('field.citeSightingPlaceholder')}
                autocorrect="off"
                autocapitalize="none"
                spellcheck="false"
                bind:value={draft[sighting.id].cross}
              />
              <select
                class="input cross-kind"
                name="cross_kind_{sighting.id}"
                aria-label={t('field.citeKind')}
                bind:value={draft[sighting.id].crossKind}
              >
                {#each CITE_KINDS as kind}
                  <option value={kind}>{t(`cite.kind.${kind}`)}</option>
                {/each}
              </select>
              {#if draft[sighting.id]?.crossKind === 'derived'}
                <input
                  class="input cross-note"
                  name="cross_note_{sighting.id}"
                  placeholder={t('field.citeNote')}
                  maxlength="5000"
                  required={Boolean(draft[sighting.id]?.cross.trim())}
                  bind:value={draft[sighting.id].crossNote}
                />
              {/if}
            </div>
          </div>
        </section>
      {/each}

      <div class="panel stack">
        <div class="field">
          <label for="summary">{t('form.summary')}</label>
          <input id="summary" class="input" name="summary" maxlength="500" value={form?.summary ?? ''} />
        </div>
      </div>

      <SubmitBar label={t('form.save')} cancel={href(`/${code}`)} initialDirty={Boolean(form?.error)} sticky />
    </form>
  {:else}
    <section class="panel"><p class="muted">{t('links.empty')}</p></section>
  {/if}
</div>

<style>
  .top { display: flex; flex-direction: column; gap: 6px }
  .back { align-self: start; color: var(--muted) }
  .heading { display: flex; flex-wrap: wrap; align-items: baseline; gap: 10px }
  .ids { font-weight: 400 }
  .panel { padding: 18px 20px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface) }
  .preview { gap: 10px; padding: 14px 16px }
  .preview-head { justify-content: space-between; align-items: baseline }
  .preview-head h2 { font-size: 14px; font-weight: 600 }
  .sighting-row { margin: 0; gap: 12px }
  .row-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 0; font-weight: 600; font-size: 15px }
  .thumb { flex: none; width: 32px; height: 32px; border-radius: 6px; object-fit: cover; background: var(--surface-tile) }
  .sid { color: var(--muted); font-size: 13px; font-weight: 500; font-variant-numeric: tabular-nums }
  .year { color: var(--muted); font-size: 12.5px; font-weight: 400; font-variant-numeric: tabular-nums }
  .group { gap: 8px }
  .label { font-size: 12.5px; color: var(--muted); font-weight: 500 }
  .chips { display: flex; flex-wrap: wrap; gap: 8px }
  .chip-wrap { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 3px 10px 3px 8px; border: 1px solid var(--line); border-radius: 999px; background: var(--surface-sunken); transition: border-color .15s, background .15s }
  .chip-wrap:hover { border-color: var(--line-strong) }
  .chip-wrap.checked, .chip-wrap:has(.chip input:checked) { border-color: var(--accent); background: var(--accent-light) }
  .chip-wrap:not(:has(.chip input:checked)) .kind-select { display: none }
  .chip { display: inline-flex; align-items: center; gap: 6px; min-block-size: 28px; cursor: pointer; font-size: 13px }
  .chip input { margin: 0; accent-color: var(--accent) }
  .chip-id, .chip-year { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums }
  .code { padding: 0 5px; border-radius: 4px; background: var(--surface); color: var(--accent); font-size: 11px; font-variant-numeric: tabular-nums }
  .kind-select { padding: 2px 6px; border: 1px solid var(--line-strong); border-radius: 999px; background: var(--surface); color: var(--ink); font: inherit; font-size: 12px }
  .note-input { min-width: 12rem; padding: 2px 8px; border: 1px solid var(--line-strong); border-radius: 6px; background: var(--surface); color: var(--ink); font: inherit; font-size: 12.5px }
  .cross-add { display: flex; flex-direction: column; gap: 6px; padding-top: 8px; border-top: 1px solid var(--line) }
  .cross-controls { display: flex; flex-wrap: wrap; gap: 8px; align-items: center }
  .cross-input { flex: 1 1 12rem; min-width: 0; max-width: 18rem }
  .cross-kind { flex: 0 1 auto; width: auto }
  .cross-note { flex: 1 1 14rem; min-width: 0 }
  @media (max-width: 700px) { .panel { padding: 14px 16px } }
</style>

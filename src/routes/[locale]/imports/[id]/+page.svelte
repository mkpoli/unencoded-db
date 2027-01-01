<script lang="ts">
  import { page } from '$app/state'
  import IdsGlyph from '$lib/components/IdsGlyph.svelte'
  import Seo from '$lib/components/Seo.svelte'
  import { recordCode, recordPath } from '$lib/code'
  import { POSTPONE_REASONS, type PostponeReason } from '$lib/postpone'
  import { RETIRE_REASONS, type RetireReason } from '$lib/retire'
  import { day, href, media, t } from '$lib/t'
  let { data, form } = $props()
  let openPanel = $state<{ kind: 'refuse' | 'postpone'; id: number } | null>(null)
  let refuseReason = $state<RetireReason>('invalid')
  let refuseNote = $state('')
  let postponeReasonValue = $state<PostponeReason>('ids_wrong')
  let postponeNote = $state('')
  let selected = $state<number[]>([])

  const selectableIds = $derived(data.entries.filter(record => record.awaitingReview).map(record => record.id))
  const selectedSet = $derived(new Set(selected))
  const allSelected = $derived(selectableIds.length > 0 && selectableIds.every(id => selectedSet.has(id)))
  const someSelected = $derived(selected.length > 0 && !allSelected)

  $effect(() => {
    const valid = new Set(selectableIds)
    const next = selected.filter(id => valid.has(id))
    if (next.length !== selected.length) selected = next
  })

  $effect(() => {
    if (form?.entry) {
      const action = 'action' in form && form.action === 'postpone' ? 'postpone' : 'refuse'
      openPanel = { kind: action, id: form.entry }
      if (action === 'postpone') {
        if ('reason' in form && form.reason) postponeReasonValue = form.reason as PostponeReason
        if ('note' in form && typeof form.note === 'string') postponeNote = form.note
      } else {
        if ('reason' in form && form.reason) refuseReason = form.reason as RetireReason
        if ('note' in form && typeof form.note === 'string') refuseNote = form.note
      }
    }
  })

  function formAction(name: 'review' | 'batchReview' | 'postpone' | 'unpostpone' | 'refuse' | 'restore') {
    const params = new URLSearchParams()
    const view = page.url.searchParams.get('view')
    const after = page.url.searchParams.get('after')
    if (view) params.set('view', view)
    if (after) params.set('after', after)
    const qs = params.toString()
    return qs ? `?/${name}&${qs}` : `?/${name}`
  }

  function toggleRefuse(id: number) {
    if (openPanel?.kind === 'refuse' && openPanel.id === id) {
      openPanel = null
    } else {
      openPanel = { kind: 'refuse', id }
      refuseReason = 'invalid'
      refuseNote = ''
    }
  }

  function togglePostpone(id: number) {
    if (openPanel?.kind === 'postpone' && openPanel.id === id) {
      openPanel = null
    } else {
      openPanel = { kind: 'postpone', id }
      postponeReasonValue = 'ids_wrong'
      postponeNote = ''
    }
  }

  function toggleRow(id: number, checked: boolean) {
    if (checked) {
      if (!selectedSet.has(id)) selected = [...selected, id]
    } else {
      selected = selected.filter(item => item !== id)
    }
  }

  function toggleAll(checked: boolean) {
    selected = checked ? [...selectableIds] : []
  }
</script>

<Seo title={data.batch.name} />
<div class="page stack">
  <a class="text-link back" href={href('/imports')}>← {t('imports.title')}</a>
  <div class="heading stack">
    <h1>{data.batch.name}</h1>
    <div class="meta row">
      <time datetime={data.batch.created_at}>{day(data.batch.created_at)}</time>
      {#if data.batch.by_name}<span aria-hidden="true">·</span><span>{data.batch.by_name}</span>{/if}
      <span aria-hidden="true">·</span>
      <span class="badge">{t('imports.pendingCount', { n: data.pendingCount })}</span>
      <span>{t('imports.totalCount', { n: data.batch.total })}</span>
      {#if data.postponedCount > 0}
        <span aria-hidden="true">·</span>
        <span class="badge postponed-badge">{t('imports.postponedCount', { n: data.postponedCount })}</span>
      {/if}
      {#if data.rejectedCount > 0}
        <span aria-hidden="true">·</span>
        <span class="badge rejected-badge">{t('imports.rejectedCount', { n: data.rejectedCount })}</span>
      {/if}
    </div>
  </div>
  <nav class="tabs row" aria-label={t('imports.title')}>
    <a class="chip" class:on={data.view === 'pending'} aria-current={data.view === 'pending' ? 'page' : undefined} href={href(`/imports/${data.batch.id}`)}>
      {t('review.awaiting')} <span class="n">{data.pendingCount}</span>
    </a>
    <a class="chip" class:on={data.view === 'postponed'} aria-current={data.view === 'postponed' ? 'page' : undefined} href={href(`/imports/${data.batch.id}?view=postponed`)}>
      {t('imports.postponed')} <span class="n">{data.postponedCount}</span>
    </a>
    <a class="chip" class:on={data.view === 'all'} aria-current={data.view === 'all' ? 'page' : undefined} href={href(`/imports/${data.batch.id}?view=all`)}>
      {t('imports.allRecords')} <span class="n">{data.batch.total}</span>
    </a>
    <a class="chip" class:on={data.view === 'rejected'} aria-current={data.view === 'rejected' ? 'page' : undefined} href={href(`/imports/${data.batch.id}?view=rejected`)}>
      {t('imports.rejected')} <span class="n">{data.rejectedCount}</span>
    </a>
  </nav>
  {#if form?.error}
    <p class="notice bad" role="alert">{t(`error.${form.error}`)}</p>
  {/if}
  {#if data.view === 'rejected'}
    {#if data.rejected.length}
      <ul class="records">
        {#each data.rejected as record (record.id)}
          <li class="record rejected-row">
            <a class="plates" href={href(recordPath(record.id))} aria-label={t('entry.record', { id: recordCode(record.id) })}>
              <span class="plate">
                {#if record.ids}<IdsGlyph ids={record.ids} layout={record.layout} path={data.glyphs?.[record.id]} />
                {:else}<span class="blank">{t('browse.noImage')}</span>{/if}
              </span>
            </a>
            <div class="info">
              <div class="row about">
                <a class="code" href={href(recordPath(record.id))}>{recordCode(record.id)}</a>
                {#if record.ids}<span class="ids">{record.ids}</span>{/if}
              </div>
              <div class="row badges">
                <span class="badge rejected-badge">{t('imports.rejected')}</span>
                {#if record.reason}<span class="badge">{t(`retired.reason.${record.reason}`)}</span>{/if}
                {#if record.retired_by_name}<span class="count">{record.retired_by_name}</span>{/if}
                {#if record.retired_at}<span class="count">{day(record.retired_at)}</span>{/if}
              </div>
              {#if record.note}<p class="note">{record.note}</p>{/if}
            </div>
            {#if !data.hold && record.canRestore}
              <form class="action" method="POST" action={formAction('restore')}>
                <input type="hidden" name="entry" value={record.id} />
                <button class="button small" type="submit">{t('imports.restore')}</button>
              </form>
            {/if}
          </li>
        {/each}
      </ul>
    {:else}
      <p class="empty muted">{t('imports.emptyRejected')}</p>
    {/if}
  {:else if data.entries.length}
    {#if !data.hold && selectableIds.length > 0}
      <div class="bulk-bar row">
        <label class="select-all row">
          <input
            type="checkbox"
            checked={allSelected}
            indeterminate={someSelected}
            onchange={(event) => toggleAll(event.currentTarget.checked)}
          />
          <span>{t('imports.selectAllPage')}</span>
        </label>
        {#if selected.length > 0}
          <span class="count">{t('imports.selectedCount', { n: selected.length })}</span>
        {/if}
        <form class="bulk-action" method="POST" action={formAction('batchReview')}>
          <input type="hidden" name="view" value={data.view} />
          {#each selected as id (id)}
            <input type="hidden" name="entry" value={id} />
          {/each}
          <button class="button small" class:primary={selected.length > 0} type="submit" disabled={selected.length === 0}>
            {t('imports.batchMarkReviewed')}
          </button>
        </form>
      </div>
    {/if}
    <ul class="records">
      {#each data.entries as record (record.id)}
        <li class="record" class:selected-row={selectedSet.has(record.id)}>
          {#if !data.hold && selectableIds.length > 0}
            {#if record.awaitingReview}
              <input
                class="row-check"
                type="checkbox"
                checked={selectedSet.has(record.id)}
                aria-label={t('imports.selectRecord', { id: recordCode(record.id) })}
                onchange={(event) => toggleRow(record.id, event.currentTarget.checked)}
              />
            {:else}
              <span class="row-check-spacer" aria-hidden="true"></span>
            {/if}
          {/if}
          <a class="plates" href={href(recordPath(record.id))} aria-label={t('entry.record', { id: recordCode(record.id) })}>
            <span class="plate">
              {#if record.ids}<IdsGlyph ids={record.ids} layout={record.layout} path={data.glyphs?.[record.id]} />
              {:else if record.cover_key}<img src={media(record.cover_key)} alt="" loading="lazy" decoding="async" />
              {:else}<span class="blank">{t('browse.noImage')}</span>{/if}
            </span>
            {#if record.ids && record.cover_key}
              <span class="plate"><img src={media(record.cover_key)} alt="" loading="lazy" decoding="async" /></span>
            {/if}
          </a>
          <div class="info">
            <div class="row about">
              <a class="code" href={href(recordPath(record.id))}>{recordCode(record.id)}</a>
              {#if record.ids}<span class="ids">{record.ids}</span>{/if}
            </div>
            <div class="row badges">
              {#if record.status}<span class="badge {record.status}">{t(`browse.${record.status}`)}</span>{/if}
              {#if record.postponed}
                <span class="badge postponed-badge">{t('imports.postponed')}</span>
                {#if record.postponed_reason}
                  <span class="badge">{t(`imports.postponeReason.${record.postponed_reason}`)}</span>
                {/if}
                {#if record.postponed_by_name}<span class="count">{record.postponed_by_name}</span>{/if}
                {#if record.postponed_at}<span class="count">{day(record.postponed_at)}</span>{/if}
              {:else if record.awaitingReview}
                <span class="badge">{t('review.awaiting')}</span>
              {:else if record.reviewed}
                <span class="badge">{t('review.reviewed')}</span>
              {/if}
              <span class="count">{t(record.sightings === 1 ? 'browse.sighting' : 'browse.sightings', { n: record.sightings })}</span>
            </div>
            {#if record.postponed && record.postponed_note}
              <p class="note">{record.postponed_note}</p>
            {/if}
          </div>
          {#if !data.hold && (record.awaitingReview || record.reviewed || data.canRefuse)}
            <div class="actions row">
              {#if record.awaitingReview || record.reviewed}
                <form method="POST" action={formAction('review')}>
                  <input type="hidden" name="entry" value={record.id} />
                  <input type="hidden" name="reviewed" value={record.awaitingReview ? '1' : '0'} />
                  <input type="hidden" name="view" value={data.view} />
                  <button class="button small" type="submit">
                    {t(record.awaitingReview ? 'review.markReviewed' : 'review.unmark')}
                  </button>
                </form>
              {/if}
              {#if record.postponed}
                <form method="POST" action={formAction('unpostpone')}>
                  <input type="hidden" name="entry" value={record.id} />
                  <input type="hidden" name="view" value={data.view} />
                  <button class="button small" type="submit">{t('imports.unpostpone')}</button>
                </form>
              {:else if record.awaitingReview}
                <button
                  class="button small warn"
                  type="button"
                  aria-expanded={openPanel?.kind === 'postpone' && openPanel.id === record.id}
                  onclick={() => togglePostpone(record.id)}
                >
                  {t('imports.postpone')}
                </button>
              {/if}
              {#if data.canRefuse}
                <button
                  class="button small danger"
                  type="button"
                  aria-expanded={openPanel?.kind === 'refuse' && openPanel.id === record.id}
                  onclick={() => toggleRefuse(record.id)}
                >
                  {t('imports.refuse')}
                </button>
              {/if}
            </div>
          {/if}
          {#if !data.hold && record.awaitingReview && !record.postponed && openPanel?.kind === 'postpone' && openPanel.id === record.id}
            <form class="inline-panel row" method="POST" action={formAction('postpone')}>
              <input type="hidden" name="entry" value={record.id} />
              <input type="hidden" name="view" value={data.view} />
              <select class="input small" name="reason" aria-label={t('imports.postponeReasonLabel')} bind:value={postponeReasonValue}>
                {#each POSTPONE_REASONS as reason (reason)}
                  <option value={reason}>{t(`imports.postponeReason.${reason}`)}</option>
                {/each}
              </select>
              <input
                class="input small note-input"
                type="text"
                name="note"
                maxlength="500"
                required={postponeReasonValue === 'other'}
                placeholder={t('imports.postponeNotePlaceholder')}
                bind:value={postponeNote}
              />
              <button class="button small warn" type="submit">{t('imports.postponeConfirm')}</button>
              <button class="button small" type="button" onclick={() => openPanel = null}>{t('form.cancel')}</button>
            </form>
          {/if}
          {#if !data.hold && data.canRefuse && openPanel?.kind === 'refuse' && openPanel.id === record.id}
            <form class="inline-panel row" method="POST" action={formAction('refuse')}>
              <input type="hidden" name="entry" value={record.id} />
              <input type="hidden" name="rev" value={record.rev} />
              <input type="hidden" name="view" value={data.view} />
              <select class="input small" name="reason" aria-label={t('retired.kind')} bind:value={refuseReason}>
                {#each RETIRE_REASONS as reason (reason)}
                  <option value={reason}>{t(`retired.reason.${reason}`)}</option>
                {/each}
              </select>
              <input
                class="input small note-input"
                type="text"
                name="note"
                maxlength="500"
                required={refuseReason === 'other'}
                placeholder={t('imports.refuseNotePlaceholder')}
                bind:value={refuseNote}
              />
              <button class="button small danger" type="submit">{t('imports.refuseConfirm')}</button>
              <button class="button small" type="button" onclick={() => openPanel = null}>{t('form.cancel')}</button>
            </form>
          {/if}
        </li>
      {/each}
    </ul>
  {:else}
    <p class="empty muted">
      {t(data.view === 'pending' ? 'imports.emptyPending' : data.view === 'postponed' ? 'imports.emptyPostponed' : 'imports.emptyRecords')}
    </p>
  {/if}
  {#if data.next !== null}
    <a class="button more" href={data.view === 'pending' ? `?after=${data.next}` : `?view=${data.view}&after=${data.next}`}>{t('browse.more')}</a>
  {/if}
</div>

<style>
  .back { align-self: start; color: var(--muted) }
  .heading { gap: 8px }
  .meta { font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums }
  .tabs { gap: 4px }
  .tabs .n { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums }
  .bulk-bar { align-items: center; gap: 12px; padding: 10px 14px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface-subtle) }
  .select-all { align-items: center; gap: 8px; font-size: 13px; cursor: pointer; user-select: none }
  .select-all input, .row-check { width: 16px; height: 16px; margin: 0; accent-color: var(--accent-solid); cursor: pointer }
  .row-check-spacer { width: 16px; flex: none }
  .bulk-action { margin-inline-start: auto }
  .records { display: flex; flex-direction: column; gap: 10px; margin: 0; padding: 0; list-style: none }
  .record { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 16px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface) }
  .selected-row { border-color: var(--accent); background: var(--accent-hover) }
  .rejected-row { opacity: 0.9 }
  .plates { display: flex; gap: 6px; flex: none }
  .plate { display: grid; place-items: center; width: 64px; height: 64px; overflow: hidden; border-radius: 6px; background: var(--surface-tile); color: var(--ink) }
  .plates:hover .plate { outline: 2px solid var(--line-strong); outline-offset: 1px }
  img { display: block; width: 100%; height: 100%; object-fit: contain }
  .blank { padding: 4px; color: var(--muted); font-size: 10.5px; text-align: center }
  .info { display: flex; flex-direction: column; gap: 6px; flex: 1 1 200px; min-width: 0 }
  .about { gap: 8px }
  .code { font-weight: 600; font-variant-numeric: tabular-nums }
  .code:hover { text-decoration: underline }
  .badges { gap: 6px }
  .postponed-badge { border-color: var(--uncertain-ink); color: var(--uncertain-ink); background: var(--uncertain-badge) }
  .rejected-badge { border-color: var(--wrong); color: var(--wrong); background: var(--wrong-light) }
  .count { font-size: 12px; color: var(--muted) }
  .note { margin: 0; font-size: 12.5px; color: var(--muted); overflow-wrap: anywhere }
  .action, .actions { flex: none; margin-inline-start: auto; gap: 6px }
  .button.small { min-height: 34px; padding: 5px 12px; font-size: 12.5px }
  .button.primary { border-color: var(--accent-solid); background: var(--accent-solid); color: var(--on-color) }
  .button.primary:hover { background: var(--accent-solid-hover) }
  .button.warn { border-color: var(--uncertain-ink); color: var(--uncertain-ink) }
  .button.warn:hover { background: var(--uncertain-badge) }
  .button.danger { border-color: var(--wrong); color: var(--wrong) }
  .button.danger:hover { background: var(--wrong-light) }
  .inline-panel { flex: 1 0 100%; padding-top: 10px; border-top: 1px dashed var(--line); gap: 8px; flex-wrap: wrap }
  .input.small { min-height: 34px; padding: 5px 10px; font-size: 12.5px }
  .note-input { flex: 1 1 220px; min-width: 0 }
  .empty { padding: 48px 16px; text-align: center }
  .more { align-self: start }
</style>

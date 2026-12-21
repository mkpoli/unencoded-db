<script lang="ts">
  // Typed tags, implications, and collections a record is filed under.
  import CheckPill from './CheckPill.svelte'
  import TagBoard from './TagBoard.svelte'
  import type { TagChange } from '$lib/server/tags'
  import {
    COLLECTIONS,
    TAG_LENGTH_MAX,
    TAG_TYPES,
    arrangeTags,
    canonicalName,
    localized,
    shownNote,
    sectionTags,
    cleanTag,
    implicationClosure,
    tagErrorKey,
    tagDepths,
    tagLabels,
    tagLookup,
    tagParents,
    type Tag,
    type TagGroup,
    type TagType,
  } from '$lib/tags'
  import { locale, t } from '$lib/t'

  let { tags: given = [], groups: givenGroups = [], selected: named = [], collections = [], suggested: givenSuggested = [] }: { tags?: Tag[]; groups?: TagGroup[]; selected?: string[]; collections?: string[]; suggested?: string[] } = $props()

  let liveTags = $state<Tag[] | null>(null)
  let liveGroups = $state<TagGroup[] | null>(null)
  let liveChanges = $state<TagChange[]>([])
  let madeNames = $state<string[]>([])
  let boardOpen = $state(false)
  let loadingBoard = $state(false)
  let boardError = $state<string | null>(null)
  let boardDialog = $state<HTMLDialogElement>()

  const tags = $derived(localized(liveTags ?? given, locale()))
  const groups = $derived(localized(liveGroups ?? givenGroups, locale()))
  // A record that names a tag by an alias shows, and saves, the tag it stands for.
  const selected = $derived([...new Set(named.map(name => canonicalName(name, tags)))])
  const suggestedTags = $derived([...new Set(givenSuggested.map(name => canonicalName(name, tags)))].filter(name => tags.some(tag => tag.name === name)))

  const uid = $props.id()
  const GENERAL_PILL_LIMIT = 24
  const selectedKey = $derived(selected.join('\u0000'))

  let manual = $state<{ key: string; map: Record<string, boolean> }>({ key: '', map: {} })
  let typedTags = $state('')
  let draftName = $state('')
  let draftType = $state<TagType>('general')
  let draftGroup = $state('')
  let draftParent = $state('')
  let draftImplies = $state('')
  let creating = $state(false)
  let addError = $state<string | null>(null)

  const extraNames = $derived(selected.filter(value => !tags.some(item => item.name === value)))
  const all = $derived<Tag[]>([
    ...tags,
    ...extraNames
      .map((value, index) => ({
        name: value,
        label: value,
        type: 'general' as const,
        group: null,
        aliases: [],
        names: {},
        notes: {},
        position: Number.MAX_SAFE_INTEGER - extraNames.length + index,
        rev: 0,
        n: 0,
        implies: [],
      })),
  ])
  const byName = $derived(tagLookup(all))
  const labels = $derived(tagLabels(all))

  const activeMap = $derived(manual.key === selectedKey ? manual.map : {})
  const isChecked = (name: string) => (name in activeMap ? activeMap[name] : selected.includes(name))
  function setChecked(name: string, value: boolean) {
    const base = manual.key === selectedKey ? manual.map : {}
    manual = { key: selectedKey, map: { ...base, [name]: value } }
  }

  const pillTags = $derived.by(() => {
    const selectedSet = new Set(selected)
    const generalCount = all.filter(item => item.type === 'general').length
    let shownGeneral = 0
    return all.filter(item => {
      if (item.type !== 'general' || selectedSet.has(item.name) || isChecked(item.name) || madeNames.includes(item.name)) return true
      if (generalCount <= 30 || shownGeneral < GENERAL_PILL_LIMIT) {
        shownGeneral++
        return true
      }
      return false
    })
  })
  const sections = $derived(arrangeTags(pillTags, groups))
  // A tag with tags under it starts a line of its own, its children indented beneath it.
  const pillParents = $derived(tagParents(pillTags))
  const pillChildren = $derived.by(() => {
    const map = new Map<string, Tag[]>()
    for (const section of sections) for (const shelf of section.shelves) for (const row of shelf.tags) {
      const parent = pillParents.get(row.name)
      if (parent !== undefined) map.set(parent, [...(map.get(parent) ?? []), row])
    }
    return map
  })
  const allSections = $derived(arrangeTags(all, groups))
  const allParents = $derived(tagParents(all))
  const allDepths = $derived(tagDepths(all, allParents))
  const draftGroups = $derived(groups.filter(group => group.type === draftType))
  const draftParentChoices = $derived.by(() => {
    const section = allSections.find(item => item.type === draftType)
    if (!section) return []
    if (draftGroup) return section.shelves.find(shelf => shelf.group?.id === Number(draftGroup))?.tags ?? []
    return sectionTags(section)
  })
  function onDraftGroupChange() {
    if (draftParent && !draftParentChoices.some(item => item.name === draftParent)) draftParent = ''
  }
  function onDraftParentChange() {
    if (!draftParent || draftGroup) return
    const section = allSections.find(item => item.type === draftType)
    const shelf = section?.shelves.find(item => item.group && item.tags.some(tag => tag.name === draftParent))
    if (shelf?.group) draftGroup = String(shelf.group.id)
  }

  const activeDirect = $derived.by(() => {
    const set = new Set<string>()
    for (const item of all) if (isChecked(item.name)) set.add(item.name)
    for (const raw of typedTags.split(/[\s,，、|]+/u)) {
      const cleaned = cleanTag(raw, all)
      if (cleaned) set.add(cleaned)
    }
    return [...set]
  })
  const closure = $derived(implicationClosure(activeDirect, all))
  const activeDirectSet = $derived(new Set(activeDirect))
  const impliedMap = $derived(new Map(closure.implied.map(item => [item.name, item.via])))

  function updateTags(next: Tag[]) {
    const prevNames = new Set((liveTags ?? given).map(item => item.name))
    const added = next.filter(item => !prevNames.has(item.name)).map(item => item.name)
    if (added.length) madeNames = [...new Set([...madeNames, ...added])]
    if (manual.key === selectedKey) {
      const nextMap: Record<string, boolean> = {}
      let changed = false
      for (const [key, value] of Object.entries(manual.map)) {
        const canonical = canonicalName(key, next)
        if (canonical !== key) changed = true
        nextMap[canonical] = nextMap[canonical] || value
      }
      if (changed) manual = { key: selectedKey, map: nextMap }
    }
    liveTags = next
  }

  async function openBoard() {
    boardError = null
    boardOpen = true
    boardDialog?.showModal()
    if (loadingBoard) return
    loadingBoard = true
    try {
      const response = await fetch('/api/tags?used=1')
      const payload = (await response.json().catch(() => null)) as { tags?: Tag[]; groups?: TagGroup[]; changes?: TagChange[] } | null
      if (!response.ok || !payload?.tags || !payload?.groups) {
        boardError = t('error.tagChange')
        return
      }
      updateTags(payload.tags)
      liveGroups = payload.groups
      liveChanges = payload.changes ?? []
    } catch {
      boardError = t('error.tagChange')
    } finally {
      loadingBoard = false
    }
  }

  function closeBoard() {
    boardDialog?.close()
  }

  // Light-dismiss fallback for browsers without native <dialog closedby="any"> support (e.g. Safari).
  let pressedOutside = false
  const outsideDialog = (event: PointerEvent, dialog: HTMLDialogElement) => {
    const rect = dialog.getBoundingClientRect()
    return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom
  }
  function onDialogPointerDown(event: PointerEvent) {
    if (!boardDialog || 'closedBy' in HTMLDialogElement.prototype) return
    pressedOutside = outsideDialog(event, boardDialog)
  }
  function onDialogPointerUp(event: PointerEvent) {
    if (!boardDialog || 'closedBy' in HTMLDialogElement.prototype) return
    if (pressedOutside && outsideDialog(event, boardDialog)) boardDialog.close()
    pressedOutside = false
  }

  async function addTag() {
    const name = draftName.trim()
    if (!name || creating) return
    creating = true
    addError = null
    try {
      const response = await fetch('/api/tags', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          name,
          type: draftType,
          group: draftGroup ? Number(draftGroup) : null,
          implies: [...new Set([draftParent, draftImplies].filter(Boolean))],
        }),
      })
      const payload = (await response.json().catch(() => null)) as { ok?: boolean; value?: string; tags?: Tag[]; groups?: TagGroup[]; changes?: TagChange[]; error?: string } | null
      if (!response.ok || !payload?.ok || !payload.value) {
        addError = t(tagErrorKey(payload?.error, 'tag'))
        return
      }
      if (payload.tags) updateTags(payload.tags)
      if (payload.groups) liveGroups = payload.groups
      if (payload.changes) liveChanges = payload.changes
      setChecked(payload.value, true)
      draftName = ''
      draftParent = ''
      draftImplies = ''
    } finally {
      creating = false
    }
  }
</script>

<div class="stack">
  <input type="hidden" name="tags_present" value="1" />
  <input type="hidden" name="collections_present" value="1" />

  {#snippet pill(row: Tag)}
    <CheckPill
      name="tag"
      value={row.name}
      label={row.label}
      tagType={row.type}
      title={shownNote(row, locale())}
      checked={isChecked(row.name)}
      implied={Boolean(impliedMap.get(row.name))}
      onchange={on => setChecked(row.name, on)}
    />
  {/snippet}
  {#snippet branch(row: Tag)}
    {@const kids = pillChildren.get(row.name) ?? []}
    {#if kids.length}
      <div class="branch">
        {@render pill(row)}
        <div class="pills nested">
          {#each kids as kid (kid.name)}{@render branch(kid)}{/each}
        </div>
      </div>
    {:else}
      {@render pill(row)}
    {/if}
  {/snippet}

  {#each sections as section, index (section.type)}
    <div class="type-group">
      <div class="type-head">
        <span class="type-heading" data-tag-type={section.type}>{t(`tagType.${section.type}`)}</span>
        {#if index === 0}
          <button type="button" class="text-button edit-tags-btn" onclick={openBoard}>
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
            {t('tags.edit')}
          </button>
        {/if}
      </div>
      {#each section.shelves as shelf (shelf.group?.id ?? 0)}
      {#if shelf.group}<span class="shelf-heading">{shelf.group.label}</span>{/if}
      <div class="pills">
        {#each shelf.tags.filter(row => !pillParents.has(row.name)) as row (row.name)}
          {@render branch(row)}
        {/each}
      </div>
      {/each}
    </div>
  {:else}
    <div class="type-head">
      <span></span>
      <button type="button" class="text-button edit-tags-btn" onclick={openBoard}>
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
        {t('tags.edit')}
      </button>
    </div>
  {/each}

  {#if suggestedTags.length}
    <div class="implied-row" aria-live="polite">
      <span class="implied-label">{t('tags.fromSource')}</span>
      {#each suggestedTags as name (name)}
        {@const info = byName.get(name)}
        {@const ticked = activeDirectSet.has(name)}
        <button
          type="button"
          class="tag-chip suggest"
          class:ticked
          data-tag-type={info?.type ?? 'general'}
          aria-pressed={ticked}
          disabled={ticked}
          onclick={() => setChecked(name, true)}
        >
          <span class="suggest-mark" aria-hidden="true">{ticked ? '✓' : '+'}</span>
          <span>{info?.label ?? name}</span>
        </button>
      {/each}
    </div>
  {/if}

  {#if closure.implied.length}
    <div class="implied-row" aria-live="polite">
      <span class="implied-label">{t('tags.impliedAuto')}</span>
      {#each closure.implied as item (item.name)}
        {@const info = byName.get(item.name)}
        {@const viaNames = item.via.map(v => labels.get(v) ?? v).join(', ')}
        <span class="tag-chip implied" data-tag-type={info?.type ?? 'general'} title={t('tags.carriedBy', { via: viaNames })}>
          {labels.get(item.name) ?? item.name}
          <span class="via">← {viaNames}</span>
        </span>
      {/each}
    </div>
  {/if}

  <div class="field">
    <label for="{uid}-tags">{t('field.tags')}</label>
    <input
      id="{uid}-tags"
      class="input"
      type="text"
      name="tags"
      list="{uid}-tag-list"
      bind:value={typedTags}
      placeholder={t('field.tagInputHint')}
      autocomplete="off"
    />
    <datalist id="{uid}-tag-list">
      {#each all as item (item.name)}
        <option value={item.name}>{item.label !== item.name ? item.label : ''}</option>
      {/each}
    </datalist>
  </div>

  <details class="new-tag">
    <summary>{t('field.tagAdd')}</summary>
    <div class="new-grid">
      <div class="field">
        <label for="{uid}-new-name">{t('field.tagAdd')}</label>
        <input
          id="{uid}-new-name"
          class="input"
          type="text"
          name="tag_new"
          maxlength={TAG_LENGTH_MAX}
          bind:value={draftName}
          autocomplete="off"
        />
      </div>
      <div class="field">
        <label for="{uid}-new-type">{t('field.tagType')}</label>
        <select id="{uid}-new-type" class="input" name="tag_new_type" bind:value={draftType} onchange={() => { draftGroup = ''; draftParent = '' }}>
          {#each TAG_TYPES as tagType (tagType)}
            <option value={tagType}>{t(`tagType.${tagType}`)}</option>
          {/each}
        </select>
      </div>
      {#if draftGroups.length}
        <div class="field">
          <label for="{uid}-new-group">{t('field.tagGroup')}</label>
          <select id="{uid}-new-group" class="input" name="tag_new_group" bind:value={draftGroup} onchange={onDraftGroupChange}>
            <option value="">{t('tags.noGroup')}</option>
            {#each draftGroups as group (group.id)}
              <option value={String(group.id)}>{group.label}</option>
            {/each}
          </select>
        </div>
      {/if}
      {#if draftParentChoices.length}
        <div class="field">
          <label for="{uid}-new-parent">{t('tags.parent')}</label>
          <select id="{uid}-new-parent" class="input" name="tag_new_implies" bind:value={draftParent} onchange={onDraftParentChange}>
            <option value="">{t('tags.parentNone')}</option>
            {#each draftParentChoices as item (item.name)}
              <option value={item.name}>{'\u3000'.repeat(allDepths.get(item.name) ?? 0)}{item.label}</option>
            {/each}
          </select>
        </div>
      {/if}
      <div class="field">
        <label for="{uid}-new-implies">{t('field.tagImplies')}</label>
        <select id="{uid}-new-implies" class="input" name="tag_new_implies" bind:value={draftImplies}>
          <option value="">{t('field.tagImpliesNone')}</option>
          {#each allSections as section (section.type)}
            <optgroup label={t(`tagType.${section.type}`)}>
              {#each sectionTags(section) as item (item.name)}
                <option value={item.name}>{'\u3000'.repeat(allDepths.get(item.name) ?? 0)}{item.label}</option>
              {/each}
            </optgroup>
          {/each}
        </select>
      </div>
      <div class="new-action">
        <button type="button" class="button" disabled={creating || !draftName.trim()} onclick={addTag}>
          {t('tags.add')}
        </button>
      </div>
    </div>
    {#if addError}<p class="error-inline">{addError}</p>{/if}
  </details>

  <div class="type-group">
    <span class="type-heading">{t('field.collection')}</span>
    <div class="pills">
      {#each COLLECTIONS as collection (collection.slug)}
        <CheckPill name="collection" value={collection.slug} label={collection.label} checked={collections.includes(collection.slug)} />
      {/each}
    </div>
  </div>
</div>

<dialog
  class="tag-editor-dialog"
  bind:this={boardDialog}
  closedby="any"
  aria-labelledby="{uid}-board-title"
  onclose={() => (boardOpen = false)}
  onpointerdown={onDialogPointerDown}
  onpointerup={onDialogPointerUp}
>
  <header class="dialog-head">
    <h1 id="{uid}-board-title">{t('tags.edit')}</h1>
    <button type="button" class="button" onclick={closeBoard}>{t('tags.done')}</button>
  </header>
  <div class="dialog-body" aria-busy={loadingBoard}>
    {#if boardError}<p class="error-inline" role="alert">{boardError}</p>{/if}
    {#if boardOpen}
      <TagBoard
        bind:tags={() => liveTags ?? given, updateTags}
        bind:groups={() => liveGroups ?? givenGroups, value => (liveGroups = value)}
        bind:changes={liveChanges}
      />
    {/if}
  </div>
</dialog>

<style>
  .stack { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px }
  .type-group { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px }
  .type-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px }
  .edit-tags-btn { font-size: 13px; min-block-size: max(28px, var(--target-size)) }
  .type-heading { font-size: 12px; font-weight: 600; color: var(--muted) }
  .type-heading[data-tag-type=script] { color: var(--tag-script-ink) }
  .type-heading[data-tag-type=region] { color: var(--tag-region-ink) }
  .type-heading[data-tag-type=language] { color: var(--tag-language-ink) }
  .type-heading[data-tag-type=form] { color: var(--tag-form-ink) }
  .type-heading[data-tag-type=domain] { color: var(--tag-domain-ink) }
  .type-heading[data-tag-type=meta] { color: var(--tag-meta-ink) }
  .shelf-heading { font-size: 12px; color: var(--muted) }
  .pills { display: flex; flex-wrap: wrap; gap: 6px }
  .branch { display: grid; flex: 1 0 100%; gap: 6px; justify-items: start }
  .pills.nested { padding-inline-start: 14px; margin-inline-start: 10px; border-inline-start: 2px solid var(--line) }
  .implied-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 8px 10px; border: 1px dashed var(--line); border-radius: 7px; background: var(--surface-sunken); font-size: 12.5px }
  .implied-label { color: var(--muted); font-weight: 500 }
  .tag-chip.suggest { min-block-size: max(28px, var(--target-size)); cursor: pointer }
  .tag-chip.suggest:hover:not(:disabled) { filter: brightness(0.95) }
  .tag-chip.suggest.ticked { opacity: 0.72; cursor: default }
  .suggest-mark { font-weight: 600 }
  .via { font-size: 11.5px; opacity: 0.8 }
  .new-tag { container: new-tag / inline-size; border: 1px solid var(--line); border-radius: 7px; padding: 8px 12px }
  .new-tag summary { cursor: pointer; font-size: 13px; color: var(--muted); font-weight: 500 }
  .new-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: 8px; align-items: end; margin-top: 10px }
  .new-action { display: flex; align-items: end }
  .error-inline { margin: 8px 0 0; font-size: 13px; color: var(--wrong) }
  @container new-tag (inline-size < 36rem) {
    .new-grid { grid-template-columns: minmax(0, 1fr) }
  }
  .tag-editor-dialog { width: min(64rem, calc(100vw - 2rem)); max-block-size: calc(100dvh - 2rem); padding: 0; color: var(--ink); background: var(--surface); border: 1px solid var(--line); border-radius: 12px; overflow: hidden }
  .tag-editor-dialog[open] { display: grid; grid-template-rows: auto minmax(0, 1fr) }
  .tag-editor-dialog:modal { overscroll-behavior: contain }
  .tag-editor-dialog::backdrop { background: var(--backdrop); overflow: hidden; overscroll-behavior: contain }
  .dialog-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 18px; border-bottom: 1px solid var(--line); background: var(--surface) }
  .dialog-head h1 { margin: 0; font-size: 18px }
  .dialog-body { padding: 16px 18px 20px; overflow-y: auto; overscroll-behavior: contain }
</style>

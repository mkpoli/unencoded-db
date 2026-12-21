<script lang="ts">
  import IdsGlyph from './IdsGlyph.svelte'
  import HandGlyph from './HandGlyph.svelte'
  import { href, media, t, yearName } from '$lib/t'
  import { recordCode } from '$lib/code'
  import type { Tile } from '$lib/server/entries'
  import type { TileCut, TileCutsPage } from '$lib/server/tile-cuts'
  import type { SightingType } from '$lib/scripts'
  import { MARKED } from '$lib/registries'
  import { fallbackText } from '$lib/fallback'

  // `to` is where the tile leads when that is not the record's page.
  let { tile, glyph = null, cuts = undefined, to = null, highlighted = false }: { tile: Tile; glyph?: string | null; cuts?: TileCutsPage; to?: string | null; highlighted?: boolean } = $props()
  const popoverId = $props.id()
  const label = (type: SightingType) => t(`evidence.type.${type}`)
  const shown = $derived(tile.types.slice(0, 1))
  const hidden = $derived(tile.types.length - shown.length)
  const works = $derived(MARKED.filter(registry => tile.marks.includes(registry.id)))
  const destination = $derived(to ?? href(`/${recordCode(tile.id)}`))
  const hasGlyphPlate = $derived(Boolean(tile.ids || tile.glyph))
  // A variant points at its source character; a homograph is told apart from the character it shares a shape with.
  const RELATION_MARKS: Partial<Record<NonNullable<Tile['status']>, string>> = { variant: '→', homograph: '≠' }
  const relationMark = $derived(tile.status && tile.status_of ? RELATION_MARKS[tile.status] ?? null : null)

  let popoverEl = $state<HTMLDivElement>()
  let uncroppedBtn = $state<HTMLButtonElement>()
  let popoverOpen = $state(false)
  let extra = $state<TileCut[]>([])
  let cursor = $state<string | null>(null)
  let moreAvailable = $state<boolean | null>(null)
  let loadingMore = $state(false)

  let uncroppedItems = $state<TileCut[]>([])
  let uncroppedCursor = $state<string | null>(null)
  let moreUncropped = $state<boolean | null>(null)
  let loadingUncropped = $state(false)

  let openTimer: ReturnType<typeof setTimeout> | undefined
  let closeTimer: ReturnType<typeof setTimeout> | undefined

  $effect(() => {
    void tile.id
    extra = []
    cursor = null
    moreAvailable = null
    loadingMore = false
    uncroppedItems = []
    uncroppedCursor = null
    moreUncropped = null
    loadingUncropped = false
    popoverOpen = false
    return () => {
      clearTimeout(openTimer)
      clearTimeout(closeTimer)
    }
  })

  const rawCuts = $derived(cuts?.items ?? [])
  const uncroppedCount = $derived(cuts?.uncropped ?? 0)
  const uncroppedDisplay = $derived(uncroppedCount > 99 ? '99+' : String(uncroppedCount))
  const uncroppedLabel = $derived(uncroppedCount > 0 ? t('browse.uncroppedCuts', { n: uncroppedDisplay }) : '')
  const showCutsWrap = $derived(
    rawCuts.length > 0
      ? (hasGlyphPlate || rawCuts.length > 1 || Boolean(cuts?.hasMore) || uncroppedCount > 0)
      : (uncroppedCount > 0 && (hasGlyphPlate || uncroppedCount > 1))
  )
  // Always render +n as a single dashed cell at the end of the 4-slot strip; when uncropped > 0
  // and 4 cropped cuts arrived, reserve the 4th slot for +n and keep the 4th cut in the popover.
  const visibleCuts = $derived(uncroppedCount > 0 ? rawCuts.slice(0, 3) : rawCuts)
  const hiddenInitial = $derived(rawCuts.length > visibleCuts.length)
  const allCuts = $derived(extra.length ? [...rawCuts, ...extra] : rawCuts)
  const hasMoreRemote = $derived(moreAvailable ?? Boolean(cuts?.hasMore))
  const hasMoreUncropped = $derived(moreUncropped ?? uncroppedCount > 0)
  const hasMoreTrigger = $derived(hiddenInitial || Boolean(cuts?.hasMore) || extra.length > 0)
  const hasPopover = $derived(hasMoreTrigger || uncroppedCount > 0)

  async function loadMoreCuts() {
    if (loadingMore || !hasMoreRemote) return
    const entryId = tile.id
    const after = cursor ?? cuts?.nextAfter ?? '0'
    loadingMore = true
    try {
      const response = await fetch(`/api/tile-cuts?entry=${entryId}&after=${encodeURIComponent(after)}`)
      if (!response.ok || tile.id !== entryId) return
      const payload = await response.json() as TileCutsPage
      if (tile.id !== entryId) return
      const seen = new Set(allCuts.map(cut => cut.key))
      const added = payload.items.filter(cut => !seen.has(cut.key))
      if (added.length) extra = [...extra, ...added]
      cursor = payload.nextAfter
      moreAvailable = payload.hasMore
    } catch {
      // Leave button enabled for retry.
    } finally {
      if (tile.id === entryId) loadingMore = false
    }
  }

  async function loadMoreUncropped() {
    if (loadingUncropped || !hasMoreUncropped) return
    const entryId = tile.id
    const after = uncroppedCursor ?? '0'
    loadingUncropped = true
    try {
      const response = await fetch(`/api/tile-cuts?entry=${entryId}&kind=uncropped&after=${encodeURIComponent(after)}`)
      if (!response.ok || tile.id !== entryId) return
      const payload = await response.json() as TileCutsPage
      if (tile.id !== entryId) return
      const seen = new Set(uncroppedItems.map(cut => cut.key))
      const added = payload.items.filter(cut => !seen.has(cut.key))
      if (added.length) uncroppedItems = [...uncroppedItems, ...added]
      uncroppedCursor = payload.nextAfter
      moreUncropped = payload.hasMore
    } catch {
      // Leave button enabled for retry.
    } finally {
      if (tile.id === entryId) loadingUncropped = false
    }
  }

  function ensureLoaded() {
    if (extra.length === 0 && hasMoreRemote) void loadMoreCuts()
    if (uncroppedCount > 0 && uncroppedItems.length === 0 && hasMoreUncropped) void loadMoreUncropped()
  }

  function handlePopoverToggle(event: ToggleEvent) {
    popoverOpen = event.newState === 'open'
    if (popoverOpen) ensureLoaded()
  }

  function scheduleHoverOpen(event: PointerEvent) {
    if (event.pointerType !== 'mouse') return
    clearTimeout(closeTimer)
    clearTimeout(openTimer)
    openTimer = setTimeout(() => {
      if (!popoverEl || popoverEl.matches(':popover-open')) return
      try {
        ;(popoverEl as unknown as { showPopover(opts?: { source?: HTMLElement }): void }).showPopover(uncroppedBtn ? { source: uncroppedBtn } : undefined)
      } catch {
        try { popoverEl.showPopover() } catch { /* ignore unsupported */ }
      }
    }, 180)
  }

  function cancelHoverClose(event: PointerEvent) {
    if (event.pointerType !== 'mouse') return
    clearTimeout(closeTimer)
  }

  function scheduleHoverClose(event: PointerEvent) {
    if (event.pointerType !== 'mouse') return
    clearTimeout(openTimer)
    clearTimeout(closeTimer)
    closeTimer = setTimeout(() => {
      if (!popoverEl || !popoverEl.matches(':popover-open')) return
      try { popoverEl.hidePopover() } catch { /* ignore unsupported */ }
    }, 180)
  }
</script>

{#snippet cutInner(cut: TileCut)}
  {#if cut.crop}
    <span class="crop-frame" class:wide={cut.crop.w >= cut.crop.h} style:aspect-ratio="{cut.crop.w} / {cut.crop.h}">
      <img
        class="crop-img"
        src={media(cut.srcKey)}
        alt=""
        loading="lazy"
        decoding="async"
        style:width="{(cut.crop.imageW / cut.crop.w) * 100}%"
        style:height="{(cut.crop.imageH / cut.crop.h) * 100}%"
        style:left="{-(cut.crop.x / cut.crop.w) * 100}%"
        style:top="{-(cut.crop.y / cut.crop.h) * 100}%"
      />
    </span>
  {:else}
    <img src={media(cut.srcKey)} alt="" loading="lazy" decoding="async" />
  {/if}
{/snippet}

{#snippet cutCell(cut: TileCut)}
  <span class="cut">{@render cutInner(cut)}</span>
{/snippet}

<div class="tile" class:returned={highlighted} data-entry={tile.id}>
  <a class="tile-link" href={destination}>
    <span class="plate">
      {#if tile.ids}<IdsGlyph ids={tile.ids} layout={tile.layout} path={glyph} />
      {:else if tile.glyph}<HandGlyph path={tile.glyph} label={t('entry.record', { id: recordCode(tile.id) })} />
      {:else if tile.cover_key}<img src={media(tile.cover_key)} alt={t('entry.record', { id: recordCode(tile.id) })} loading="lazy" decoding="async" />
      {:else}<span class="blank"><span class="small">{t('browse.noImage')}</span></span>{/if}
    </span>
    <span class="ids-line">{tile.ids ?? ''}</span>
    {#if tile.types.length || tile.status}
      <span class="tags">
        {#if tile.status}<span class="tag state {tile.status}" title={relationMark ? `${t(`status.${tile.status}`)}: ${tile.status_of}` : undefined}>{t(`browse.${tile.status}`)}{#if relationMark}<span class="of"><span aria-hidden="true">{relationMark}</span><span lang="zh" {@attach fallbackText(tile.status_of)}>{tile.status_of}</span></span>{/if}</span>{/if}
        {#each shown as type}<span class="tag">{label(type)}</span>{/each}
        {#if hidden > 0}<span class="tag" title={tile.types.map(label).join(' · ')}>+{hidden}</span>{/if}
      </span>
    {/if}
    {#if works.length}
      <span class="tags works">{#each works as registry (registry.id)}{@const phrase = t('registry.in', { name: t(`registry.${registry.id}`) })}<span class="tag work" title={phrase}><span aria-hidden="true">{registry.mark}</span><span class="sr-only">{phrase}</span></span>{/each}</span>
    {/if}
    <span class="meta">
      {#if tile.firstYear}<svelte:element this={Number(tile.firstYear) > 0 ? 'time' : 'span'} datetime={Number(tile.firstYear) > 0 ? tile.firstYear : undefined} title={t(tile.firstYearKind === 'original' ? 'field.originalDate' : 'field.reportDate')}>{yearName(Number(tile.firstYear))}</svelte:element><span aria-hidden="true">·</span>{/if}
      <span class="sightings">{t(tile.sightings === 1 ? 'browse.sighting' : 'browse.sightings', { n: tile.sightings })}</span>
      {#if showCutsWrap && uncroppedLabel}<span class="sr-only">{uncroppedLabel}</span>{/if}
    </span>
  </a>
  {#if showCutsWrap}
    <div class="cuts-wrap">
      <div class="cuts">
        {#each visibleCuts as cut (cut.key)}
          <a class="cut" href={destination} tabindex="-1" aria-hidden="true">
            {@render cutInner(cut)}
          </a>
        {/each}
        {#if uncroppedCount > 0}
          <button
            type="button"
            bind:this={uncroppedBtn}
            class="cut cut-uncropped"
            popovertarget={popoverId}
            aria-expanded={popoverOpen}
            aria-label={uncroppedLabel}
            title={uncroppedLabel}
            onclick={ensureLoaded}
            onpointerenter={scheduleHoverOpen}
            onpointerleave={scheduleHoverClose}
          >+{uncroppedDisplay}</button>
        {/if}
      </div>
      {#if hasPopover}
        <div
          id={popoverId}
          bind:this={popoverEl}
          popover="auto"
          role="region"
          aria-label={tile.ids || recordCode(tile.id)}
          class="cuts-popover"
          ontoggle={handlePopoverToggle}
          onpointerenter={cancelHoverClose}
          onpointerleave={scheduleHoverClose}
        >
          <div class="popover-head">
            <a class="popover-title" href={destination}>{tile.ids || recordCode(tile.id)}</a>
            <button
              type="button"
              class="popover-close"
              popovertarget={popoverId}
              popovertargetaction="hide"
              aria-label={t('spelling.close')}
            >×</button>
          </div>
          {#if allCuts.length}
            <a class="popover-cuts" href={destination}>
              {#each allCuts as cut (cut.key)}
                {@render cutCell(cut)}
              {/each}
            </a>
            {#if hasMoreRemote}
              <div class="popover-foot">
                <button type="button" class="cuts-more" disabled={loadingMore} aria-busy={loadingMore} onclick={loadMoreCuts}>
                  {loadingMore ? '…' : t('browse.showMoreCuts')}
                </button>
              </div>
            {/if}
          {/if}
          {#if uncroppedCount > 0}
            <div class="popover-section">
              <span class="popover-subhead">{uncroppedLabel}</span>
              {#if uncroppedItems.length}
                <a class="popover-cuts" href={destination}>
                  {#each uncroppedItems as cut (cut.key)}
                    {@render cutCell(cut)}
                  {/each}
                </a>
                {#if hasMoreUncropped}
                  <div class="popover-foot">
                    <button type="button" class="cuts-more" disabled={loadingUncropped} aria-busy={loadingUncropped} onclick={loadMoreUncropped}>
                      {loadingUncropped ? '…' : t('browse.showMoreCuts')}
                    </button>
                  </div>
                {/if}
              {:else if loadingUncropped}
                <span class="popover-loading" aria-busy="true">…</span>
              {/if}
            </div>
          {/if}
        </div>
      {/if}
      <div class="cuts-actions">
        {#if hasMoreTrigger}
          <button
            type="button"
            class="cuts-more"
            popovertarget={popoverId}
            aria-expanded={popoverOpen}
            onclick={ensureLoaded}
          >
            {t('browse.showMoreCuts')}
          </button>
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .tile { position: relative; display: flex; flex-direction: column; gap: 3px; min-width: 0; contain: layout style }
  .tile-link { display: flex; flex-direction: column; gap: 3px; min-width: 0; color: inherit; text-decoration: none }
  .plate { display: grid; place-items: center; aspect-ratio: 1; overflow: hidden; border-radius: 6px; background: var(--surface-tile); color: var(--ink); margin-bottom: 4px; transition: outline-color 240ms ease }
  .tile-link:hover .plate, .tile:has(.cuts:hover) .plate { outline: 2px solid var(--line-strong); outline-offset: 1px }
  .tile.returned .plate { outline: 2px solid var(--accent); outline-offset: 2px }
  @media (prefers-reduced-motion: reduce) { .plate { transition: none } }
  img { width: 100%; height: 100%; object-fit: contain; display: block }
  .blank { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 10px; color: var(--muted); text-align: center }
  .ids-line { min-height: 17px; font-size: 12px; line-height: 1.35; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
  .tags { display: flex; flex-wrap: wrap; gap: 4px; min-width: 0 }
  .tag { max-width: 100%; padding: 0 5px; border-radius: 4px; background: var(--surface-sunken); font-size: 10.5px; line-height: 1.6; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
  .tag.state { flex: none; background: var(--surface-selected); color: var(--ink); font-weight: 550 }
  .tag.work { flex: none; background: var(--good-light); color: var(--good) }
  .tag.unifiable { background: var(--accent-light); color: var(--accent) }
  /* Regular weight: the fallback shards that draw rare targets have no bolder face. */
  .of { display: inline-flex; gap: 1px; margin-inline-start: 4px; font-weight: 400 }
  .meta { display: flex; align-items: baseline; gap: 5px; min-width: 0; min-height: 18px; font-size: 12px; color: var(--muted) }
  .meta time { flex: none; font-variant-numeric: tabular-nums }
  .sightings { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
  .cuts-wrap { display: flex; flex-direction: column; gap: 4px; margin-top: auto; padding-top: 6px }
  .cuts { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px }
  .cut { display: grid; place-items: center; aspect-ratio: 1; overflow: hidden; border: 1px solid var(--line); border-radius: 4px; background: var(--surface-tile); padding: 0; text-decoration: none }
  .cut-uncropped { border-style: dashed; background: var(--surface-sunken); color: var(--muted); font: inherit; font-size: 11px; font-weight: 550; font-variant-numeric: tabular-nums; cursor: pointer }
  .cut-uncropped:hover, .cut-uncropped[aria-expanded="true"] { border-color: var(--accent); color: var(--accent); background: var(--accent-light) }
  .cut-uncropped:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px }
  .crop-frame { position: relative; display: block; overflow: hidden }
  .crop-frame.wide { width: 100%; height: auto }
  .crop-frame:not(.wide) { height: 100%; width: auto }
  .crop-img { position: absolute; max-width: none; max-height: none; display: block }
  .cuts-actions { display: flex; align-items: center; min-block-size: 16px }
  .cuts-more { padding: 0; border: 0; background: none; font: inherit; font-size: 11px; line-height: 1.3; color: var(--muted); cursor: pointer }
  .cuts-more:hover:not(:disabled) { color: var(--accent) }
  .cuts-more:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: 3px }
  .cuts-more:disabled { opacity: .6; cursor: default }
  .cuts-popover {
    width: min(268px, calc(100vw - 24px));
    max-block-size: min(360px, 60dvh);
    padding: 10px;
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    background: var(--surface);
    color: var(--ink);
    box-shadow: 0 12px 32px var(--shadow, rgb(0 0 0 / .22));
    overflow-y: auto;
    overscroll-behavior: contain;
    opacity: 0;
  }
  .cuts-popover:popover-open { display: flex; flex-direction: column; gap: 8px; opacity: 1 }
  @starting-style {
    .cuts-popover:popover-open { opacity: 0; transform: translateY(-4px) }
  }
  @media (prefers-reduced-motion: no-preference) {
    .cuts-popover {
      transition: opacity 150ms ease, transform 150ms ease, display 150ms ease, overlay 150ms ease;
      transition-behavior: allow-discrete;
    }
  }
  @supports (position-area: block-end) {
    .cuts-popover {
      inset: auto;
      margin: 6px 0 0;
      position-area: block-end span-inline-end;
      position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline;
    }
  }
  .popover-head { display: flex; align-items: center; justify-content: space-between; gap: 8px }
  .popover-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 600; color: var(--ink); text-decoration: none }
  .popover-title:hover { color: var(--accent) }
  .popover-close { display: inline-flex; align-items: center; justify-content: center; inline-size: 24px; block-size: 24px; padding: 0; border: 0; border-radius: 5px; background: none; color: var(--muted); font-size: 16px; line-height: 1; cursor: pointer }
  .popover-close:hover { color: var(--ink); background: var(--surface-sunken) }
  .popover-cuts { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; text-decoration: none }
  .popover-section { display: flex; flex-direction: column; gap: 6px; padding-top: 6px; border-top: 1px solid var(--line) }
  .popover-section:first-of-type { padding-top: 0; border-top: 0 }
  .popover-subhead { font-size: 11px; color: var(--muted) }
  .popover-loading { font-size: 12px; color: var(--muted); text-align: center; padding: 6px 0 }
  .popover-foot { display: flex; justify-content: center; padding-top: 2px }
  /* Tiles below 96px show the glyph alone; the lines under it stay readable to assistive technology, while the cuts strip and its buttons leave the tab order. */
  :global(:root:is([data-tile-size="48"], [data-tile-size="64"], [data-tile-size="80"])) :is(.tile-link > :not(.plate), .blank) { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap }
  :global(:root:is([data-tile-size="48"], [data-tile-size="64"], [data-tile-size="80"])) .cuts-wrap { display: none }
  :global(:root:is([data-tile-size="48"], [data-tile-size="64"], [data-tile-size="80"])) .plate { margin-bottom: 0 }
</style>

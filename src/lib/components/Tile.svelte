<script lang="ts">
  import IdsGlyph from './IdsGlyph.svelte'
  import HandGlyph from './HandGlyph.svelte'
  import { href, media, t, yearName } from '$lib/t'
  import { recordCode } from '$lib/code'
  import type { Tile } from '$lib/server/entries'
  import type { TileCut, TileCutsPage } from '$lib/server/tile-cuts'
  import type { SightingType } from '$lib/scripts'
  import { MARKED } from '$lib/registries'

  // `to` is where the tile leads when that is not the record's page.
  let { tile, glyph = null, cuts = undefined, to = null, highlighted = false }: { tile: Tile; glyph?: string | null; cuts?: TileCutsPage; to?: string | null; highlighted?: boolean } = $props()
  const label = (type: SightingType) => t(`evidence.type.${type}`)
  const shown = $derived(tile.types.slice(0, 1))
  const hidden = $derived(tile.types.length - shown.length)
  const works = $derived(MARKED.filter(registry => tile.marks.includes(registry.id)))
  const destination = $derived(to ?? href(`/${recordCode(tile.id)}`))
  const hasGlyphPlate = $derived(Boolean(tile.ids || tile.glyph))

  let extra = $state<TileCut[]>([])
  let cursor = $state<string | null>(null)
  let moreAvailable = $state<boolean | null>(null)
  let collapsed = $state(false)
  let loadingMore = $state(false)

  $effect(() => {
    void tile.id
    extra = []
    cursor = null
    moreAvailable = null
    collapsed = false
    loadingMore = false
  })

  const initialCuts = $derived.by((): readonly TileCut[] => {
    if (cuts?.items.length) return hasGlyphPlate || cuts.items.length > 1 || cuts.hasMore ? cuts.items : []
    if (hasGlyphPlate && tile.cover_key) return [{ key: `${tile.id}:cover`, srcKey: tile.cover_key, crop: null }]
    return []
  })
  const allCuts = $derived(extra.length ? [...initialCuts, ...extra] : initialCuts)
  const visibleCuts = $derived(collapsed ? initialCuts : allCuts)
  const hasMoreRemote = $derived(moreAvailable ?? Boolean(cuts?.hasMore))
  const canShowMore = $derived(collapsed ? extra.length > 0 || hasMoreRemote : hasMoreRemote)
  const isExpanded = $derived(!collapsed && extra.length > 0)

  async function loadMoreCuts() {
    if (collapsed && extra.length > 0) {
      collapsed = false
      return
    }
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
</script>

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
        {#if tile.status}<span class="tag state {tile.status}">{t(`browse.${tile.status}`)}</span>{/if}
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
    </span>
  </a>
  {#if visibleCuts.length}
    <div class="cuts-wrap">
      <a class="cuts" href={destination} tabindex="-1" aria-hidden="true">
        {#each visibleCuts as cut (cut.key)}
          <span class="cut">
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
          </span>
        {/each}
      </a>
      {#if canShowMore || isExpanded}
        <div class="cuts-actions">
          {#if canShowMore}
            <button type="button" class="cuts-more" disabled={loadingMore} aria-busy={loadingMore} onclick={loadMoreCuts}>
              {loadingMore ? '…' : t('browse.showMoreCuts')}
            </button>
          {/if}
          {#if isExpanded}
            <button type="button" class="cuts-more" onclick={() => collapsed = true}>
              {t('entry.evidenceCutsLess')}
            </button>
          {/if}
        </div>
      {/if}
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
  .meta { display: flex; align-items: baseline; gap: 5px; min-width: 0; min-height: 18px; font-size: 12px; color: var(--muted) }
  .meta time { flex: none; font-variant-numeric: tabular-nums }
  .sightings { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
  .cuts-wrap { display: flex; flex-direction: column; gap: 4px; padding-top: 4px }
  .cuts { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px }
  .cut { display: grid; place-items: center; aspect-ratio: 1; overflow: hidden; border: 1px solid var(--line); border-radius: 4px; background: var(--surface-tile) }
  .crop-frame { position: relative; display: block; overflow: hidden }
  .crop-frame.wide { width: 100%; height: auto }
  .crop-frame:not(.wide) { height: 100%; width: auto }
  .crop-img { position: absolute; max-width: none; max-height: none; display: block }
  .cuts-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px }
  .cuts-more { padding: 0; border: 0; background: none; font: inherit; font-size: 11px; line-height: 1.3; color: var(--muted); cursor: pointer }
  .cuts-more:hover:not(:disabled) { color: var(--accent) }
  .cuts-more:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: 3px }
  .cuts-more:disabled { opacity: .6; cursor: default }
  /* Tiles below 96px show the glyph alone; the lines under it stay readable to assistive technology, while the cuts strip and its buttons leave the tab order. */
  :global(:root:is([data-tile-size="48"], [data-tile-size="64"], [data-tile-size="80"])) :is(.tile-link > :not(.plate), .blank) { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap }
  :global(:root:is([data-tile-size="48"], [data-tile-size="64"], [data-tile-size="80"])) .cuts-wrap { display: none }
  :global(:root:is([data-tile-size="48"], [data-tile-size="64"], [data-tile-size="80"])) .plate { margin-bottom: 0 }
</style>

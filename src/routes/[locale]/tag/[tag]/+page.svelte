<script lang="ts">
  import Seo from '$lib/components/Seo.svelte'
  import Tile from '$lib/components/Tile.svelte'
  import { browseHref } from '$lib/browse-params'
  import { localized, shownNote } from '$lib/tags'
  import { href, locale, t } from '$lib/t'

  let { data } = $props()
  const at = locale()
  const shownTag = $derived(localized([data.tag], at)[0])
  const shownGroup = $derived(data.group ? localized([data.group], at)[0] : null)
  const shownParents = $derived(localized(data.parents, at))
  const shownChildren = $derived(localized(data.children, at))
  const note = $derived(shownNote(data.tag, at))
  const basePath = $derived(href(`/tag/${encodeURIComponent(data.tag.name)}`))
  const browseLink = $derived(browseHref(href(), data.mode === 'contains' ? { contains: data.tag.name } : { tag: data.tag.name }))
  const activeCount = $derived(data.mode === 'contains' ? data.containsCount : data.tag.n)
  const description = $derived(note || `${shownTag.label} (${activeCount})`)

  function pageHref(mode: 'primary' | 'contains', after: string | null = null): string {
    const params = new URLSearchParams()
    if (mode === 'contains' && data.tag.n > 0) params.set('mode', 'contains')
    if (after !== null) params.set('after', after)
    const query = params.toString()
    return query ? `${basePath}?${query}` : basePath
  }
</script>

<Seo title={shownTag.label} {description} noindex={data.empty} />
<div class="page stack">
  <div class="row nav-row">
    <a class="text-link back" href={href('/tags')}>← {t('nav.tags')}</a>
    <a class="text-link small" href={browseLink}>{t('tagPage.browseAll')}</a>
  </div>

  <header class="hero stack">
    <div class="title-row">
      <h1>{shownTag.label}</h1>
      <span class="tag-chip" data-tag-type={data.tag.type}>
        {shownGroup ? `${t(`tagType.${data.tag.type}`)} › ${shownGroup.label}` : t(`tagType.${data.tag.type}`)}
      </span>
      <span class="muted count">({activeCount})</span>
    </div>
    {#if note}<p class="note">{note}</p>{/if}
    {#if data.tag.aliases.length}
      <p class="meta-line muted small"><span>{t('tagPage.aliases')}</span> {data.tag.aliases.join(' · ')}</p>
    {/if}
    {#if shownParents.length}
      <div class="rel-row">
        <span class="muted small">{t('tagPage.implies')}</span>
        {#each shownParents as parent (parent.name)}
          <a class="tag-chip" data-tag-type={parent.type} href={href(`/tag/${encodeURIComponent(parent.name)}`)}>{parent.label}</a>
        {/each}
      </div>
    {/if}
    {#if shownChildren.length}
      <div class="rel-row">
        <span class="muted small">{t('tagPage.subtags')}</span>
        {#each shownChildren as child (child.name)}
          <a class="tag-chip" data-tag-type={child.type} href={href(`/tag/${encodeURIComponent(child.name)}`)}>{child.label} <span class="cnt">{child.n}</span></a>
        {/each}
      </div>
    {/if}
  </header>

  {#if data.tag.n > 0 && data.containsCount > 0}
    <nav class="modes" aria-label={shownTag.label}>
      <a class="pill" class:active={data.mode === 'primary'} aria-current={data.mode === 'primary' ? 'page' : undefined} href={pageHref('primary')}>
        {t('tagPage.primaryRecords')} <span class="cnt">{data.tag.n}</span>
      </a>
      <a class="pill" class:active={data.mode === 'contains'} aria-current={data.mode === 'contains' ? 'page' : undefined} href={pageHref('contains')}>
        {t('tagPage.containsRecords')} <span class="cnt">{data.containsCount}</span>
      </a>
    </nav>
  {/if}

  <section class="stack">
    {#if data.tiles.length}
      <ul class="tiles">
        {#each data.tiles as tile (tile.id)}
          <li><Tile {tile} glyph={data.glyphs[tile.id] ?? null} cuts={data.cuts[tile.id]} /></li>
        {/each}
      </ul>
      {#if data.next !== null}
        <div class="more-row">
          <a class="button" href={pageHref(data.mode, data.next)}>{t('part.more')}</a>
        </div>
      {/if}
    {:else}
      <p class="empty muted">{t('tagPage.empty')}</p>
    {/if}
  </section>
</div>

<style>
  .nav-row { justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 8px 16px }
  .back { color: var(--muted) }
  .hero { gap: 10px }
  .title-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px }
  .title-row h1 { margin: 0 }
  .count { font-size: 15px }
  .note { margin: 0; max-width: 72ch; line-height: 1.6 }
  .meta-line { margin: 0 }
  .rel-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px }
  .cnt { opacity: 0.72; font-size: 12px; margin-left: 3px }
  .modes { display: flex; flex-wrap: wrap; gap: 8px }
  .pill { display: inline-flex; align-items: center; gap: 4px; padding: 4px 12px; border: 1px solid var(--line); border-radius: 999px; color: var(--ink); text-decoration: none; font-size: 13.5px }
  .pill.active { background: var(--accent); border-color: var(--accent); color: var(--accent-ink, #fff) }
  .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px; list-style: none; padding: 0; margin: 0 }
  .more-row { display: flex; justify-content: center; padding-top: 8px }
</style>

<script lang="ts">
  import { onMount } from 'svelte'
  import HandGlyph from '$lib/components/HandGlyph.svelte'
  import IdsGlyph from '$lib/components/IdsGlyph.svelte'
  import Seo from '$lib/components/Seo.svelte'
  import { recordCode } from '$lib/code'
  import { LAND_PATHS, LAT_LINES, LNG_LINES, MAP_HEIGHT, MAP_WIDTH, clusterPins, inMapBounds } from '$lib/east-asia-map'
  import { formatCoords } from '$lib/location'
  import { href, media, t } from '$lib/t'

  let { data } = $props()

  type Item = (typeof data.items)[number]
  type Pinned = Item & { id: string; lat: number; lng: number }

  const pinned = $derived<Pinned[]>(
    data.items
      .filter((item): item is Item & { lat: number; lng: number } => item.lat !== null && item.lng !== null && inMapBounds(item.lat, item.lng))
      .map(item => ({ ...item, id: String(item.sighting_id) })),
  )
  const clusters = $derived(clusterPins(pinned, 16))
  let selectedKey = $state<string | null>(null)
  const selectedCluster = $derived(clusters.find(cluster => cluster.key === selectedKey) ?? null)
  const shown = $derived(selectedCluster ? selectedCluster.items : data.items)

  function toggleCluster(key: string) {
    selectedKey = selectedKey === key ? null : key
  }

  onMount(() => {
    const match = /^#s(\d+)$/.exec(window.location.hash)
    if (!match) return
    const found = clusters.find(cluster => cluster.items.some(item => String(item.sighting_id) === match[1]))
    if (found) selectedKey = found.key
  })
</script>

<Seo title={t('nav.map')} />
<div class="page stack">
  <div class="heading">
    <h1>{t('nav.map')}</h1>
    <p class="muted totals">
      <span>{t('map.located', { n: data.located })}</span>
      <span>{t('map.unlocated', { n: data.unlocated })}</span>
    </p>
  </div>

  <div class="atlas">
    <div class="map-frame">
      <svg class="map-svg" viewBox="0 0 {MAP_WIDTH} {MAP_HEIGHT}" role="img" aria-label={t('nav.map')}>
        <rect class="sea" x="0" y="0" width={MAP_WIDTH} height={MAP_HEIGHT} />
        {#each LAT_LINES as line}
          <line class="grid" x1="0" y1={line.y} x2={MAP_WIDTH} y2={line.y} />
          <text class="grid-label" x="6" y={line.y - 4}>{line.label}</text>
        {/each}
        {#each LNG_LINES as line}
          <line class="grid" x1={line.x} y1="0" x2={line.x} y2={MAP_HEIGHT} />
          <text class="grid-label" x={line.x + 4} y={MAP_HEIGHT - 6}>{line.label}</text>
        {/each}
        {#each LAND_PATHS as d}<path class="land" {d} />{/each}
        {#each clusters as cluster (cluster.key)}
          {@const active = selectedKey === cluster.key}
          {@const count = cluster.items.length}
          {@const label = cluster.items.map(item => item.location || recordCode(item.tile.id)).slice(0, 3).join(', ')}
          <g
            class="pin-group"
            class:active
            role="button"
            tabindex="0"
            aria-label="{label} ({count})"
            aria-pressed={active}
            onclick={() => toggleCluster(cluster.key)}
            onkeydown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggleCluster(cluster.key) } }}
          >
            <title>{label} · {formatCoords(cluster.lat, cluster.lng)}</title>
            <circle class="pin-halo" cx={cluster.x} cy={cluster.y} r={active ? 18 : count > 1 ? 14 : 11} />
            <circle class="pin" cx={cluster.x} cy={cluster.y} r={count > 1 ? 10 : 6.5} />
            {#if count > 1}
              <text class="pin-count" x={cluster.x} y={cluster.y + 3.5} text-anchor="middle">{count}</text>
            {/if}
          </g>
        {/each}
      </svg>
    </div>

    <section class="panel list-panel stack" aria-label={t('nav.map')}>
      {#if selectedCluster}
        <div class="panel-head">
          <strong>{selectedCluster.items.find(item => item.location)?.location ?? formatCoords(selectedCluster.lat, selectedCluster.lng)}</strong>
          <button type="button" class="button small" onclick={() => selectedKey = null}>{t('map.showAll')}</button>
        </div>
      {/if}
      {#if shown.length}
        <ul class="records">
          {#each shown as item (item.sighting_id)}
            <li id="s{item.sighting_id}">
              <a class="record" href={href(`/${recordCode(item.tile.id)}`)}>
                <span class="glyph">
                  {#if item.tile.ids}<IdsGlyph ids={item.tile.ids} layout={item.tile.layout} path={data.glyphs[item.tile.id]} />
                  {:else if item.tile.glyph}<HandGlyph path={item.tile.glyph} />
                  {:else if item.tile.cover_key}<img src={media(item.tile.cover_key)} alt="" loading="lazy" decoding="async" />
                  {/if}
                </span>
                <span class="text">
                  <span class="name">
                    {#if item.tile.ids}<span class="ids">{item.tile.ids}</span>{/if}
                    <span class="code">{recordCode(item.tile.id)}</span>
                  </span>
                  <span class="meta">
                    {#if item.location}<span class="loc">{item.location}</span>{/if}
                    {#if item.lat !== null && item.lng !== null}<span class="coords">{formatCoords(item.lat, item.lng)}</span>{/if}
                  </span>
                  {#if item.title || item.place}
                    <span class="source">
                      {#if item.title}『{item.title}』{:else}{item.place}{/if}{#if item.date}<span class="muted">（{item.date}）</span>{/if}
                    </span>
                  {/if}
                </span>
              </a>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="empty muted">{t('map.empty')}</p>
      {/if}
    </section>
  </div>
</div>

<style>
  .heading { display:flex; flex-wrap:wrap; align-items:baseline; justify-content:space-between; gap:8px 16px }
  .totals { display:flex; flex-wrap:wrap; gap:4px 16px; margin:0; font-variant-numeric:tabular-nums }
  .atlas { display:grid; grid-template-columns:minmax(0, 1.35fr) minmax(260px, 1fr); gap:16px; align-items:start }
  .map-frame { border:1px solid var(--line-strong); border-radius:var(--radius); overflow:hidden; background:var(--surface-sunken) }
  .map-svg { display:block; width:100%; height:auto }
  .sea { fill:var(--surface-sunken) }
  .grid { stroke:var(--line); stroke-width:0.8; stroke-dasharray:3 4 }
  .grid-label { fill:var(--muted); font-size:10px; font-variant-numeric:tabular-nums; user-select:none }
  .land { fill:var(--surface); stroke:var(--line-strong); stroke-width:1.1; stroke-linejoin:round }
  .pin-group { cursor:pointer; outline:none }
  .pin-halo { fill:var(--accent); opacity:0.2; transition:opacity 120ms ease }
  .pin { fill:var(--accent); stroke:var(--surface); stroke-width:2 }
  .pin-group:hover .pin-halo, .pin-group:focus-visible .pin-halo, .pin-group.active .pin-halo { opacity:0.38 }
  .pin-group.active .pin { fill:var(--ink) }
  .pin-count { fill:var(--surface); font-size:10px; font-weight:700; font-variant-numeric:tabular-nums; pointer-events:none }
  .list-panel { max-height:760px; overflow-y:auto }
  .panel-head { display:flex; align-items:center; justify-content:space-between; gap:8px; padding-bottom:8px; border-bottom:1px solid var(--line) }
  .records { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:6px }
  .records li + li { border-top:1px solid var(--line); padding-top:6px }
  .record { display:flex; align-items:center; gap:10px; min-width:0; padding:2px 0 }
  .record:hover .ids, .record:hover .loc { text-decoration:underline; text-decoration-color:var(--line-strong) }
  .glyph { flex:none; display:grid; grid-template:100% / 100%; place-items:center; width:40px; height:40px; overflow:hidden; border-radius:4px; background:var(--surface-tile); color:var(--ink) }
  .glyph :global(.sequence) { font-size:9px; padding:1px }
  .glyph img { width:100%; height:100%; object-fit:contain }
  .text { display:flex; flex-direction:column; gap:2px; min-width:0 }
  .name { display:inline-flex; flex-wrap:wrap; align-items:baseline; gap:2px 8px }
  .ids { color:var(--ink) }
  .code { font-size:12px; color:var(--muted); font-variant-numeric:tabular-nums }
  .meta { display:flex; flex-wrap:wrap; align-items:baseline; gap:2px 8px; font-size:13px }
  .loc { font-weight:500 }
  .coords { font-size:12px; color:var(--muted); font-variant-numeric:tabular-nums }
  .source { font-size:12.5px; color:var(--muted); overflow-wrap:anywhere }
  .empty { padding:32px 12px; text-align:center }
  @media(max-width:860px) { .atlas { grid-template-columns:1fr } .list-panel { max-height:none } }
</style>

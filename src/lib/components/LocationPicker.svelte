<script lang="ts">
  // Where a sighting's form was written or used (distinct from publication place).
  import { LAND_PATHS, LAT_LINES, LNG_LINES, MAP_HEIGHT, MAP_WIDTH, inMapBounds, project, unproject } from '$lib/east-asia-map'
  import { cleanCoordinates } from '$lib/location'
  import { t } from '$lib/t'

  let { id, location = $bindable(''), lat = $bindable(''), lng = $bindable('') }: { id: string; location?: string; lat?: string; lng?: string } = $props()

  let picking = $state(false)
  let svg = $state<SVGSVGElement>()

  const coords = $derived(cleanCoordinates(lat, lng))
  const pin = $derived(coords.lat !== null && coords.lng !== null && inMapBounds(coords.lat, coords.lng) ? project(coords.lat, coords.lng) : null)

  function pickOnMap(event: MouseEvent) {
    if (!svg) return
    const rect = svg.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const x = ((event.clientX - rect.left) / rect.width) * MAP_WIDTH
    const y = ((event.clientY - rect.top) / rect.height) * MAP_HEIGHT
    const next = unproject(Math.max(0, Math.min(MAP_WIDTH, x)), Math.max(0, Math.min(MAP_HEIGHT, y)))
    lat = String(next.lat)
    lng = String(next.lng)
  }

  function clearCoords() {
    lat = ''
    lng = ''
  }
</script>

<div class="location-group">
  <div class="field">
    <label for="{id}-location">{t('field.location')}</label>
    <input id="{id}-location" class="input" name="location" bind:value={location} maxlength="200" />
    <p class="hint">{t('field.locationHint')}</p>
  </div>
  <div class="coords-row">
    <div class="field">
      <label for="{id}-lat">{t('field.lat')}</label>
      <input id="{id}-lat" class="input" type="number" name="lat" bind:value={lat} min="-90" max="90" step="any" inputmode="decimal" />
    </div>
    <div class="field">
      <label for="{id}-lng">{t('field.lng')}</label>
      <input id="{id}-lng" class="input" type="number" name="lng" bind:value={lng} min="-180" max="180" step="any" inputmode="decimal" />
    </div>
    <div class="coord-actions">
      <button type="button" class="button small" aria-expanded={picking} onclick={() => picking = !picking}>{picking ? t('map.hidePicker') : t('map.pick')}</button>
      {#if lat || lng}<button type="button" class="button small" onclick={clearCoords}>{t('map.clearPin')}</button>{/if}
    </div>
  </div>
  {#if picking}
    <div class="picker-frame">
      <button type="button" class="picker-button" aria-label={t('map.pick')} onclick={pickOnMap}>
        <svg
          bind:this={svg}
          class="picker-map"
          viewBox="0 0 {MAP_WIDTH} {MAP_HEIGHT}"
          aria-hidden="true"
        >
          <rect class="sea" x="0" y="0" width={MAP_WIDTH} height={MAP_HEIGHT} />
          {#each LAT_LINES as line}<line class="grid" x1="0" y1={line.y} x2={MAP_WIDTH} y2={line.y} />{/each}
          {#each LNG_LINES as line}<line class="grid" x1={line.x} y1="0" x2={line.x} y2={MAP_HEIGHT} />{/each}
          {#each LAND_PATHS as d}<path class="land" {d} />{/each}
          {#if pin}
            <circle class="pin-halo" cx={pin.x} cy={pin.y} r="14" />
            <circle class="pin" cx={pin.x} cy={pin.y} r="7" />
          {/if}
        </svg>
      </button>
    </div>
  {/if}
</div>

<style>
  .location-group { display:flex; flex-direction:column; gap:10px; grid-column:1 / -1 }
  .coords-row { display:grid; grid-template-columns:1fr 1fr auto; gap:10px; align-items:end }
  .coord-actions { display:flex; flex-wrap:wrap; gap:6px; padding-bottom:2px }
  .picker-frame { border:1px solid var(--line-strong); border-radius:var(--radius); overflow:hidden; background:var(--surface-sunken); max-width:440px }
  .picker-button { display:block; width:100%; padding:0; border:none; background:none; cursor:crosshair }
  .picker-map { display:block; width:100%; height:auto }
  .sea { fill:var(--surface-sunken) }
  .grid { stroke:var(--line); stroke-width:0.8; stroke-dasharray:3 4 }
  .land { fill:var(--surface); stroke:var(--line-strong); stroke-width:1.1; stroke-linejoin:round }
  .pin-halo { fill:var(--accent); opacity:0.22 }
  .pin { fill:var(--accent); stroke:var(--surface); stroke-width:2 }
  @media(max-width:640px) { .coords-row { grid-template-columns:1fr 1fr } .coord-actions { grid-column:1 / -1 } }
</style>

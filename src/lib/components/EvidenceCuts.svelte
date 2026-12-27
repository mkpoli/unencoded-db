<script lang="ts">
  // Cropped character cuts from the record's sightings, shown directly below the generated font faces
  // for side-by-side comparison. Clicking a cut opens the full evidence picture in the lightbox;
  // clicking its caption jumps to the sighting card below.
  import type { DateReading } from '$lib/dates'
  import { extractEvidenceCuts } from '$lib/evidence-cuts'
  import { pictureAlt, type Box } from '$lib/picture'
  import { saveSightingMarks } from '$lib/save-marks'
  import type { Sighting, StoredImage } from '$lib/server/entries'
  import { media, t } from '$lib/t'
  import EvidenceDate from './EvidenceDate.svelte'
  import PictureLightbox from './PictureLightbox.svelte'

  const INITIAL_VISIBLE = 6

  let {
    sightings,
    dates,
    subject = null,
    recordCode,
    earliestSightingId = null,
    preparing,
    ondownload,
  }: {
    sightings: readonly Sighting[]
    dates?: ReadonlyMap<string, DateReading | null>
    subject?: string | null
    recordCode: string
    earliestSightingId?: number | null
    preparing?: (sightingId: number, position: number) => boolean
    ondownload?: (sighting: Sighting, picture: StoredImage, position: number) => void
  } = $props()

  let expanded = $state(false)
  let lightbox = $state<PictureLightbox>()

  const extracted = $derived(extractEvidenceCuts(sightings))
  const cuts = $derived(extracted.cuts)
  const pictures = $derived(extracted.pictures)
  const lightboxPictures = $derived(pictures.map(item => item.picture))
  const visible = $derived(expanded ? cuts : cuts.slice(0, INITIAL_VISIBLE))
  const hiddenCount = $derived(Math.max(0, cuts.length - INITIAL_VISIBLE))

  $effect(() => {
    void sightings
    expanded = false
  })

  function altAt(index: number) {
    const item = pictures[index]
    if (!item) return ''
    return pictureAlt([subject, recordCode, item.sighting.title, item.sighting.place], item.position, item.sighting.media.length)
  }

  function preparingAt(index: number) {
    const item = pictures[index]
    return item ? Boolean(preparing?.(item.sighting.id, item.position)) : false
  }

  function downloadAt(picture: StoredImage, index: number) {
    const item = pictures[index]
    if (item && ondownload) ondownload(item.sighting, picture, item.position)
  }

  function saveAt(index: number, picture: StoredImage, boxes: readonly Box[]) {
    const item = pictures[index]
    if (!item) return Promise.resolve({ ok: false as const, error: 'missing' })
    return saveSightingMarks(item.sighting.id, item.sighting.rev, item.position, picture, boxes)
  }
</script>

{#if cuts.length}
  <div class="evidence-cuts" aria-label={t('entry.evidenceCuts')}>
    <div class="cuts-head">
      <span class="cuts-label">{t('entry.evidenceCuts')} <span class="count">{cuts.length}</span></span>
      {#if hiddenCount > 0}
        <button type="button" class="text-link small toggle" aria-expanded={expanded} onclick={() => expanded = !expanded}>
          {expanded ? t('entry.evidenceCutsLess') : t('entry.evidenceCutsMore', { n: hiddenCount })}
        </button>
      {/if}
    </div>
    <ul class="cuts">
      {#each visible as cut, index (cut.key)}
        {@const earliest = earliestSightingId === cut.sightingId}
        <li class="cut" class:earliest>
          <button
            type="button"
            class="plate"
            onclick={() => lightbox?.open(cut.lightboxIndex)}
            aria-label="{t('picture.view')}: {cut.label}"
            title={cut.label}
          >
            {#if cut.crop}
              <span
                class="crop-frame"
                class:wide={cut.crop.w >= cut.crop.h}
                style:aspect-ratio="{cut.crop.w} / {cut.crop.h}"
              >
                <img
                  class="crop-img"
                  src={media(cut.srcKey)}
                  alt=""
                  loading={index >= INITIAL_VISIBLE ? 'lazy' : undefined}
                  decoding="async"
                  style:width="{(cut.crop.imageW / cut.crop.w) * 100}%"
                  style:height="{(cut.crop.imageH / cut.crop.h) * 100}%"
                  style:left="{-(cut.crop.x / cut.crop.w) * 100}%"
                  style:top="{-(cut.crop.y / cut.crop.h) * 100}%"
                />
              </span>
            {:else}
              <img
                class="thumb"
                src={media(cut.srcKey)}
                alt=""
                loading={index >= INITIAL_VISIBLE ? 'lazy' : undefined}
                decoding="async"
              />
            {/if}
          </button>
          <a class="caption" href="#sighting-{cut.sightingId}" title={cut.label}>
            <span class="name">{cut.label}</span>
            {#if cut.date}
              <span class="date"><EvidenceDate text={cut.date} reading={dates?.get(cut.date)} linked={false} /></span>
            {/if}
          </a>
        </li>
      {/each}
    </ul>
  </div>
  <PictureLightbox
    bind:this={lightbox}
    pictures={lightboxPictures}
    alt={altAt}
    preparing={preparing ? preparingAt : undefined}
    ondownload={ondownload ? downloadAt : undefined}
    onsave={saveAt}
  />
{/if}

<style>
  .evidence-cuts {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-top: 10px;
    border-top: 1px solid var(--line);
    min-width: 0;
  }
  .cuts-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px 12px;
  }
  .cuts-label {
    font-size: 12px;
    color: var(--muted);
  }
  .count {
    font-variant-numeric: tabular-nums;
  }
  .toggle {
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    cursor: pointer;
  }
  .cuts {
    --cut-size: 96px;
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .cut {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    min-width: 0;
    width: var(--cut-size);
  }
  .plate {
    display: grid;
    /* A sized row, so a tall cut is fitted to the plate instead of running past its foot. */
    grid-template: 100% / 100%;
    place-items: center;
    width: 100%;
    aspect-ratio: 1;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface-tile);
    overflow: hidden;
    cursor: zoom-in;
    transition: border-color .12s;
  }
  .cut.earliest .plate {
    border-color: var(--accent);
  }
  .plate:hover {
    border-color: var(--line-strong);
  }
  .cut.earliest .plate:hover {
    border-color: var(--accent);
  }
  .plate:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }
  .thumb {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
  }
  .crop-frame {
    position: relative;
    display: block;
    overflow: hidden;
  }
  .crop-frame.wide {
    width: 100%;
    height: auto;
  }
  .crop-frame:not(.wide) {
    height: 100%;
    width: auto;
  }
  .crop-img {
    position: absolute;
    max-width: none;
    max-height: none;
    display: block;
  }
  .caption {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 100%;
    min-width: 0;
    font-size: 11.5px;
    line-height: 1.25;
    color: var(--muted);
    text-align: center;
  }
  .caption:hover {
    color: var(--accent);
  }
  .name,
  .date {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .date {
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    opacity: .85;
  }
  @media (max-width: 700px) {
    .cuts {
      --cut-size: 64px;
      gap: 8px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .plate {
      transition: none;
    }
  }
</style>

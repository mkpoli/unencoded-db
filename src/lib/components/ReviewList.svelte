<script lang="ts" generics="Row extends Tile & { reviewed?: boolean; changed_at?: string | null }">
  // The records of a review: those of an import, and those that wait for a moderator before they are shown.
  import type { Snippet } from 'svelte'
  import IdsGlyph from '$lib/components/IdsGlyph.svelte'
  import { recordCode, recordPath } from '$lib/code'
  import type { Tile } from '$lib/server/entries'
  import type { tileGlyphs } from '$lib/server/glyphs'
  import { href, media, t, when } from '$lib/t'
  let { entries, glyphs, waiting = false, action }: { entries: Row[]; glyphs: Awaited<ReturnType<typeof tileGlyphs>>; waiting?: boolean; action?: Snippet<[Row]> } = $props()
</script>

<ul class="records">
  {#each entries as record (record.id)}
    <li class="record">
      <a class="plates" href={href(recordPath(record.id))} aria-label={t('entry.record', { id: recordCode(record.id) })}>
        <span class="plate">
          {#if record.ids}<IdsGlyph ids={record.ids} layout={record.layout} path={glyphs?.[record.id]} />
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
          {#if waiting || record.awaitingReview}
            <span class="badge">{t('review.awaiting')}</span>
          {:else if record.reviewed}
            <span class="badge">{t('review.reviewed')}</span>
          {/if}
          <span class="count">{t(record.sightings === 1 ? 'browse.sighting' : 'browse.sightings', { n: record.sightings })}</span>
          {#if record.changed_at}<span class="count">{t('check.changed')} <time datetime={record.changed_at}>{when(record.changed_at)}</time></span>{/if}
        </div>
      </div>
      {@render action?.(record)}
    </li>
  {/each}
</ul>

<style>
  .records { display: flex; flex-direction: column; gap: 10px; margin: 0; padding: 0; list-style: none }
  .record { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 16px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface) }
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
  .count { font-size: 12px; color: var(--muted) }
</style>

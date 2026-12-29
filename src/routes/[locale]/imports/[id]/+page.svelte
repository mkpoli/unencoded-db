<script lang="ts">
  import ReviewList from '$lib/components/ReviewList.svelte'
  import Seo from '$lib/components/Seo.svelte'
  import { day, href, t } from '$lib/t'
  let { data } = $props()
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
      <span class="badge">{t('imports.pendingCount', { n: data.batch.pending })}</span>
      <span>{t('imports.totalCount', { n: data.batch.total })}</span>
    </div>
  </div>
  <nav class="tabs row" aria-label={t('imports.title')}>
    <a class="chip" class:on={data.view === 'pending'} aria-current={data.view === 'pending' ? 'page' : undefined} href={href(`/imports/${data.batch.id}`)}>
      {t('review.awaiting')} <span class="n">{data.batch.pending}</span>
    </a>
    <a class="chip" class:on={data.view === 'all'} aria-current={data.view === 'all' ? 'page' : undefined} href={href(`/imports/${data.batch.id}?view=all`)}>
      {t('imports.allRecords')} <span class="n">{data.batch.total}</span>
    </a>
  </nav>
  {#if data.entries.length}
    <ReviewList entries={data.entries} glyphs={data.glyphs}>
      {#snippet action(record)}
        {#if !data.hold && (record.awaitingReview || record.reviewed)}<form class="action" method="POST" action="?/review">
            <input type="hidden" name="entry" value={record.id} />
            <input type="hidden" name="reviewed" value={record.awaitingReview ? '1' : '0'} />
            <input type="hidden" name="view" value={data.view} />
            <button class="button small" type="submit">
              {t(record.awaitingReview ? 'review.markReviewed' : 'review.unmark')}
            </button>
          </form>{/if}
      {/snippet}
    </ReviewList>
  {:else}
    <p class="empty muted">{t(data.view === 'pending' ? 'imports.emptyPending' : 'imports.emptyRecords')}</p>
  {/if}
  {#if data.next !== null}
    <a class="button more" href={data.view === 'all' ? `?view=all&after=${data.next}` : `?after=${data.next}`}>{t('browse.more')}</a>
  {/if}
</div>

<style>
  .back { align-self: start; color: var(--muted) }
  .heading { gap: 8px }
  .meta { font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums }
  .tabs { gap: 4px }
  .tabs .n { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums }
  .action { flex: none; margin-inline-start: auto }
  .button.small { min-height: 34px; padding: 5px 12px; font-size: 12.5px }
  .empty { padding: 48px 16px; text-align: center }
  .more { align-self: start }
</style>

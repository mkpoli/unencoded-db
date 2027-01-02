<script lang="ts">
  import EvidenceDate from './EvidenceDate.svelte'
  import type { QuotedWork } from '$lib/cites'
  import type { DateReading } from '$lib/dates'
  import { href, t, yearName } from '$lib/t'
  // Stands after a second-hand year: the older work that source quotes, its date, and that it is unseen.
  let { work, dates, linked = false }: { work?: QuotedWork | null; dates?: Map<string, DateReading | null>; linked?: boolean } = $props()
</script>

{#snippet body(work: QuotedWork)}{t(`cite.kind.${work.kind}`)} <span class="name">{work.title ?? t('cite.unnamed')}</span> <span class="date">({#if work.edition !== null}{t('earliest.quoted.edition', { year: yearName(work.edition) })}{:else}<EvidenceDate linked={false} text={work.date} reading={dates?.get(work.date)} />{/if})</span> <span class="unseen">{t('cite.unseen')}</span>{/snippet}

{#if work}
  {#if linked && work.source_id}<a class="quoted" href={href(`/source/${work.source_id}`)} title={t('earliest.quoted.hint')}>{@render body(work)}</a>
  {:else}<span class="quoted" title={t('earliest.quoted.hint')}>{@render body(work)}</span>{/if}
{/if}

<style>
  .quoted { min-width:0; align-self:center; color:var(--muted); font-size:12.5px; line-height:1.6; overflow-wrap:anywhere }
  a.quoted:hover .name { text-decoration:underline }
  .date { font-variant-numeric:tabular-nums }
  .unseen { display:inline-block; margin-inline-start:4px; padding:0 5px; border:1px dashed var(--line-strong); border-radius:4px; font-size:11px; white-space:nowrap }
</style>

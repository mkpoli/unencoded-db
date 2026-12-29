<script lang="ts">
  // A warning to confirm before the next record, inside the form that adds it.
  import CheckPill from './CheckPill.svelte'
  import { recordCode } from '$lib/code'
  import { href, t } from '$lib/t'
  import type { Warning } from '$lib/warning'
  let { warning }: { warning: Warning } = $props()
</script>

<section class="warning" aria-labelledby="warning-title">
  <h2 id="warning-title">{t('warning.title')}</h2>
  <p>{t('warning.about')}</p>
  {#if warning.records.length}
    <ul>
      {#each warning.records as record, index (index)}
        <li>
          {#if record.id}<a class="text-link" href={href(`/${recordCode(record.id)}`)}>{recordCode(record.id)}</a>{/if}
          {#if record.ids || !record.id}<span class="ids" lang="zh-Hant">{record.ids || t('warning.undescribed')}</span>{/if}
          <span class="muted small">{t(record.id ? 'warning.retired' : 'warning.refused')}</span>
          {#if record.id}<a class="text-link" href={href(`/${recordCode(record.id)}/sighting/new`)}>{t('retired.addSource')}</a>{:else if record.ids}<a class="text-link" href={href(`/new?atlas_ids=${encodeURIComponent(record.ids)}`)}>{t('warning.source')}</a>{/if}
        </li>
      {/each}
    </ul>
  {/if}
  {#if warning.note}<blockquote>{warning.note}</blockquote>{/if}
  <div><CheckPill name="warning" value={String(warning.id)} label={t('warning.confirm')} /></div>
  <p class="links"><a class="text-link" href={href('/rules')}>{t('rules.title')}</a><a class="text-link" href="#feedback" data-feedback-subject={`Warning ${warning.id}`} data-feedback-kind="data">{t('warning.answer')}</a></p>
</section>

<style>
  .warning { display: flex; flex-direction: column; gap: 12px; padding: 16px 20px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface) }
  h2, p, ul, blockquote { margin: 0 }
  h2 { font-size: 18px }
  ul { display: flex; flex-direction: column; gap: 6px; padding: 0; list-style: none }
  li { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px }
  .ids { font-size: 18px }
  blockquote { padding-inline-start: 12px; border-inline-start: 2px solid var(--line); white-space: pre-wrap; overflow-wrap: anywhere }
  .links { display: flex; flex-wrap: wrap; gap: 6px 16px }
</style>

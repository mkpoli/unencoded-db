<script lang="ts">
  // Why this person may not add or edit now, shown on every page until it ends.
  import { recordCode } from '$lib/code'
  import type { Hold } from '$lib/hold'
  import { day, href, locale, t } from '$lib/t'
  let { hold }: { hold: Hold | 'signin' } = $props()
</script>

<section class="hold" aria-label={t('hold.list')}>
  {#if hold === 'signin'}
    <p><strong>{t('hold.signin')}</strong></p>
    <p class="links"><a class="text-link" href={`/auth/sign-in?locale=${locale()}`} data-sveltekit-reload>{t('nav.signIn')}</a><a class="text-link" href={href('/rules')}>{t('rules.title')}</a></p>
  {:else}
    <p><strong>{hold.until ? t('hold.paused', { date: day(hold.until) }) : t('hold.stopped')}</strong></p>
    <p class="note">{hold.note}</p>
    {#if hold.records.length}<p class="links">{#each hold.records as id (id)}<a class="text-link" href={href(`/${recordCode(id)}`)}>{recordCode(id)}</a>{/each}</p>{/if}
    <p class="muted small">{t('hold.open')}</p>
    <p class="links"><a class="text-link" href={href('/rules')}>{t('rules.title')}</a><a class="text-link" href="#feedback" data-feedback-subject={`Hold ${hold.id}`} data-feedback-kind="data">{t('warning.answer')}</a></p>
  {/if}
</section>

<style>
  .hold { display: flex; flex-direction: column; gap: 8px; margin: 16px var(--page-gutter) 0; padding: 16px 20px; border: 1px solid var(--line); border-inline-start: 4px solid var(--accent); border-radius: 10px; background: var(--surface) }
  p { margin: 0 }
  .note { white-space: pre-wrap; overflow-wrap: anywhere }
  .links { display: flex; flex-wrap: wrap; gap: 6px 16px }
</style>

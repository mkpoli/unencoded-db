<script lang="ts">
  // Why this person may not add or edit now, shown on every page until it ends.
  import { recordCode } from '$lib/code'
  import type { Hold, NamedRecord } from '$lib/hold'
  import { day, href, locale, t } from '$lib/t'
  let { hold }: { hold: Hold & { named: NamedRecord[] } | 'signin' } = $props()
</script>

<section class="hold" aria-label={t('hold.list')}>
  {#if hold === 'signin'}
    <p><strong>{t('hold.signin')}</strong></p>
    <p class="links"><a class="text-link" href={`/auth/sign-in?locale=${locale()}`} data-sveltekit-reload>{t('nav.signIn')}</a><a class="text-link" href={href('/rules')}>{t('rules.title')}</a></p>
  {:else}
    <p><strong>{hold.until ? t('hold.paused', { date: day(hold.until) }) : t('hold.stopped')}</strong></p>
    <p class="note">{hold.note}</p>
    {#if hold.named.length}
      <ul>
        {#each hold.named as { id, state } (id)}
          <li><a class="text-link" href={href(`/${recordCode(id)}`)}>{recordCode(id)}</a>{#if state === 'open'}<a class="text-link" href={href(`/${recordCode(id)}/sighting/new`)}>{t('retired.addSource')}</a>{:else if state === 'sourced'}<span class="badge">{t('warning.cleared')}</span>{:else if state === 'proposed'}<span class="muted small">{t('retired.proposed')}</span>{/if}</li>
        {/each}
      </ul>
    {/if}
    <p class="muted small">{t(hold.named.some(record => record.state === 'open') ? 'hold.openNamed' : 'hold.open')}</p>
    <p class="links"><a class="text-link" href={href('/rules')}>{t('rules.title')}</a><a class="text-link" href="#feedback" data-feedback-subject={`Hold ${hold.id}`} data-feedback-kind="data">{t('warning.answer')}</a></p>
  {/if}
</section>

<style>
  .hold { display: flex; flex-direction: column; gap: 8px; margin: 16px var(--page-gutter) 0; padding: 16px 20px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface) }
  p, ul { margin: 0 }
  ul { display: grid; gap: 6px; padding: 0; list-style: none }
  li { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px }
  .note { white-space: pre-wrap; overflow-wrap: anywhere }
  .links { display: flex; flex-wrap: wrap; gap: 6px 16px }
</style>

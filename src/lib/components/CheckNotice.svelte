<script lang="ts">
  // Why this person's new records wait for a moderator, where they add records.
  import { CHECK_PASSES, type Check } from '$lib/hold'
  import { href, t } from '$lib/t'
  let { check, listed = false }: { check: Check; listed?: boolean } = $props()
</script>

<section class="check" aria-label={t('check.title')}>
  <p><strong>{t('check.notice')}</strong></p>
  <p class="note">{check.note}</p>
  <p class="muted small">{t('check.open', { n: CHECK_PASSES })}</p>
  <p class="links">{#if !listed}<a class="text-link" href={href(`/imports/checks/${check.id}`)}>{t('check.mine')}</a>{/if}<a class="text-link" href="{href('/rules')}#check">{t('rules.title')}</a><a class="text-link" href="#feedback" data-feedback-subject={`Check ${check.id}`} data-feedback-kind="data">{t('warning.answer')}</a></p>
</section>

<style>
  .check { display: flex; flex-direction: column; gap: 8px; margin: 16px var(--page-gutter) 0; padding: 16px 20px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface) }
  p { margin: 0 }
  .note { white-space: pre-wrap; overflow-wrap: anywhere }
  .links { display: flex; flex-wrap: wrap; gap: 6px 16px }
</style>

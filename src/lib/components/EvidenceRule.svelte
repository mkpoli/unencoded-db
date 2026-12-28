<script lang="ts">
  // The evidence rule in one line, with the page that holds all of them.
  import { href, t } from '$lib/t'
</script>

<p class="rule">{t('rules.short')} <a class="text-link" href={href('/rules')}>{t('rules.title')}</a></p>

<style>
  .rule { margin: 0; color: var(--muted); font-size: 14px }
</style>

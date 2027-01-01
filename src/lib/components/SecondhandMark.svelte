<script lang="ts">
  import { secondhand, type Closeness } from '$lib/scripts'
  import { t } from '$lib/t'
  // Stands beside a record's year when a second-hand report gives it.
  let { closeness }: { closeness: Closeness | null } = $props()
</script>

{#if secondhand(closeness)}<span class="secondhand" title={t('earliest.secondhand.hint')}>{t(closeness === 'memory' ? 'closeness.memory' : 'earliest.secondary')}</span>{/if}

<style>
  .secondhand { flex:none; align-self:center; padding:0 5px; border-radius:4px; box-shadow:inset 0 0 0 1px var(--line-strong); font-size:11px; line-height:1.6; color:var(--muted); white-space:nowrap }
</style>

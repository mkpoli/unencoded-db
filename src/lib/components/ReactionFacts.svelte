<script lang="ts">
  // Who else took up a character its author published, and where.
  import { t } from '$lib/t'

  let { by, where }: { by?: string | null; where?: string | null } = $props()
  const web = $derived(where && /^https?:\/\//i.test(where) ? where : null)
</script>

{#if by}<div><dt>{t('field.reactionBy')}</dt><dd>{by}</dd></div>{/if}
{#if where}<div><dt>{t('field.reactionWhere')}</dt><dd>{#if web}<a class="text-link url" href={web} target="_blank" rel="noopener noreferrer">{web} ↗</a>{:else}{where}{/if}</dd></div>{/if}

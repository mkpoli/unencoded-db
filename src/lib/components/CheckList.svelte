<script lang="ts">
  // Checks of a person's new records, newest first, as moderators see them.
  import { CHECK_PASSES, type GivenCheck } from '$lib/hold'
  import { href, t, when } from '$lib/t'
  let { checks }: { checks: GivenCheck[] } = $props()
</script>

{#if checks.length}
  <ol>
    {#each checks as check (check.id)}
      <li>
        <div class="line">
          <time class="muted small" datetime={check.at}>{when(check.at)}</time>
          <span class="muted small">{check.by_name}</span>
          <span class="badge">{check.ended_by_name ? t('hold.lifted') : check.ended_at ? t('hold.over') : t('check.streak', { n: check.streak, of: CHECK_PASSES })}</span>
          {#if check.ended_by_name}<span class="muted small">{check.ended_by_name}</span>{/if}
          {#if check.waiting}<a class="text-link" href={href(`/imports/checks/${check.id}`)}>{t('imports.pendingCount', { n: check.waiting })}</a>{/if}
          {#if !check.ended_at}<form method="POST" action="?/endCheck"><input type="hidden" name="check" value={check.id} /><button class="button small">{t('hold.end')}</button></form>{/if}
        </div>
        <p>{check.note}</p>
      </li>
    {/each}
  </ol>
{:else}<p class="muted">{t('check.none')}</p>{/if}

<style>
  ol { list-style: none; margin: 0; padding: 0 }
  li { display: grid; gap: 4px; padding-block: 12px; border-block-end: 1px solid var(--line) }
  .line { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px }
  p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere }
</style>

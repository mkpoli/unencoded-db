<script lang="ts">
  // Pauses and stops, newest first, as moderators see them.
  import { recordCode } from '$lib/code'
  import type { GivenHold } from '$lib/hold'
  import { day, href, t, when } from '$lib/t'
  let { holds, named = false, admin = false }: { holds: GivenHold[]; named?: boolean; admin?: boolean } = $props()
  const stands = (hold: GivenHold) => !hold.ended_at && (!hold.until || Date.parse(hold.until) > Date.now())
</script>

{#if holds.length}
  <ol>
    {#each holds as hold (hold.id)}
      <li>
        <div class="line">
          {#if named}<a class="text-link" href={href(`/u/${hold.person}`)}>{hold.name}</a>{/if}
          <time class="muted small" datetime={hold.at}>{when(hold.at)}</time>
          <span class="muted small">{hold.by_name}</span>
          <span class="badge">{hold.ended_at ? t('hold.lifted') : !stands(hold) ? t('hold.over') : hold.until ? t('hold.until', { date: day(hold.until) }) : t('hold.noEnd')}</span>
          {#if stands(hold) && hold.records.length && hold.records.length === hold.sourced.length}<span class="badge ready">{t('hold.sourced')}</span>{/if}
          {#if hold.ended_by_name}<span class="muted small">{hold.ended_by_name}</span>{/if}
          {#if !named && stands(hold) && (hold.kind === 'pause' || admin)}
            <form method="POST" action="?/endHold"><input type="hidden" name="hold" value={hold.id} /><button class="button small">{t('hold.end')}</button></form>
          {/if}
        </div>
        {#if hold.records.length}<div class="line">{#each hold.records as id (id)}<span class="named"><a class="text-link" href={href(`/${recordCode(id)}`)}>{recordCode(id)}</a>{#if hold.sourced.includes(id)}<span class="muted small">{t('warning.cleared')}</span>{/if}</span>{/each}</div>{/if}
        <p>{hold.note}</p>
      </li>
    {/each}
  </ol>
{:else}<p class="muted">{t('hold.none')}</p>{/if}

<style>
  ol { list-style: none; margin: 0; padding: 0 }
  li { display: grid; gap: 4px; padding-block: 12px; border-block-end: 1px solid var(--line) }
  .line { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px }
  .named { display: inline-flex; align-items: baseline; gap: 6px }
  .ready { color: var(--accent); background: var(--accent-light) }
  p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere }
</style>

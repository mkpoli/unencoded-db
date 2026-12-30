<script lang="ts">
  // Warnings given, newest first, as moderators see them.
  import { recordCode } from '$lib/code'
  import { href, t, when } from '$lib/t'
  import type { GivenWarning } from '$lib/server/warning'
  let { warnings, named = false }: { warnings: GivenWarning[]; named?: boolean } = $props()
</script>

{#if warnings.length}
  <ol>
    {#each warnings as warning (warning.id)}
      <li>
        <div class="line">
          {#if named}<a class="text-link" href={href(`/u/${warning.person}`)}>{warning.name}</a>{/if}
          <time class="muted small" datetime={warning.at}>{when(warning.at)}</time>
          <span class="muted small">{warning.by_name ?? t('warning.auto')}</span>
          <span class="badge">{t(warning.confirmed_at ? 'warning.confirmed' : warning.cleared_at ? 'warning.cleared' : 'warning.open')}</span>
        </div>
        <div class="line">{#each warning.records as record, index (index)}{#if record.id}<a class="text-link" href={href(`/${recordCode(record.id)}`)}>{recordCode(record.id)}</a>{:else}<span lang="zh-Hant">{record.ids || t('warning.undescribed')}</span>{/if}{/each}</div>
        {#if warning.note}<p>{warning.note}</p>{/if}
      </li>
    {/each}
  </ol>
{:else}<p class="muted">{t('warning.none')}</p>{/if}

<style>
  ol { list-style: none; margin: 0; padding: 0 }
  li { display: grid; gap: 4px; padding-block: 12px; border-block-end: 1px solid var(--line) }
  .line { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px }
  p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere }
</style>

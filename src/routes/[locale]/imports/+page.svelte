<script lang="ts">
  import Seo from '$lib/components/Seo.svelte'
  import { CHECK_PASSES } from '$lib/hold'
  import { day, href, t } from '$lib/t'
  let { data } = $props()
  const pageHref = (params: { after?: number | null; checksAfter?: number | null }) => {
    const query = new URLSearchParams()
    if (params.after != null) query.set('after', String(params.after))
    if (params.checksAfter != null) query.set('checksAfter', String(params.checksAfter))
    return `?${query.toString()}`
  }
</script>

<Seo title={t('imports.title')} />
<div class="page narrow stack">
  <h1>{t('imports.title')}</h1>
  {#if data.imports.length || data.checks.length}
    {#if data.checks.length}
      <ul class="imports">
        {#each data.checks as check (check.id)}
          <li>
            <a class="item" href={href(`/imports/checks/${check.id}`)}>
              <span class="main">
                <span class="name">{t('check.title')}{#if data.moderator}{' · '}{check.name}{/if}</span>
                <span class="meta"><time datetime={check.at}>{day(check.at)}</time>{#if data.moderator}<span aria-hidden="true">·</span><span>{check.by_name}</span>{/if}</span>
              </span>
              <span class="counts">
                <span class="badge">{t('imports.pendingCount', { n: check.waiting })}</span>
                <span class="total">{check.ended_at ? t('hold.over') : t('check.streak', { n: check.streak, of: CHECK_PASSES })}</span>
              </span>
            </a>
          </li>
        {/each}
      </ul>
      {#if data.checksNext !== null}<a class="button more" href={pageHref({ after: data.after, checksAfter: data.checksNext })}>{t('browse.more')}</a>{/if}
    {/if}
    {#if data.imports.length}
      <ul class="imports">
        {#each data.imports as item (item.id)}
          <li>
            <a class="item" href={href(`/imports/${item.id}`)}>
              <span class="main">
                <span class="name">{item.name}</span>
                <span class="meta">
                  <time datetime={item.created_at}>{day(item.created_at)}</time>
                  {#if item.by_name}<span aria-hidden="true">·</span><span>{item.by_name}</span>{/if}
                </span>
              </span>
              <span class="counts">
                <span class="badge">{t('imports.pendingCount', { n: item.pending })}</span>
                <span class="total">{t('imports.totalCount', { n: item.total })}</span>
              </span>
            </a>
          </li>
        {/each}
      </ul>
    {/if}
  {:else}
    <p class="empty muted">{t('imports.empty')}</p>
  {/if}
  {#if data.next !== null}<a class="button more" href={pageHref({ after: data.next, checksAfter: data.checksAfter })}>{t('browse.more')}</a>{/if}
</div>

<style>
  .imports { display: flex; flex-direction: column; gap: 10px; margin: 0; padding: 0; list-style: none }
  .item { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; padding: 14px 16px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface) }
  .item:hover { border-color: var(--line-strong) }
  .main { display: flex; flex-direction: column; gap: 4px; min-width: 0 }
  .name { font-size: 15px; font-weight: 600; overflow-wrap: anywhere }
  .meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 12.5px; color: var(--muted) }
  .counts { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; flex: none; font-variant-numeric: tabular-nums }
  .total { font-size: 12.5px; color: var(--muted) }
  .empty { padding: 48px 16px; text-align: center }
  .more { align-self: start }
</style>

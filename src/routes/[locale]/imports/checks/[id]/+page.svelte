<script lang="ts">
  import RefuseForm from '$lib/components/RefuseForm.svelte'
  import ReviewList from '$lib/components/ReviewList.svelte'
  import Seo from '$lib/components/Seo.svelte'
  import { recordCode } from '$lib/code'
  import { CHECK_PASSES } from '$lib/hold'
  import { day, href, t } from '$lib/t'
  let { data, form } = $props()
</script>

<Seo noindex title={t('check.title')} />
<div class="page stack">
  <a class="text-link back" href={href('/imports')}>← {t('imports.title')}</a>
  <div class="heading stack">
    <h1>{t('check.title')}{#if data.moderator}{' · '}<a class="text-link" href={href(`/u/${data.check.person}`)}>{data.check.name}</a>{/if}</h1>
    <div class="meta row">
      <time datetime={data.check.at}>{day(data.check.at)}</time>
      {#if data.moderator}<span aria-hidden="true">·</span><span>{data.check.by_name}</span>{/if}
      <span aria-hidden="true">·</span>
      <span class="badge">{t('imports.pendingCount', { n: data.check.waiting })}</span>
      <span>{data.check.ended_at ? t('hold.over') : t('check.streak', { n: data.check.streak, of: CHECK_PASSES })}</span>
    </div>
    {#if data.moderator || data.hold || data.check.ended_at}<p class="note">{data.check.note}</p>{/if}
  </div>
  {#if form?.error === 'stale'}<p class="notice bad" role="alert"><a class="text-link" href="{href(`/${form.code}`)}#check">{form.code}</a><span class="stale">{t('check.stale')}</span></p>
  {:else if form?.error}<section class="panel"><h2>{form.code}</h2><RefuseForm action="?/refuse" entry={form.entry} version={form.version} failed={form} /></section>{/if}
  {#if data.entries.length}
    <ReviewList entries={data.entries} glyphs={data.glyphs} waiting>
      {#snippet action(record)}
        {#if data.moderator}<div class="actions">
          <a class="button small" href="{href(`/${recordCode(record.id)}`)}#check">{t('check.look')}</a>
          <form method="POST" action="?/pass"><input type="hidden" name="entry" value={record.id} /><input type="hidden" name="version" value={record.version} /><button class="button small" type="submit">{t('check.pass')}</button></form>
        </div>{/if}
      {/snippet}
    </ReviewList>
  {:else}
    <p class="empty muted">{t('check.empty')}</p>
  {/if}
  {#if data.next !== null}<a class="button more" href="?after={data.next}">{t('browse.more')}</a>{/if}
</div>

<style>
  .back { align-self: start; color: var(--muted) }
  .heading { gap: 8px }
  .meta { font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums }
  .note { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere }
  h2 { margin: 0 0 12px; font-size: 18px }
  .actions { display: flex; flex: none; gap: 8px; margin-inline-start: auto }
  .button.small { min-height: 34px; padding: 5px 12px; font-size: 12.5px }
  .stale { margin-inline-start: .35em }
  .empty { padding: 48px 16px; text-align: center }
  .more { align-self: start }
</style>

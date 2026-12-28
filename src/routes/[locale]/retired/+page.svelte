<script lang="ts">
  import AgentBadge from '$lib/components/AgentBadge.svelte'
  import IdsGlyph from '$lib/components/IdsGlyph.svelte'
  import Seo from '$lib/components/Seo.svelte'
  import { recordCode, recordName } from '$lib/code'
  import { RETIRE_REASONS, RETIRED_KINDS, type RetiredKind, type RetireReason } from '$lib/retire'
  import { href, t, when } from '$lib/t'
  let { data } = $props()
  type Filter = { by?: string; kind?: RetiredKind | null; reason?: RetireReason | null; before?: number | null }
  const listed = (change: Filter) => {
    const { by, kind, reason, before } = { by: data.by, kind: data.kind, reason: data.reason, before: null, ...change }
    const params = new URLSearchParams()
    if (data.query) params.set('q', data.query)
    if (by) params.set('by', by)
    if (kind) params.set('kind', kind)
    if (reason) params.set('reason', reason)
    if (before) params.set('before', String(before))
    return href(params.size ? `/retired?${params}` : '/retired')
  }
</script>

<Seo noindex title={t('retired.title')} />
<div class="page narrow stack">
  <a class="text-link back" href={href()}>← {t('nav.browse')}</a>
  <h1>{t('retired.title')}</h1>
  <search>
    <form class="filter" action={href('/retired')} method="GET">
      {#each [['by', data.by], ['kind', data.kind], ['reason', data.reason]] as const as [name, value]}{#if value}<input type="hidden" {name} {value} />{/if}{/each}
      <div class="field"><label for="retired-query">{t('retired.query')}</label><input class="input" id="retired-query" name="q" type="search" value={data.query} maxlength="100" /></div>
      <button type="submit" class="button">{t('sources.filter')}</button>
      {#if data.query || data.by || data.kind || data.reason}<a class="text-link" href={href('/retired')}>{t('sources.clear')}</a>{/if}
    </form>
  </search>
  <div class="stack kinds">
    <nav class="chips" aria-label={t('retired.kind')}>
      {#each RETIRED_KINDS as kind (kind)}{@const on = data.kind === kind}<a class="chip" class:on aria-current={on ? 'true' : undefined} href={listed({ kind: on ? null : kind, reason: null })}>{t(`retired.kind.${kind}`)} <span class="count">{data.kinds[kind]}</span></a>{/each}
    </nav>
    {#if data.kind !== 'merged'}
      <nav class="chips" aria-label={t('entry.removeReason')}>
        {#each RETIRE_REASONS as reason (reason)}{@const on = data.reason === reason}{#if data.reasons[reason] || on}<a class="chip" class:on aria-current={on ? 'true' : undefined} href={listed({ reason: on ? null : reason })}>{t(`retired.reason.${reason}`)} <span class="count">{data.reasons[reason]}</span></a>{/if}{/each}
      </nav>
    {/if}
  </div>
  {#if data.records.length}
    <ol class="records">
      {#each data.records as record (record.id)}
        <li>
          <a class="plate" href={href(`/${recordCode(record.id)}`)} tabindex="-1" aria-hidden="true">{#if record.ids}<IdsGlyph ids={record.ids} layout={record.layout} path={data.glyphs?.[record.id]} />{/if}</a>
          <div class="about">
            <div class="name"><a class="code" href={href(`/${recordCode(record.id)}`)}>{recordCode(record.id)}</a> <span class="muted" lang="zh-Hant">{recordName(record.id)}</span>{#if record.into_id}{' → '}<a class="code" href={href(`/${recordCode(record.into_id)}`)}>{recordCode(record.into_id)}</a>{/if}</div>
            <div class="reason"><span class="badge">{t(record.reason ? `retired.reason.${record.reason}` : `retired.kind.${record.kind}`)}</span>{#if record.redacted}{' '}<span class="muted">{t('history.redacted')}</span>{:else if record.note}{' '}{record.note}{/if}</div>
            {#if record.at}<div class="muted small"><a href={listed({ by: record.by_id ?? '' })}>{record.by_name}</a>{#if record.by_agent}{' '}<AgentBadge name={record.by_agent} model={record.by_model} />{/if}{' · '}<time datetime={record.at}>{when(record.at)}</time></div>{/if}
          </div>
        </li>
      {/each}
    </ol>
  {:else}
    <p class="empty muted">{t('retired.empty')}</p>
  {/if}
  {#if data.next}<a class="button more" href={listed({ before: data.next })}>{t('browse.more')}</a>{/if}
</div>

<style>
  .back { align-self: start; color: var(--muted) }
  .filter { display: flex; flex-wrap: wrap; align-items: end; gap: 8px }
  .filter .field { flex: 0 1 22rem }
  .filter .text-link { padding: 8px }
  .kinds { gap: 8px }
  .chips .chip { border: 1px solid var(--line-strong) }
  .chips { display: flex; flex-wrap: wrap; gap: 8px }
  .records { margin: 0; padding: 0; list-style: none; border: 1px solid var(--line); border-radius: 10px; background: var(--surface) }
  .records li { display: flex; gap: 16px; padding: 14px 16px; border-top: 1px solid var(--line) }
  .records li:first-child { border-top: 0 }
  .plate { flex: none; display: grid; grid-template: 100% / 100%; place-items: center; width: 56px; height: 56px; overflow: hidden; border-radius: 6px; background: var(--surface-tile); color: var(--muted) }
  .about { display: flex; flex-direction: column; gap: 4px; min-width: 0 }
  .code { font-weight: 600; font-variant-numeric: tabular-nums }
  .code:hover, .small a:hover { text-decoration: underline }
  .reason { overflow-wrap: anywhere }
  .empty { padding: 48px 16px; text-align: center }
  .more { align-self: start }
</style>

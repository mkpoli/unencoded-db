<script lang="ts">
  import { SvelteSet } from 'svelte/reactivity'
  import Seo from '$lib/components/Seo.svelte'
  import { href, locale, t } from '$lib/t'
  import type { MessageKey } from '$lib/i18n'
  import type { LeaderboardKind } from '$lib/server/people'

  const KINDS: readonly LeaderboardKind[] = ['all', 'records', 'evidence', 'edits', 'curation', 'streak']
  const BREAKDOWN = [
    { key: 'records', field: 'records_created' },
    { key: 'evidence', field: 'evidence_added' },
    { key: 'edits', field: 'edits_made' },
    { key: 'curation', field: 'curation_actions' },
  ] as const

  const COUNT_KEYS: Record<LeaderboardKind, [MessageKey, MessageKey]> = {
    all: ['people.change', 'people.changes'],
    records: ['people.record', 'people.records'],
    evidence: ['people.evidenceOne', 'people.evidenceMany'],
    edits: ['people.edit', 'people.edits'],
    curation: ['people.curationOne', 'people.curationMany'],
    streak: ['people.streakOne', 'people.streakMany'],
  }

  let { data } = $props()
  const number = $derived(new Intl.NumberFormat(locale()))
  const loaded = new SvelteSet<string>()
  // A picture that arrived before the page came alive has already said so.
  const arrived = (id: string) => (img: HTMLImageElement) => { if (img.complete && img.naturalWidth) loaded.add(id) }
  const isAnon = (name: string) => /^anon-[0-9a-f]{6}$/.test(name)
  const initial = (name: string) => isAnon(name) ? null : [...name.replace(/^[^\p{L}\p{N}]+/u, '') || name][0].toUpperCase()
  const formatTotal = (count: number, kind: LeaderboardKind = data.kind) => {
    const [one, many] = COUNT_KEYS[kind]
    return t(count === 1 ? one : many, { n: number.format(count) })
  }
  const kindHref = (kind: LeaderboardKind) => kind === 'all' ? href('/u') : `${href('/u')}?kind=${kind}`
  const pageHref = (page: number) => data.kind === 'all' ? `?page=${page}` : `?kind=${data.kind}&page=${page}`
  const breakdownOf = (row: { records_created: number; evidence_added: number; edits_made: number; curation_actions: number }) =>
    BREAKDOWN.map(({ key, field }) => ({ key, count: row[field] })).filter(part => part.count > 0)
</script>

<Seo title={t('people.title')} />
<div class="page narrow stack ranking">
  <header class="ranking-head">
    <p class="overline">{t('people.overline')}</p>
    <h1>{t('people.title')}</h1>
    <nav class="ranking-tabs" aria-label={t('people.overline')}>
      {#each KINDS as tab (tab)}
        <a
          class="ranking-tab"
          href={kindHref(tab)}
          aria-current={data.kind === tab ? 'page' : undefined}
          data-sveltekit-noscroll
        >{t(`people.kind.${tab}` as MessageKey)}</a>
      {/each}
    </nav>
  </header>

  {#if data.mine && data.person}
    {@const myParts = data.kind === 'all' ? breakdownOf(data.mine) : []}
    <div class="ranking-me">
      <span class="ranking-me-place">{data.mine.place ? `#${number.format(data.mine.place)}` : '—'}</span>
      <span class="ranking-me-who">
        <a class="name-link" href={href(`/u/${data.person.id}`)}><strong>{t('people.me')}</strong></a>
        {#if !data.mine.place}
          <small>{t('people.meUnranked')}</small>
        {/if}
        {#if myParts.length}
          <span class="breakdown">
            {#each myParts as part, i (part.key)}{#if i > 0}<span class="sep" aria-hidden="true">·</span>{/if}<span>{t(`people.kind.${part.key}` as MessageKey)} {number.format(part.count)}</span>{/each}
          </span>
        {/if}
      </span>
      <a class="history-link" href={href(`/u/${data.person.id}`)}>{t('people.history')} ↗</a>
      <span class="total" class:streak-total={data.kind === 'streak' && data.mine.total > 0}>
        {#if data.kind === 'streak' && data.mine.total > 0}<span aria-hidden="true">🔥</span>{/if}{formatTotal(data.mine.total)}
      </span>
    </div>
  {/if}

  {#if data.people.length}
    <ol class="people" start={data.first}>
      {#each data.people as person, i (person.id)}
        {@const place = data.first + i}
        {@const anon = isAnon(person.name)}
        {@const letter = initial(person.name)}
        {@const parts = data.kind === 'all' ? breakdownOf(person) : []}
        <li
          class:mine={person.id === data.person?.id}
          class:podium={place <= 3}
          data-place={place <= 3 ? place : undefined}
        >
          <span class="place">{number.format(place)}</span>
          <span class="avatar" class:unnamed={!letter} aria-hidden="true">
            {#if !loaded.has(person.id)}{letter ?? '?'}{/if}
            {#if person.atlas}<img class:shown={loaded.has(person.id)} src="/api/people/{person.id}/picture" alt="" width="30" height="30" loading="lazy" decoding="async" onload={() => loaded.add(person.id)} {@attach arrived(person.id)} />{/if}
          </span>
          <span class="who">
            <span class="name-row">
              <a class="name-link" aria-current={person.id === data.person?.id ? 'true' : undefined} href={href(`/u/${person.id}`)}>{anon ? t('people.anonymous') : person.name}</a>
              {#if data.kind !== 'streak' && person.streak > 0}
                <span class="streak-pill" title={formatTotal(person.streak, 'streak')} aria-label={formatTotal(person.streak, 'streak')}>
                  <span aria-hidden="true">🔥</span><span>{number.format(person.streak)}</span>
                </span>
              {/if}
            </span>
            {#if anon}<small class="anon-id">{person.name}</small>{/if}
            {#if parts.length}
              <span class="breakdown">
                {#each parts as part, j (part.key)}{#if j > 0}<span class="sep" aria-hidden="true">·</span>{/if}<span>{t(`people.kind.${part.key}` as MessageKey)} {number.format(part.count)}</span>{/each}
              </span>
            {/if}
          </span>
          <a class="history-link" href={href(`/u/${person.id}`)}>{t('people.history')} ↗</a>
          <span class="total" class:streak-total={data.kind === 'streak'}>
            {#if data.kind === 'streak'}<span aria-hidden="true">🔥</span>{/if}{formatTotal(person.total)}
          </span>
        </li>
      {/each}
    </ol>
  {:else}
    <div class="empty">
      <span class="empty-mark" aria-hidden="true">∅</span>
      <p class="muted">{t(data.kind === 'all' ? 'person.empty' : 'people.emptyKind')}</p>
    </div>
  {/if}
  {#if data.next}<a class="button more" href={pageHref(data.next)}>{t('browse.more')}</a>{/if}
</div>

<style>
  .ranking { gap: 14px }
  .ranking-head { display: flex; flex-direction: column; gap: 6px }
  .overline { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; letter-spacing: 1.2px; text-transform: uppercase; color: var(--muted) }
  .ranking-tabs {
    display: flex;
    gap: 6px;
    margin-top: 8px;
    overflow-x: auto;
    scrollbar-width: none;
    scroll-snap-type: inline proximity;
    --fade-size: 2rem;
    scroll-padding-inline: var(--fade-size);
    mask:
      linear-gradient(black, black) no-clip subtract,
      linear-gradient(to right, black, transparent) 0 0 / var(--ranking-fade-start) 100% no-repeat no-clip,
      linear-gradient(to right, transparent, black) 100% 0 / var(--ranking-fade-end) 100% no-repeat no-clip;
    animation: ranking-fade-start linear both, ranking-fade-end linear both;
    animation-timeline: scroll(self inline);
    animation-range: 0 var(--fade-size), calc(100% - var(--fade-size)) 100%;
  }
  .ranking-tabs::-webkit-scrollbar { display: none }
  @keyframes ranking-fade-start { to { --ranking-fade-start: var(--fade-size) } }
  @keyframes ranking-fade-end { from { --ranking-fade-end: var(--fade-size) } }
  .ranking-tab {
    position: relative;
    flex: none;
    scroll-snap-align: start;
    font-size: 12px;
    padding: 6px 12px;
    border-radius: 999px;
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--muted);
    white-space: nowrap;
  }
  .ranking-tab:hover { color: var(--ink); border-color: var(--line-strong) }
  .ranking-tab[aria-current="page"] {
    border-color: var(--accent);
    box-shadow: inset 0 0 0 1px var(--accent);
    background: var(--accent-light);
    color: var(--accent);
    font-weight: 500;
  }

  .ranking-me {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 12px 14px;
    border: 1px solid var(--accent-light);
    border-radius: 10px;
    background: var(--accent-hover);
    font-size: 13px;
  }
  .ranking-me-place { flex: 0 0 38px; text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; color: var(--accent); font-size: 15px }
  .ranking-me-who { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px }
  .ranking-me-who small { font-size: 11px; color: var(--muted) }

  .people { margin: 0; padding: 0; list-style: none; border-top: 1px solid var(--line) }
  .people li { display: flex; align-items: center; gap: 14px; padding: 12px 8px; border-bottom: 1px solid var(--line); font-size: 13px }
  .people li:hover { background: var(--surface-tile) }
  .people li.mine { background: var(--accent-hover); box-shadow: inset 3px 0 var(--accent) }
  .place { flex: 0 0 34px; color: var(--muted); font-variant-numeric: tabular-nums; text-align: right }
  .podium[data-place="1"] { --medal: light-dark(#b07d12, #f2c94c) }
  .podium[data-place="2"] { --medal: light-dark(#64748b, #cbd5e1) }
  .podium[data-place="3"] { --medal: light-dark(#a45a2a, #e09662) }
  .podium .place { color: var(--medal, var(--ink)); font-size: 15px; font-weight: 600 }
  .avatar { position: relative; overflow: hidden; display: grid; flex: 0 0 30px; place-items: center; height: 30px; border-radius: 50%; background: var(--accent-light); color: var(--accent); font-size: 13px; font-weight: 600 }
  .avatar img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; visibility: hidden }
  .avatar img.shown { visibility: visible }
  .mine .avatar { background: var(--surface) }
  .avatar.unnamed { background: var(--surface-badge); color: var(--muted); font-weight: 400 }
  .podium .avatar { box-shadow: 0 0 0 2px var(--medal, var(--accent-light)) }

  .who { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 3px }
  .name-row { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 6px 8px; min-width: 0 }
  .name-link { color: inherit; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100% }
  .name-link:hover { text-decoration: underline; text-underline-offset: 2px }
  .anon-id { font-size: 10px; color: var(--muted); font-family: ui-monospace, SFMono-Regular, Menlo, monospace }
  .breakdown { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 6px; font-size: 11px; line-height: 1.35; color: var(--muted); font-variant-numeric: tabular-nums }
  .sep { opacity: .55 }
  .streak-pill {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-size: 10px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    padding: 2px 7px;
    border-radius: 999px;
    background: color-mix(in oklab, #e07020 14%, transparent);
    color: light-dark(#a84300, #f5a25d);
    border: 1px solid color-mix(in oklab, #e07020 35%, transparent);
    white-space: nowrap;
    flex-shrink: 0;
  }
  .history-link { font-size: 11px; color: var(--muted); white-space: nowrap; flex-shrink: 0 }
  .history-link:hover { color: var(--accent); text-decoration: underline; text-underline-offset: 2px }
  .total { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 4px; font-weight: 500; font-variant-numeric: tabular-nums }
  .total.streak-total { color: light-dark(#a84300, #f5a25d) }
  .more { align-self: start }
  .empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 36px 16px; text-align: center }
  .empty-mark { font-size: 28px; color: var(--muted); line-height: 1 }

  @media (max-width: 700px) {
    .history-link { display: none }
    .people li { gap: 10px; padding-inline: 2px }
    .place { flex-basis: 24px }
  }
  @media (forced-colors: active) {
    .ranking-tab[aria-current="page"] { border: 2px solid Highlight }
    .people li.mine { border-inline-start: 3px solid Highlight }
    .podium .avatar { border: 2px solid Highlight }
  }
</style>

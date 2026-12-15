<script lang="ts">
  import { page } from '$app/state'
  import { recordCode, recordPath } from '$lib/code'
  import IdsGlyph from '$lib/components/IdsGlyph.svelte'
  import { groupsFor, overlaps, type Group } from '$lib/traditions'
  import { href, t } from '$lib/t'
  import Network from './Network.svelte'
  import type { PageData } from './$types'

  let { data }: { data: NonNullable<PageData['graph']> } = $props()
  const combined = $derived(page.url.searchParams.get('group') === 'sawndip')
  const coverage = $derived(combined
    ? [data.sawndip, ...data.coverage.filter(row => row.group !== 'zhuang' && row.group !== 'bouyei')]
    : data.coverage)
  const graph = $derived(overlaps(data.records, combined))
  const base = $derived(href('/traditions' + (combined ? '?group=sawndip' : '')))
  const link = (param: string) => base + (combined ? '&' : '?') + param
  const groups: Group[] = $derived(combined
    ? ['sawndip', 'nom', 'maonan', 'miao', 'yao']
    : ['zhuang', 'nom', 'bouyei', 'maonan', 'miao', 'yao'])
  const focus = $derived(groups.find(key => key === page.url.searchParams.get('focus')))
  const visible = $derived(focus ? graph.shared.filter(r => groupsFor(r.tags, combined).includes(focus)) : graph.shared)
  const pairs = $derived(graph.pairs.filter(p => !focus || p.a === focus || p.b === focus))
  const active = $derived(pairs.find(p => p.key === page.url.searchParams.get('pair')))
  const name = (key: Group) => t(`traditions.${key}`)
  const points: Record<Group, [number, number]> = {
    zhuang: [50, 11], nom: [84, 34], bouyei: [84, 66], maonan: [50, 89],
    miao: [16, 66], yao: [16, 34], sawndip: [50, 11],
  }
  const nodes = $derived.by(() => {
    return Object.fromEntries(groups.map(key => {
      const [x, y] = combined && key === 'nom' ? [82, 44] : points[key]
      const count = graph.shared.filter(record => groupsFor(record.tags, combined).includes(key)).length
      return [key, { x, y, title: name(key), label: t(count === 1 ? 'source.record' : 'source.records', { n: count }),
        active: key === focus, endpoint: key === active?.a || key === active?.b, url: key === focus ? base : link('focus=' + key) }]
    }))
  })
  const edges = $derived(graph.pairs.map(p => ({ a: p.a, b: p.b, url: link('pair=' + p.key), weight: p.records.length,
    active: active ? active.key === p.key : p.a === focus || p.b === focus })))
</script>

<div class="row toolbar">
  <div class="row">
    {#each [false, true] as group}
      <a class="button" class:primary={combined === group} aria-current={combined === group ? 'true' : undefined}
        href={href('/traditions' + (group ? '?group=sawndip' : ''))} data-sveltekit-noscroll>{t(group ? 'traditions.combined' : 'traditions.split')}</a>
    {/each}
  </div>
  {#if data.partial}<span class="badge">{t('traditions.partial')}</span>{/if}
  {#if graph.shared.length}
    <a class="text-link small" rel="nofollow" href={href('/traditions/shared.csv' + (combined ? '?group=sawndip' : ''))} download="shared-records.csv">{t('traditions.download')}</a>
  {/if}
</div>
<div class="split">
  <Network {nodes} {edges} />
  <div class="side stack">
    <div class="row top">
      <h2>{t('traditions.total', { n: visible.length })}</h2>
      {#if focus || active}<a href={base} class="text-link small" data-sveltekit-noscroll>{t('sourceGraph.showAll')}</a>{/if}
    </div>
    {#if !active && visible.length}
      <div class="strip">
        {#each visible.slice(0, 12) as record (record.id)}
          <a href={href(recordPath(record.id))} title={record.ids ?? recordCode(record.id)} aria-label={recordCode(record.id)}>
            {#if record.ids}<IdsGlyph ids={record.ids} layout={record.layout} path={data.glyphs[record.id]} />{:else}{recordCode(record.id)}{/if}
          </a>
        {/each}
      </div>
    {/if}
    <div class="pairs">
      {#each pairs as pair (pair.key)}
        <a class="pair" aria-current={pair === active ? 'true' : undefined}
          href={pair === active ? base : link('pair=' + pair.key)} data-sveltekit-noscroll>
          <span>{name(pair.a)} · {name(pair.b)}</span>
          <span class="badge">{pair.records.length}</span>
        </a>
        {#if pair === active}
          <div class="tiles">
            {#each pair.records as record (record.id)}
              <a href={href(recordPath(record.id))} title={record.ids ?? recordCode(record.id)}>
                <span class="plate">
                  {#if record.ids}<IdsGlyph ids={record.ids} layout={record.layout} path={data.glyphs[record.id]} />
                  {:else}<span class="muted">{t('browse.noImage')}</span>{/if}
                </span>
                {recordCode(record.id)}
              </a>
            {/each}
          </div>
        {/if}
      {:else}
        <p class="muted">{t('traditions.empty')}</p>
      {/each}
    </div>
  </div>
</div>
<details class="references">
  <summary>{t('traditions.method')}</summary>
  <p>{t('traditions.rule')} {t('traditions.ruleGrouped')}</p>
  <p>{t('traditions.coverageNote')}</p>
</details>
<section class="coverage">
  <h2>{t('traditions.coverage')}</h2>
  <table>
    <thead><tr><th scope="col">{t('tagType.script')}</th><th scope="col">{t('nav.browse')}</th><th scope="col">{t('traditions.both')}</th></tr></thead>
    <tbody>
      {#each coverage as row}
        <tr><th scope="row">{name(row.group)}</th><td>{row.count}</td><td>{row.both}</td></tr>
      {/each}
    </tbody>
  </table>
</section>

<style>
  .toolbar, .top { justify-content: space-between }
  .toolbar { padding: 14px 20px; border-bottom: 1px solid var(--line) }
  .pair { display: flex; justify-content: space-between; align-items: center; padding: 8px 10px; gap: 8px; border-radius: 6px }
  .pair:hover, .tiles a:hover { background: var(--accent-hover); color: var(--accent) }
  .pair[aria-current] { background: var(--accent-light); color: var(--accent) }
  .pair[aria-current] .badge { background: var(--accent-solid); color: var(--on-color) }
  .strip { display: flex; flex-wrap: wrap; gap: 5px }
  .strip a { display: grid; place-items: center; width: 36px; height: 36px; background: var(--surface-sunken); border-radius: 5px; font-size: 10px }
  .strip a:hover { color: var(--accent); background: var(--accent-light) }
  .tiles { display: flex; flex-wrap: wrap; gap: 6px; padding: 10px 0; max-height: 240px; overflow: auto }
  .tiles a { display: grid; justify-items: center; border-radius: 6px; font-size: 12px; padding: 4px }
  .plate { display: grid; place-items: center; width: 56px; height: 56px }
  .coverage { padding: 18px 20px; border-top: 1px solid var(--line) }
  table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; margin-top: 12px }
  th, td { text-align: right; padding: 6px; font-weight: 400 }
  thead th { font-size: 13px; color: var(--muted) }
  th:first-child { text-align: left }
  tbody tr { border-top: 1px solid var(--line) }
  @media (max-width: 540px) {
    .toolbar, .coverage { padding: 14px }
    .toolbar .row { gap: 5px }
  }
</style>

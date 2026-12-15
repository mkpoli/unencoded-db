<script lang="ts">
  import { page } from '$app/state'
  import IdsGlyph from '$lib/components/IdsGlyph.svelte'
  import { href, t } from '$lib/t'
  import Network from './Network.svelte'

  // Selected connections from NGWU YOH's sketch and 渚's follow-up, 13 December
  // (personal communication). No direction or date of transmission is established.
  const points = {
    han: [17, 15, '通用漢字'], nom: [50, 15, '字喃'], yue: [83, 15, '粵語字'],
    signs: [17, 50, '象形符號'], sawndip: [50, 50, '方塊僮字'], maonan: [83, 50, '方塊毛南字'],
    latin: [33, 85, 'A–Z'], digits: [67, 85, '0–9'],
  } as const
  const links = [
    ['han', 'nom'], ['han', 'sawndip'], ['nom', 'sawndip'], ['yue', 'sawndip'],
    ['signs', 'sawndip'], ['sawndip', 'maonan'], ['latin', 'sawndip'], ['digits', 'sawndip'],
  ]
  const url = (key: string) => href('/traditions?view=proposals&focus=' + key)
  const focus = $derived(page.url.searchParams.get('focus') ?? '')
  const selected = $derived(Object.hasOwn(points, focus) ? focus : 'sawndip')
  const nodes = $derived(Object.fromEntries(Object.entries(points).map(([key, [x, y, label]]) =>
    [key, { x, y, label, title: t(`traditions.${key}`), url: url(key), active: key === selected }])))
  const edges = $derived(links.map(([a, b]) => ({ a, b, active: a === selected || b === selected })))
  let { ids, path }: { ids: string; path: string | null } = $props()
</script>

<div class="split">
  <Network {nodes} {edges} proposed />
  <div class="side stack">
    <div class="row">
      <h2>{nodes[selected].title}</h2>
      <span class="badge uncertain">{t('traditions.hypothesis')}</span>
    </div>
    <div class="row">
      {#each edges.filter(edge => edge.active) as edge}
        {@const other = nodes[edge.a === selected ? edge.b : edge.a]}
        <a class="tag-chip" data-tag-type="script" href={other.url} data-sveltekit-noscroll>{other.title}</a>
      {/each}
    </div>
    {#if ['latin', 'sawndip'].includes(selected)}
      <a class="example" href={'https://ids.mkpo.li/' + encodeURIComponent(ids)}>
        {#if path}<span class="plate"><IdsGlyph {ids} {path} /></span>{/if}
        <span><strong>{ids}</strong> ↗<br/><span class="muted small">𰀠 · U+30020 · {t('traditions.origin')}</span></span>
      </a>
    {/if}
    <details open>
      <summary>{t('traditions.evidence')}</summary>
      <p>{t('traditions.proposalNote')}</p>
      {#if selected === 'latin' || selected === 'sawndip'}<p>{t('traditions.caution')}</p>{/if}
      {#if selected === 'latin'}<p>{t('traditions.letterNote')}</p>{/if}
      {#if selected === 'digits'}<p>{t('traditions.digitNote')}</p>{/if}
    </details>
  </div>
</div>
<details class="references" open>
  <summary>{t('traditions.source')}</summary>
  <p>NGWU YOH, 渚 · 12-13 22:14–22:21 · {t('traditions.communication')}</p>
  <p>Gen Kojitani (2024) · <a class="text-link" href="https://www.unicode.org/irg/docs/n2744-IRGN2741Response.pdf#page=8">IRG N2744, 8–11</a> · <a class="text-link" href="https://drive.google.com/file/d/1yqzaaIfDuEw4vTRyF-hRDjz4EvwmhyLY/view">0–9, 100–102</a></p>
  <p>ISO/IEC 10646 (2026) · <a class="text-link" href="https://www.unicode.org/iso10646/edition7/charts/blocks/U30000.pdf#page=2">U+30020</a></p>
</details>

<style>
  .example { display: flex; gap: 16px; align-items: center }
  .example:hover { color: var(--accent) }
  .plate { display: block; width: 80px; height: 80px; border-radius: 7px; background: var(--surface-sunken) }
  .example strong { font-size: 20px; font-weight: 500 }
  .uncertain { color: var(--uncertain-ink); background: var(--uncertain-badge) }
</style>

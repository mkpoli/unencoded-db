<script lang="ts">
  import { page } from '$app/state'
  import { href, locale, t } from '$lib/t'

  // Holm (2020), p. 200, numerical lists. Keep the conflicting prose reading in the method notes.
  const samples = [
    ['Cao Bằng · Nùng', 'ritual', 73.8, 41.5],
    ['Cao Bằng · Tày', 'ritual', 71.9, 36.4],
    ['napo', 'ritual', 70.8, 54.0],
    ['tianbao', 'songs', 48.6, 30.6],
    ['Lạng Sơn · Tày', 'wedding', 34.9, 37.5],
    ['Cao Bằng · Tày', 'wedding', 29.6, 23.3],
  ] as const
  const bama = $derived(page.url.searchParams.get('sample') === 'bama')
  const percent = $derived(new Intl.NumberFormat(locale(), { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 }))
</script>

<div class="stack chart">
  <div class="row">
    <h2>{t('traditions.agreement')}</h2>
    <span class="badge">{t('traditions.words')}</span>
  </div>
  <div class="row">
    <span class="muted">{t('traditions.reference')}</span>
    {#each ['jingxi', 'bama'] as key}
      <a class="button" class:primary={bama === (key === 'bama')} aria-current={bama === (key === 'bama') ? 'true' : undefined}
        href={href('/traditions?view=manuscripts&sample=' + key)} data-sveltekit-noscroll>{t(`traditions.${key}`)}</a>
    {/each}
  </div>
  {#each samples as [place, genre, first, second]}
    {@const value = bama ? second : first}
    <div class="sample">
      <span>{place === 'napo' || place === 'tianbao' ? t(`traditions.${place}`) : place}<br/><small class="muted">{t(`traditions.${genre}`)}</small></span>
      <div class="bar"><div style:width="{value}%"></div></div>
      <strong>{percent.format(value / 100)}</strong>
    </div>
  {/each}
  <a class="text-link small" href="https://doi.org/10.1177/2513850220940044">David Holm (2020) · The Tày and Zhuang vernacular scripts: Preliminary comparisons · 197–200</a>
</div>
<details class="references">
  <summary>{t('traditions.method')}</summary>
  <p>{t('traditions.compare')}</p>
  <p>{t('traditions.discrepancy')}</p>
</details>

<style>
  .chart { padding: clamp(15px, 3vw, 28px) }
  .sample { display: grid; align-items: center; grid-template-columns: min(38%, 180px) 1fr 4.7em; gap: 12px }
  .sample strong { text-align: right; font-variant-numeric: tabular-nums }
  .bar { background: var(--surface-sunken); border-radius: 4px; overflow: hidden }
  .bar div { height: 12px; background: var(--accent) }
</style>

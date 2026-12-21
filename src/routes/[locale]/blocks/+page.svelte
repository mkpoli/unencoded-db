<script lang="ts">
  import Seo from '$lib/components/Seo.svelte'
  import UnicodeBlockPieChart from '$lib/components/UnicodeBlockPieChart.svelte'
  import { browseHref } from '$lib/browse-params'
  import { href, t } from '$lib/t'
  let { data } = $props()
</script>

<Seo title={t('unicodeBlock.title')} />
<div class="page narrow stack blocks-page">
  <header class="stack head">
    <h1>{t('unicodeBlock.title')}</h1>
    {#if data.sections.length + (data.planned.length ? 1 : 0) > 1}
      <nav class="jumps" aria-label={t('field.status')}>
        {#each data.sections as section (section.status)}
          <a class="chip" href="#{section.status}">
            {t(`status.${section.status}`)} <span class="n">{section.total}</span>
          </a>
        {/each}
        {#if data.planned.length}
          <a class="chip" href="#planned">
            {t('unicodeBlock.planned')} <span class="n">{data.planned.reduce((sum, item) => sum + item.n, 0)}</span>
          </a>
        {/if}
      </nav>
    {/if}
  </header>

  {#if data.sections.length || data.planned.length}
    <div class="sections stack">
      {#each data.sections as section (section.status)}
        <section class="panel stack" id={section.status}>
          <div class="panel-head">
            <h2>{t(`status.${section.status}`)}</h2>
            <a class="text-link small" href={browseHref(href(), { filter: section.status })}>{t('unicodeBlock.browseStatus')} →</a>
          </div>
          <UnicodeBlockPieChart
            status={section.status}
            slices={section.slices}
            total={section.total}
            hrefFor={block => browseHref(href(), { filter: section.status, block })}
          />
        </section>
      {/each}
      {#if data.planned.length}
        <section class="panel stack" id="planned">
          <div class="panel-head">
            <h2>{t('unicodeBlock.planned')}</h2>
          </div>
          <ul class="planned">
            {#each data.planned as item (item.block)}
              <li>
                <a href={browseHref(href(), { block: item.block })} title={t('unicodeBlock.plannedNote')}>
                  <span class="name">{t(`unicodeBlock.${item.block}`)}</span>
                  <span class="source">IRG WS2024</span>
                  <span class="n">{item.n}</span>
                </a>
              </li>
            {/each}
          </ul>
        </section>
      {/if}
    </div>
  {:else}
    <p class="empty muted">{t('browse.emptyAll')}</p>
  {/if}
</div>

<style>
  .blocks-page { gap: 24px }
  .head { gap: 12px }
  .jumps { display: flex; flex-wrap: wrap; gap: 6px }
  .jumps .n { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums }
  .sections { gap: 20px }
  .panel { gap: 14px; padding: 20px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); scroll-margin-top: 20px }
  .panel-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 8px 16px }
  .panel-head h2 { margin: 0; font-size: 17px; font-weight: 600 }
  .empty { padding: 48px 16px; text-align: center }
  .planned { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none }
  .planned a { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: baseline; gap: 12px; min-block-size: var(--target-size, 40px); padding: 8px 12px; border: 1px solid var(--line); border-radius: 7px; color: inherit; text-decoration: none }
  .planned a:hover { border-color: var(--accent); background: var(--accent-light) }
  .planned .name { font-weight: 500 }
  .planned .source { color: var(--muted); font-size: 12px }
  .planned .n { font-variant-numeric: tabular-nums }
</style>

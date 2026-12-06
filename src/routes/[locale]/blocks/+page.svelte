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
    {#if data.sections.length > 1}
      <nav class="jumps" aria-label={t('field.status')}>
        {#each data.sections as section (section.status)}
          <a class="chip" href="#{section.status}">
            {t(`status.${section.status}`)} <span class="n">{section.total}</span>
          </a>
        {/each}
      </nav>
    {/if}
  </header>

  {#if data.sections.length}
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
</style>

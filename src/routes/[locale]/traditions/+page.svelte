<script lang="ts">
  import Seo from '$lib/components/Seo.svelte'
  import { href, t } from '$lib/t'
  import Manuscripts from './Manuscripts.svelte'
  import Proposals from './Proposals.svelte'
  import Shared from './Shared.svelte'

  let { data } = $props()
  const tabs = ['overlap', 'proposals', 'manuscripts']
  const view = $derived(data.view)
</script>

<Seo title={t('traditions.title')} description={t('traditions.rule')} />

<div class="page stack">
  <div class="row head">
    <h1>{t('traditions.title')}</h1>
    <a class="text-link muted" href={href('/tags')}>{t('nav.tags')} →</a>
  </div>
  <nav aria-label={t('nav.traditions')}>
    {#each tabs as tab}
      <a href={href('/traditions' + (tab === 'overlap' ? '' : '?view=' + tab))}
        aria-current={view === tab ? 'page' : undefined} data-sveltekit-noscroll>{t(`traditions.${tab}`)}</a>
    {/each}
  </nav>
  <section class="workspace" aria-label={t(`traditions.${view}`)}>
    {#if data.view === 'manuscripts'}
      <Manuscripts />
    {:else if data.view === 'proposals'}
      <Proposals ids={data.ids} path={data.path} />
    {:else}
      <Shared data={data.graph} />
    {/if}
  </section>
  <div class="row files">
    <a class="text-link" href="/traditions/occurrences.csv" download>{t('traditions.occurrences')}</a>
    <a class="text-link" href="/traditions/links.csv" download>{t('traditions.links')}</a>
  </div>
</div>

<style>
  .head { justify-content: space-between }
  nav { display: flex; gap: clamp(12px, 3vw, 28px); border-bottom: 1px solid var(--line) }
  nav a { color: var(--muted); padding: 5px 0 10px; border-bottom: 2px solid transparent; text-align: center }
  nav a[aria-current], nav a:hover { color: var(--ink); border-color: var(--ink) }
  nav a[aria-current] { font-weight: 600 }
  .workspace { border: 1px solid var(--line); border-radius: 10px; background: var(--surface); overflow: clip }
  .workspace :global(.split) { display: grid; grid-template-columns: minmax(0, 1.65fr) minmax(320px, 1fr); align-items: center }
  .workspace :global(.side) { padding: 20px; border-left: 1px solid var(--line); align-self: stretch; gap: 14px }
  .workspace :global(details) { color: var(--muted); font-size: 13px }
  .workspace :global(summary) { cursor: pointer; color: var(--ink); font-weight: 500 }
  .workspace :global(details p) { margin-top: 6px }
  .workspace :global(.references) { padding: 14px 20px; border-top: 1px solid var(--line) }
  .workspace :global(.button) { min-block-size: 32px; padding: 5px 10px; font-size: 13px }
  .files { font-size: 13px; gap: 18px; color: var(--muted) }
  @media (max-width: 820px) {
    .workspace :global(.split) { grid-template-columns: minmax(0, 1fr) }
    .workspace :global(.side) { border: 0; border-top: 1px solid var(--line); padding: 14px }
    nav a { font-size: 13px; flex: 1 }
  }
</style>

<script lang="ts">
  import Seo from '$lib/components/Seo.svelte'
  import { CHECK_PASSES, PAUSE_DAYS } from '$lib/hold'
  import { RETIRE_OVER } from '$lib/retire'
  import { RULES_CHANGED } from '$lib/rules'
  import { WARN_AT, WARN_DAYS } from '$lib/warning'
  import { href, t } from '$lib/t'

  const SECTIONS = [
    { name: 'evidence', points: ['rules.evidence.1', 'rules.evidence.2', 'rules.evidence.3'] },
    { name: 'selfMade', points: ['rules.selfMade.0', 'rules.selfMade.1', 'rules.selfMade.2', 'rules.selfMade.3'] },
    { name: 'weak', points: ['rules.weak.1', 'rules.weak.2'] },
    { name: 'retired', points: ['rules.retired.1', 'rules.retired.2', 'rules.retired.3', 'rules.retired.4', 'rules.retired.5'] },
    { name: 'warning', points: ['rules.warning.1', 'rules.warning.2', 'rules.warning.3'] },
    { name: 'check', points: ['rules.check.1', 'rules.check.2', 'rules.check.3', 'rules.check.4'] },
    { name: 'pause', points: ['rules.pause.1', 'rules.pause.2', 'rules.pause.3', 'rules.pause.4'] },
  ] as const
  const WHO = ['anyone', 'over', 'own', 'moderator'] as const
</script>

<Seo title={t('rules.title')} description={t('rules.short')} />
<div class="page narrow stack">
  <header class="heading"><h1>{t('rules.title')}</h1><p class="muted">{t('rules.updated')} <time datetime={RULES_CHANGED}>{RULES_CHANGED}</time></p></header>
  {#each SECTIONS as section (section.name)}
    <section id={section.name}>
      <h2>{t(`rules.${section.name}.title`)}</h2>
      <ul>{#each section.points as point (point)}<li>{t(point, { n: WARN_AT, days: WARN_DAYS, first: PAUSE_DAYS[0], later: PAUSE_DAYS[1], passes: CHECK_PASSES })}</li>{/each}</ul>
      {#if section.name === 'retired'}<p><a class="text-link" href={href('/retired')}>{t('retired.title')}</a></p>{/if}
    </section>
  {/each}
  <section id="who">
    <h2>{t('rules.who.title')}</h2>
    <dl>
      {#each WHO as who (who)}<div><dt>{t(`rules.who.${who}`, { n: RETIRE_OVER })}</dt><dd>{t(`rules.who.${who}.can`)}</dd></div>{/each}
    </dl>
  </section>
</div>

<style>
  .heading { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 6px 16px }
  .heading p { margin: 0; font-size: 14px }
  section { display: flex; flex-direction: column; gap: 10px; scroll-margin-block-start: 16px }
  h2, ul, dl, section p { margin: 0 }
  ul { display: flex; flex-direction: column; gap: 6px; padding-inline-start: 1.25em }
  dl { border-block-start: 1px solid var(--line) }
  dl > div { display: grid; grid-template-columns: minmax(0, 14em) minmax(0, 1fr); gap: 4px 20px; padding-block: 10px; border-block-end: 1px solid var(--line) }
  dt { font-weight: 600 }
  dd { margin: 0 }
  @media (max-width: 600px) { dl > div { grid-template-columns: minmax(0, 1fr) } }
</style>

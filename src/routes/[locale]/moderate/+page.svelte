<script lang="ts">
  import HoldList from '$lib/components/HoldList.svelte'
  import WarningList from '$lib/components/WarningList.svelte'
  import Seo from '$lib/components/Seo.svelte'
  import { href, t, when } from '$lib/t'
  import { recordCode } from '$lib/code'
  let { data } = $props()
  function more(name: keyof typeof data.cursors, value: number) {
    const cursors = { ...data.cursors, [name]: value }
    const params = new URLSearchParams()
    for (const [key, cursor] of Object.entries(cursors)) if (cursor !== null) params.set(key, String(cursor))
    return href(`/moderate?${params}`)
  }
</script>

<Seo title={t('moderate.title')} />
<div class="page narrow stack">
  <h1>{t('moderate.title')}</h1>
  {#if !data.reports.length}<p class="muted">{t('moderate.empty')}</p>{/if}
  <ol class="reports">
    {#each data.reports as report (report.id)}
      <li>
        <div><a class="text-link" href={href(`/${recordCode(report.entry_id)}`)}>{report.ids || t('entry.record', { id: recordCode(report.entry_id) })}</a>{#if report.sighting_id}{' · '}{t('entry.sightings')} #{report.sighting_id}{/if}{#if report.removal}{' '}<span class="badge">{t('entry.proposeRemove')} · {t(`retired.reason.${report.removal}`)}</span>{/if}{#if report.put_back}{' '}<span class="badge">{t('retired.proposeBack')}</span>{/if}{#if report.merge_with}{' '}<span class="badge">{t('duplicate.propose')} → {recordCode(report.merge_with)}</span>{/if}</div>
        <div class="muted small">{report.by_name} · <time datetime={report.at}>{when(report.at)}</time></div>
        {#if report.reason}<p class="reason">{report.reason}</p>{/if}
        {#if report.put_back && report.hidden_at}<a class="button" href={href(`/${recordCode(report.entry_id)}`)}>{t('entry.putBack')}</a>{/if}
        {#if report.removal && !report.hidden_at && !report.merged_into}<a class="button" href={href(`/${recordCode(report.entry_id)}/remove`)}>{t('entry.removeLink')}</a>{/if}
        {#if report.merge_with && !report.hidden_at && !report.merged_into}<a class="button" href={href(`/${recordCode(report.entry_id)}/duplicate?of=${report.merge_with}`)}>{t('duplicate.compare')}</a>{/if}
        <form method="POST" action={report.target_hidden_at ? '?/unhide' : '?/hide'}>
          <input type="hidden" name="report" value={report.id} />
          <button class="button" type="submit">{t(report.sighting_id ? (report.target_hidden_at ? 'moderate.unhideSighting' : 'moderate.hideSighting') : (report.target_hidden_at ? 'moderate.unhide' : 'moderate.hide'))}</button>
        </form>
        <form method="POST" action="?/resolve">
          <input type="hidden" name="report" value={report.id} />
          <button class="button" type="submit">{t('moderate.resolve')}</button>
        </form>
      </li>
    {/each}
  </ol>
  {#if data.nextReports}<a class="text-link" href={more('reportsAfter', data.nextReports)}>{t('browse.more')}</a>{/if}
  <section>
    <h2>{t('warning.list')}</h2>
    <WarningList warnings={data.warnings} named />
    {#if data.nextWarnings}<a class="text-link" href={more('warningsBefore', data.nextWarnings)}>{t('browse.more')}</a>{/if}
  </section>
  <section>
    <h2>{t('hold.list')}</h2>
    <HoldList holds={data.holds} named />
    {#if data.nextHolds}<a class="text-link" href={more('holdsBefore', data.nextHolds)}>{t('browse.more')}</a>{/if}
  </section>
  <section>
    <h2>{t('moderate.hiddenEntries')}</h2>
    <ol class="reports">
      {#each data.hiddenEntries as entry (entry.id)}
        <li>
          <div>{entry.ids ? `${entry.ids} · ` : ''}{recordCode(entry.id)} · <time datetime={entry.hidden_at}>{when(entry.hidden_at)}</time>{#if entry.removed}{' · '}{t('history.kind.remove_record')}{/if}</div>
          <form method="POST" action="?/restoreEntry"><input type="hidden" name="id" value={entry.id} /><button class="button" type="submit">{t('moderate.unhide')}</button></form>
        </li>
      {/each}
    </ol>
    {#if data.nextEntries}<a class="text-link" href={more('entriesBefore', data.nextEntries)}>{t('browse.more')}</a>{/if}
  </section>
  <section>
    <h2>{t('moderate.hiddenSightings')}</h2>
    <ol class="reports">
      {#each data.hiddenSightings as sighting (sighting.id)}
        <li>
          <div>{sighting.ids ? `${sighting.ids} · ` : ''}{recordCode(sighting.entry_id)} · {t('entry.sightings')} #{sighting.id} · {#if sighting.place}{sighting.place}{' · '}{/if}<time datetime={sighting.hidden_at}>{when(sighting.hidden_at)}</time>{#if sighting.removed}{' · '}{t('history.kind.remove')}{/if}</div>
          <form method="POST" action="?/restoreSighting"><input type="hidden" name="id" value={sighting.id} /><button class="button" type="submit">{t('moderate.unhideSighting')}</button></form>
        </li>
      {/each}
    </ol>
    {#if data.nextSightings}<a class="text-link" href={more('sightingsBefore', data.nextSightings)}>{t('browse.more')}</a>{/if}
  </section>
</div>

<style>
  .reports { list-style: none; padding: 0; margin: 0 }
  .reports li { padding: 12px 0; border-bottom: 1px solid var(--line) }
  .reason { white-space: pre-wrap; overflow-wrap: anywhere }
</style>

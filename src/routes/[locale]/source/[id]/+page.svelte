<script lang="ts">
  import SourceQuotations from '$lib/components/SourceQuotations.svelte'
  import SourceGraph from '$lib/components/SourceGraph.svelte'
  import EvidenceDate from '$lib/components/EvidenceDate.svelte'
  import Seo from '$lib/components/Seo.svelte'
  import IdsGlyph from '$lib/components/IdsGlyph.svelte'
  import EvidencePictures from '$lib/components/EvidencePictures.svelte'
  import ViaChain from '$lib/components/ViaChain.svelte'
  import ArchiveLinks from '$lib/components/ArchiveLinks.svelte'
  import { href, locale, t, when } from '$lib/t'
  import { kindName } from '$lib/source-kind'
  import { sourceHeading, sourceName } from '$lib/source-name'
  import { recordCode } from '$lib/code'
  import { pictureAlt } from '$lib/picture'
  import { sourceData } from '$lib/structured-data'
  import { ARCHIVES_MAX, ARCHIVE_URL_MAX } from '$lib/source-archives'
  import { PUBLICATION_KINDS, SOURCE_KINDS } from '$lib/scripts'
  import { SOURCE_SIGHTING_SORTS, type SourceSightingSort } from '$lib/order'
  let { data, form } = $props()
  const source = $derived(data.source)
  const sortedHref = (sort: SourceSightingSort) => sort === 'added' ? href(`/source/${source.id}`) : href(`/source/${source.id}?sort=${sort}`)
  const directCount = $derived(data.sightings.filter(sighting => !sighting.via).length)
  const editValues = $derived(form?.citationValues ?? source)
  const heading = $derived(sourceHeading(source, t))
  const structured = $derived(sourceData({ locale: locale(), source, archives: data.archives, name: heading, siteName: t('app.name'), sourcesName: t('nav.sources') }))
  const facts = [
    { key: 'title', label: 'field.title' },
    { key: 'author', label: 'field.author' },
    { key: 'container', label: 'field.container' },
    { key: 'source_kind', label: 'field.sourceKind' },
    { key: 'publication_kind', label: 'field.publicationKind' },
    { key: 'publisher', label: 'field.publisher' },
    { key: 'volume', label: 'field.volume' },
    { key: 'number', label: 'field.number' },
    { key: 'report_date', label: 'field.reportDate' },
  ] as const
  const seenFacts = [
    { key: 'page', label: 'field.page' },
    { key: 'original_date', label: 'field.originalDate' },
  ] as const
  // The card draws the thumbnail of the first picture of the first sighting that cites the work itself.
  const artwork = $derived(data.sightings.find(sighting => !sighting.via && sighting.media.length)?.media[0]?.thumb_key ?? '')
  const records = $derived(new Set(data.sightings.map(sighting => sighting.entry_id)).size)
</script>

<Seo data={structured} title={heading} description={[t('source.title'), heading, source.author, source.publisher, source.report_date].filter(Boolean).join(' · ')}
  image={href(`/source/${source.id}/card.png?v=${encodeURIComponent(artwork.slice(0, 16))}`)} imageAlt={heading} />
<div class="page narrow stack">
  <a class="text-link back" href={href('/sources')}>← {t('nav.sources')}</a>
  <section class="panel stack intro">
    <span class="badge">{t('source.title')}</span>
    <h1>{heading}</h1>
    {#if source.url && /^https?:\/\//i.test(source.url)}<a class="text-link url" href={source.url} target="_blank" rel="noopener noreferrer">{source.url} ↗</a>{/if}
    <ArchiveLinks archives={data.archives} />
    <dl class="facts">{#each facts as fact}{#if source[fact.key]}<div><dt>{t(fact.label)}</dt><dd>{#if fact.key === 'report_date'}<EvidenceDate text={source.report_date} reading={data.dates.get(source.report_date ?? '')} />{:else if fact.key === 'source_kind'}{kindName(source.source_kind)}{:else if fact.key === 'publication_kind'}{t(`publicationKind.${source.publication_kind}`)}{:else}{source[fact.key]}{/if}</dd></div>{/if}{/each}</dl>
    {#if data.copy}<a class="text-link" href={href(`/sources/copy/${data.copy.slug}`)}>{t('sources.digitizedCopy')} · {data.copy.title} · {data.copy.collection}</a>{/if}
    <div class="row"><a class="button small" href={href(`/batch?source=${source.id}`)}>{t('source.addSeveral')}</a></div>
    {#if directCount > 0 && directCount <= data.syncMax}
    <details class="edits" open={form?.citationError !== undefined}>
      <summary>{t('source.editCitation')}</summary>
      <form class="stack cite-edit" method="POST" action="?/editCitation">
        <div class="cite-grid">
          <div class="field"><label for="src-title">{t('field.title')}</label><input id="src-title" class="input" name="title" maxlength="300" value={editValues.title ?? ''} /></div>
          <div class="field"><label for="src-author">{t('field.author')}</label><input id="src-author" class="input" name="author" maxlength="300" value={editValues.author ?? ''} /></div>
          <div class="field"><label for="src-publisher">{t('field.publisher')}</label><input id="src-publisher" class="input" name="publisher" maxlength="300" value={editValues.publisher ?? ''} /></div>
          <div class="field"><label for="src-date">{t('field.reportDate')}</label><input id="src-date" class="input" name="report_date" maxlength="80" value={editValues.report_date ?? ''} /></div>
          <div class="field"><label for="src-container">{t('field.container')}</label><input id="src-container" class="input" name="container" maxlength="300" value={editValues.container ?? ''} /></div>
          <div class="field"><label for="src-url">{t('field.url')}</label><input id="src-url" class="input" type="url" name="url" maxlength="1000" autocorrect="off" autocapitalize="none" spellcheck="false" value={editValues.url ?? ''} /></div>
          <div class="field"><label for="src-volume">{t('field.volume')}</label><input id="src-volume" class="input" name="volume" maxlength="80" value={editValues.volume ?? ''} /></div>
          <div class="field"><label for="src-number">{t('field.number')}</label><input id="src-number" class="input" name="number" maxlength="80" value={editValues.number ?? ''} /></div>
          <div class="field">
            <label for="src-kind">{t('field.sourceKind')}</label>
            <select id="src-kind" class="input" name="source_kind">
              <option value=""></option>
              {#each SOURCE_KINDS as kind}<option value={kind} selected={editValues.source_kind === kind}>{kindName(kind)}</option>{/each}
            </select>
          </div>
          <div class="field">
            <label for="src-pub-kind">{t('field.publicationKind')}</label>
            <select id="src-pub-kind" class="input" name="publication_kind">
              <option value=""></option>
              {#each PUBLICATION_KINDS as kind}<option value={kind} selected={editValues.publication_kind === kind}>{t(`publicationKind.${kind}`)}</option>{/each}
            </select>
          </div>
        </div>
        <div class="field"><label for="src-summary">{t('form.summary')}</label><input id="src-summary" class="input" name="summary" maxlength="500" value={form?.citationSummary ?? ''} /></div>
        {#if form?.citationError}<p class="notice bad small" role="alert">{t(`source.editCitationError.${form.citationError}`, { max: data.syncMax })}</p>{/if}
        <div><button class="button primary" type="submit">{t('source.editCitationSave', { n: directCount })}</button></div>
      </form>
    </details>
    {/if}
    {#if data.sightings.length}
    <details class="edits" open={form?.aliasError !== undefined || data.aliases.length > 0 || data.before !== null}>
      <summary>{t('source.aliases')}{#if data.aliases.length}{` (${data.aliases.length})`}{/if}</summary>
      {#each data.aliases as alias}
        <form class="row" method="POST" action="?/removeAlias">
          <span>{alias}</span><input type="hidden" name="alias" value={alias} />
          <button class="text-button" aria-label={t('source.removeAlias', { alias })}>{t('source.remove')}</button>
        </form>
      {/each}
      <form method="POST" action="?/addAlias" class="row add">
        <label for="alias">{t('source.alias')}</label>
        <input id="alias" class="input" name="alias" maxlength="300" required value={form?.value ?? ''} />
        <button class="button">{t('source.addAlias')}</button>
      </form>
      {#if data.changes.length}
        <details id="alias-history" open={data.before !== null}><summary>{t('nav.history')}</summary>
          <ul>{#each data.changes as change (change.id)}
            <li>{t(change.removed ? 'source.aliasRemoved' : 'source.aliasAdded', { alias: change.spelling })} · <a class="text-link" href={href(`/u/${change.actor}`)}>{change.name}</a> · <time datetime={change.at}>{when(change.at)}</time></li>
          {/each}</ul>
          {#if data.older}<a class="text-link" href={`?before=${data.older}#alias-history`}>{t('browse.more')}</a>{/if}
        </details>
      {/if}
      {#if form?.aliasError}<p role="alert">{t('source.aliasError')}</p>{/if}
    </details>
    <details class="edits" open={form?.archiveError !== undefined || data.archivesBefore !== null}>
      <summary>{t('source.archives')}{#if data.archives.length}{` (${data.archives.length})`}{/if}</summary>
      {#each data.archives as archive}
        <form class="row" method="POST" action="?/removeArchive">
          <span>{archive}</span><input type="hidden" name="archive" value={archive} />
          <button class="text-button" aria-label={t('source.removeArchive', { url: archive })}>{t('source.remove')}</button>
        </form>
      {/each}
      {#if data.archives.length < ARCHIVES_MAX}
        <form method="POST" action="?/addArchive" class="row add">
          <label for="archive">{t('source.archive')}</label>
          <input id="archive" class="input" type="url" name="archive" maxlength={ARCHIVE_URL_MAX} required value={form?.archive ?? ''} />
          <button class="button">{t('source.addArchive')}</button>
        </form>
      {/if}
      {#if data.archiveNow}
        <form method="POST" action="?/archiveNow"><button class="button">{t('source.archiveNow')}</button></form>
      {/if}
      {#if data.archiveChanges.length}
        <details id="archive-history" open={data.archivesBefore !== null}><summary>{t('nav.history')}</summary>
          <ul>{#each data.archiveChanges as change (change.id)}
            <li>{t(change.removed ? 'source.archiveRemoved' : 'source.archiveAdded', { url: change.url })} · <a class="text-link" href={href(`/u/${change.actor}`)}>{change.name}</a> · <time datetime={change.at}>{when(change.at)}</time></li>
          {/each}</ul>
          {#if data.olderArchives}<a class="text-link" href={`?archivesBefore=${data.olderArchives}#archive-history`}>{t('browse.more')}</a>{/if}
        </details>
      {/if}
      {#if form?.archiveError}<p role="alert">{t(`source.archiveError.${form.archiveError}`, { n: ARCHIVES_MAX })}</p>{/if}
    </details>
    {/if}
  </section>
  {#if data.lineage.graph}
    <section class="panel stack lineage" id="lineage">
      <div class="row lineage-head">
        <h2>{t('sourceGraph.lineage')}</h2>
        <a class="text-link small" href={href(`/sources/graph?source=${source.id}`)}>{t('sourceGraph.full')} →</a>
      </div>
      <SourceGraph graph={data.lineage.graph} mode="strip" dates={data.dates} />
      <div class="lineage-cols">
        {#if data.lineage.cites.length}
          <div class="stack lineage-col">
            <h3>{t('sourceGraph.quotesWorks')}</h3>
            <ul class="peer-list">
              {#each data.lineage.cites as peer (peer.id)}
                <li class="peer-row">
                  <a class="text-link" href={href(`/source/${peer.id}`)}>{sourceName(peer, t).text}</a>
                  <a class="badge peer-count" href={href(`/sources/graph?citing=${source.id}&cited=${peer.id}`)}>{t(peer.shared === 1 ? 'source.record' : 'source.records', { n: peer.shared })}</a>
                </li>
              {/each}
            </ul>
            {#if data.lineage.hasMoreCites}<a class="text-link small" href={href(`/sources/graph?source=${source.id}`)}>{t('sourceGraph.more')} →</a>{/if}
          </div>
        {/if}
        {#if data.lineage.citedBy.length}
          <div class="stack lineage-col">
            <h3>{t('sourceGraph.quotedByWorks')}</h3>
            <ul class="peer-list">
              {#each data.lineage.citedBy as peer (peer.id)}
                <li class="peer-row">
                  <a class="text-link" href={href(`/source/${peer.id}`)}>{sourceName(peer, t).text}</a>
                  <a class="badge peer-count" href={href(`/sources/graph?citing=${peer.id}&cited=${source.id}`)}>{t(peer.shared === 1 ? 'source.record' : 'source.records', { n: peer.shared })}</a>
                </li>
              {/each}
            </ul>
            {#if data.lineage.hasMoreCitedBy}<a class="text-link small" href={href(`/sources/graph?source=${source.id}`)}>{t('sourceGraph.more')} →</a>{/if}
          </div>
        {/if}
      </div>
    </section>
  {/if}
  {#if data.sightings.length}
  <section class="stack">
    <div class="row sightings-head">
      <div class="row"><h2>{t('entry.sightings')}</h2><span class="badge">{data.sightings.length}</span><span class="badge">{t(records === 1 ? 'source.record' : 'source.records', { n: records })}</span></div>
      <nav class="sort" aria-label={t('source.sort')}>
        {#each SOURCE_SIGHTING_SORTS as sort}<a class="chip" class:on={data.sort === sort} aria-current={data.sort === sort ? 'true' : undefined} href={sortedHref(sort)}>{t(`source.sort.${sort}`)}</a>{/each}
      </nav>
    </div>
    {#each data.sightings as sighting (sighting.id)}
      {@const tile = sighting.tile}
      <article class="panel seen" id="sighting-{sighting.id}">
        <a class="record" href={href(`/${recordCode(tile.id)}#sighting-${sighting.id}`)}>
          <span class="plate">{#if tile.ids}<IdsGlyph ids={tile.ids} layout={tile.layout} path={data.glyphs?.[tile.id]} />{:else}<span class="small muted">{t('browse.noImage')}</span>{/if}</span>
          <span class="ids">{tile.ids ?? ''}</span>
          <span class="small muted">{recordCode(tile.id)}</span>
        </a>
        <div class="stack body">
          <EvidencePictures pictures={sighting.media} sighting={{ id: sighting.id, rev: sighting.rev }} alt={position => pictureAlt([tile.ids, recordCode(tile.id), sighting.via ? null : source.title, sighting.place], position, sighting.media.length)} />
          {#if sighting.via}<span class="badge via">{t('source.foundVia')}</span>{/if}
          {#if sighting.vias.length}<ViaChain vias={sighting.vias} dates={data.dates} label={!sighting.via} pictures />{/if}
          {#if sighting.place}<h3>{sighting.place}</h3>{/if}
          {#if sighting.types.length}<div class="row badges">{#each sighting.types as type}<span class="badge">{t(`evidence.type.${type}`)}</span>{/each}</div>{/if}
          <dl class="facts">{#each seenFacts as fact}{#if sighting[fact.key]}<div><dt>{t(fact.label)}</dt><dd>{#if fact.key === 'original_date'}<EvidenceDate text={sighting.original_date} reading={data.dates.get(sighting.original_date ?? '')} />{:else}{sighting[fact.key]}{/if}</dd></div>{/if}{/each}
            {#if sighting.contexts.length}<div><dt>{t('field.context')}</dt><dd>{sighting.contexts.map(context => t(`context.${context}`)).join(' · ')}</dd></div>{/if}
            {#if sighting.style}<div><dt>{t('field.style')}</dt><dd>{t(`style.${sighting.style}`)}</dd></div>{/if}
          </dl>
          {#if !sighting.via}<SourceQuotations quotes={sighting.quotes} url={source.url} />{/if}
          {#if sighting.note}<p class="note">{sighting.note}</p>{/if}
          <div class="row">
            <a class="button small" href={href(`/new?sighting=${sighting.id}`)}>{t('sighting.addAnother')}</a>
            <a class="button small" href={href(`/batch?sighting=${sighting.id}`)}>{t('sighting.addSeveral')}</a>
          </div>
        </div>
      </article>
    {/each}
  </section>
  {/if}
  {#if data.namedIn.length}
  <section class="stack" id="named-unseen">
    <div class="row"><h2>{t('source.namedUnseen')}</h2><span class="badge">{data.namedIn.length}</span></div>
    {#each data.namedIn as item (`${item.sighting_id}:${item.position}`)}
      {@const tile = item.tile}
      {@const citedDate = item.original_date ?? item.report_date}
      <article class="panel seen">
        <a class="record" href={href(`/${recordCode(tile.id)}#sighting-${item.sighting_id}`)}>
          <span class="plate">{#if tile.ids}<IdsGlyph ids={tile.ids} layout={tile.layout} path={data.glyphs?.[tile.id]} />{:else}<span class="small muted">{t('browse.noImage')}</span>{/if}</span>
          <span class="ids">{tile.ids ?? ''}</span>
          <span class="small muted">{recordCode(tile.id)}</span>
        </a>
        <div class="stack body">
          <div class="row badges">
            <span class="badge">{t(`cite.kind.${item.kind}`)}</span>
            <a class="text-link small" href={href(`/${recordCode(tile.id)}#sighting-${item.sighting_id}`)}>{item.title || item.place || `#${item.sighting_id}`}</a>
            {#if citedDate}<span class="small muted"><EvidenceDate text={citedDate} reading={data.dates.get(citedDate)} /></span>{/if}
          </div>
          {#if item.quote}<blockquote class="named-quote">{item.quote}</blockquote>{/if}
          {#if item.note}<p class="note">{item.note}</p>{/if}
          <div class="row"><a class="button small" href={href(`/${recordCode(item.entry_id)}/sighting/new?fulfills=${source.id}`)}>{t('entry.addSighting')}</a></div>
        </div>
      </article>
    {/each}
  </section>
  {/if}
</div>

<style>
  .back { align-self:start; color:var(--muted) }
  .panel { padding:20px; border:1px solid var(--line); border-radius:10px; background:var(--surface) }
  .intro { gap:8px } .intro .badge { align-self:start }
  .edits summary { cursor:pointer; width:fit-content }
  .edits form { margin-top:8px; overflow-wrap:anywhere } .edits li { overflow-wrap:anywhere }
  .cite-edit { gap:12px; margin-top:10px }
  .cite-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr)); gap:10px 14px }
  .add .input { width:min(100%, 18rem) } .add [type=url] { flex:1 1 16rem; min-width:0; max-width:32rem }
  .url { overflow-wrap:anywhere }
  .facts { display:flex; flex-wrap:wrap; gap:12px 28px; margin:0 } .facts:empty { display:none } dt { color:var(--muted); font-size:12px } dd { margin:2px 0 0; overflow-wrap:anywhere }
  .seen { display:grid; grid-template-columns:110px minmax(0,1fr); gap:20px; align-items:start }
  .record { display:flex; flex-direction:column; align-items:center; gap:4px; color:inherit; text-decoration:none; min-width:0 }
  .plate { display:grid; grid-template:100% / 100%; place-items:center; width:96px; height:96px; border-radius:8px; background:var(--surface-sunken); overflow:hidden }
  .record .ids { max-width:100%; overflow-wrap:anywhere; text-align:center }
  .record:hover .ids { text-decoration:underline }
  .body { gap:10px; min-width:0 }
  .note { margin:0; white-space:pre-wrap; overflow-wrap:anywhere }
  .named-quote { max-width:75ch; margin:0; padding:2px 0 2px 10px; border-left:2px solid var(--line-strong); white-space:pre-wrap; overflow-wrap:anywhere }
  .lineage { gap:12px }
  .lineage-head, .sightings-head { justify-content:space-between; align-items:baseline }
  .sort { display:flex; flex-wrap:wrap; gap:4px }
  .lineage-cols { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr)); gap:14px 20px }
  .lineage-col { gap:6px; min-width:0 }
  .lineage-col h3 { font-size:12.5px; color:var(--muted); font-weight:600 }
  .peer-list { display:flex; flex-direction:column; gap:6px; margin:0; padding:0; list-style:none }
  .peer-row { display:flex; align-items:baseline; justify-content:space-between; gap:8px; min-width:0 }
  .peer-row .text-link { overflow-wrap:anywhere }
  .peer-count { flex:none; text-decoration:none }
  .peer-count:hover, .peer-count:focus-visible { border-color:var(--accent); color:var(--accent) }
  h3 { margin:0 } .badge.via { align-self:start }
  @media(max-width:600px) { .panel { padding:16px } .seen { grid-template-columns:minmax(0,1fr) } .record { flex-direction:row; justify-content:flex-start; gap:10px } .plate { width:56px; height:56px } }
</style>

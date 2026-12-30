<script lang="ts">
  import ReactionFacts from './ReactionFacts.svelte'
  import SourceQuotations from '$lib/components/SourceQuotations.svelte'
  // A past version of a record or a sighting, as it read then. A record's claims are listed by kind, each
  // with the claims it held under and the sightings it rested on.
  import EvidenceDate from './EvidenceDate.svelte'
  import type { DateReading } from '$lib/dates'
  import { doculectKey } from '$lib/doculects'
  import { CLAIM_KINDS, claimsOf, compositionOf, layoutOf, scopesOf, type Claim, type ClaimKind } from '$lib/claims'
  import { analyze } from '$lib/composition'
  import { formationLabel, roleLabel } from '$lib/composition-labels'
  import { registryLabel } from '$lib/registries'
  import { formatDocument } from '$lib/unicode-docs'
  import { COLLECTIONS, type TagType } from '$lib/tags'
  import { parseContexts, parseSightingTypes } from '$lib/scripts'
  import { statusOf } from '$lib/status'
  import ViaChain from '$lib/components/ViaChain.svelte'
  import RelationCharacter from './RelationCharacter.svelte'
  import type { EntryFields, SightingFields } from '$lib/server/entries'
  import { locale, t } from '$lib/t'
  import { kindName } from '$lib/source-kind'
  import { sourceName } from '$lib/source-name'
  let { fields, dates, sighting = false, labels = new Map(), tagTypes = new Map() }: { dates?: Map<string, DateReading | null>; fields: EntryFields | SightingFields; sighting?: boolean; labels?: ReadonlyMap<string, string>; tagTypes?: ReadonlyMap<string, TagType> } = $props()
  const sourceFields = [
    { key: 'title', label: 'field.title' },
    { key: 'author', label: 'field.author' },
    { key: 'container', label: 'field.container' },
    { key: 'source_kind', label: 'field.sourceKind' },
    { key: 'publication_kind', label: 'field.publicationKind' },
    { key: 'publisher', label: 'field.publisher' },
    { key: 'volume', label: 'field.volume' },
    { key: 'number', label: 'field.number' },
    { key: 'report_date', label: 'field.reportDate' },
    { key: 'original_date', label: 'field.originalDate' },
    { key: 'page', label: 'field.page' },
  ] as const
  const KIND_LABELS: Record<ClaimKind, `${string}.${string}`> = {
    ids: 'field.ids', composition: 'field.formation', reading: 'field.reading', meaning: 'field.meaning', encoding: 'field.encodings', shape_code: 'field.shapeCodes',
    document: 'field.documents', relation: 'field.relatedCharacters', ivd: 'field.ivd', collection: 'field.collection', tag: 'field.tags', creator: 'field.creator',
  }
  const WIDE: ClaimKind[] = ['reading', 'meaning', 'relation', 'composition']
  const at = locale()

  function shown(claim: Claim, claims: Claim[]): string {
    switch (claim.kind) {
      case 'encoding': return `${registryLabel(String(claim.data?.charset ?? ''))} ${claim.value}`
      case 'shape_code': return `${t(`input.method.${String(claim.data?.method ?? '')}`)} ${claim.value}`
      case 'document': {
        const label = formatDocument(claim.value, typeof claim.data?.page === 'string' ? claim.data.page : null)
        const url = typeof claim.data?.url === 'string' ? claim.data.url : ''
        return url ? `${label} · ${url}` : label
      }
      case 'ivd': return claim.value === 'none' ? t('field.ivdNone') : claim.value
      case 'collection': return COLLECTIONS.find(item => item.slug === claim.value)?.label ?? claim.value
      case 'tag': return labels.get(claim.value) ?? claim.value
      case 'reading': { const doculect = typeof claim.data?.doculect === 'string' ? claim.data.doculect : ''; const key = doculectKey(doculect); return doculect ? `${key ? t(key) : doculect} ${claim.value}` : claim.value }
      case 'composition': {
        const analysis = analyze(claim.value, compositionOf(claims))
        return analysis ? [formationLabel(at, analysis.formation), ...analysis.parts.filter(part => part.role || part.func).map(part => [part.part, part.role && roleLabel(at, part.role), part.func].filter(Boolean).join(' · '))].join(', ') : claim.value
      }
      default: return claim.value
    }
  }
</script>

{#snippet scopes(claim: Claim, claims: Claim[])}{#each scopesOf(claims, claim) as scope (scope.key)}<span class="scope"><span class="kind">{t(KIND_LABELS[scope.kind])}</span><span class="text">{shown(scope, claims)}</span></span>{/each}{/snippet}
{#snippet bases(claim: Claim)}{#each claim.sightings as id (id)}<span class="basis">#{id}</span>{/each}{/snippet}

{#if sighting}
  {@const source = fields as SightingFields}
  {@const types = parseSightingTypes(source.types)}
  {@const contexts = parseContexts(source.contexts)}
  <div class="snapshot">
    <div class="source-head">
      {#if source.place}<h3>{source.place}</h3>{/if}
      {#if source.url}<a class="text-link url" href={source.url} target="_blank" rel="noopener noreferrer">{source.url} ↗</a>{/if}
    </div>
    <dl class="facts">
      {#each sourceFields as field}{#if source[field.key]}<div><dt>{t(field.label)}</dt><dd>{#if field.key === 'report_date' || field.key === 'original_date'}<EvidenceDate text={source[field.key]} reading={dates?.get(source[field.key] ?? '')} />{:else if field.key === 'source_kind'}{kindName(source.source_kind)}{:else if field.key === 'publication_kind'}{t(`publicationKind.${source.publication_kind}`)}{:else}{source[field.key]}{/if}</dd></div>{/if}{/each}
      {#if contexts.length}<div><dt>{t('field.context')}</dt><dd>{contexts.map(context => t(`context.${context}`)).join(' · ')}</dd></div>{/if}
      {#if source.style}<div><dt>{t('field.style')}</dt><dd>{t(`style.${source.style}`)}</dd></div>{/if}
      {#if source.closeness}<div><dt>{t('field.closeness')}</dt><dd>{t(`closeness.${source.closeness}`)}</dd></div>{/if}
      <ReactionFacts by={source.reaction_by} where={source.reaction_where} />
      {#if types.length}<div><dt>{t('field.sourceTypes')}</dt><dd>{types.map(type => t(`evidence.type.${type}`)).join(' · ')}</dd></div>{/if}
      {#if source.cites?.length}
        <div class="wide"><dt>{t('field.cites')}</dt><dd>
          <ul class="claims">
            {#each source.cites as cite, index (index)}
              {@const named = cite.title || cite.url || cite.author || cite.publisher || cite.report_date || cite.container ? sourceName(cite, t).text : null}
              <li>
                <span class="scope"><span class="kind">{t(`cite.kind.${cite.kind}`)}</span><span class="text">{cite.sighting ? `#${cite.sighting}` : ''}{#if cite.sighting && named}{' · '}{/if}{named ?? ''}</span></span>
                {#if cite.quote}<span class="cite-detail">{cite.quote}</span>{/if}
                {#if cite.note}<span class="cite-detail">{cite.note}</span>{/if}
              </li>
            {/each}
          </ul>
        </dd></div>
      {/if}
      {#if source.vias.length}<div class="wide"><dt>{t('field.via')}</dt><dd><ViaChain vias={source.vias} dates={dates} label={false} /></dd></div>{/if}
    </dl>
    <SourceQuotations quotes={source.quotes} url={source.url} />
    {#if source.note}<p class="description">{source.note}</p>{/if}
  </div>
{:else}
  {@const entry = fields as EntryFields}
  {@const status = statusOf(entry.claims)}
  <div class="snapshot">
    {#if status}
      <div class="row">
        <span class="badge {status}">{t(`status.${status}`)}</span>
      </div>
    {/if}
    <p class:muted={!entry.description} class="description">{entry.description || t('entry.noDescription')}</p>
    <dl class="facts">
      {#if entry.radical}<div><dt>{t('field.radical')}</dt><dd>{entry.radical}</dd></div>{/if}
      {#if entry.strokes != null}<div><dt>{t('field.strokes')}</dt><dd>{entry.strokes}</dd></div>{/if}
      {#each CLAIM_KINDS.filter(kind => kind !== 'relation') as kind}
        {@const items = claimsOf(entry.claims, kind)}
        {#if items.length}
          <div class:wide={WIDE.includes(kind)}><dt>{t(KIND_LABELS[kind])}</dt><dd><ul class="claims" class:ids={kind === 'ids'}>{#each items as claim (claim.key)}<li>{#if kind === 'tag'}<span class="tag-chip" data-tag-type={tagTypes.get(claim.value) ?? 'general'}>{shown(claim, entry.claims)}</span>{:else}{shown(claim, entry.claims)}{/if}{#if layoutOf(claim)}<span class="scope">{t('field.layoutAdjusted')}</span>{/if}{@render scopes(claim, entry.claims)}{@render bases(claim)}</li>{/each}</ul></dd></div>
        {/if}
      {/each}
    </dl>
    {#if claimsOf(entry.claims, 'relation').length}
      <h3>{t('field.relatedCharacters')}</h3>
      <div class="relations">
        {#each claimsOf(entry.claims, 'relation') as relation}
          <dl class="facts relation">
            <div><dt>{t('field.relatedCharacter')}</dt><dd class="relation-character"><RelationCharacter value={relation.value} /></dd></div>
            <div><dt>{t('field.relatedRelationship')}</dt><dd class="linked">{t(`relationship.${String(relation.data?.relationship ?? '')}`)}{@render scopes(relation, entry.claims)}</dd></div>
            {#if relation.sightings.length}<div><dt>{t('field.basis')}</dt><dd class="linked">{@render bases(relation)}</dd></div>{/if}
            {#if relation.data?.difference}<div class="wide"><dt>{t('field.relatedDifference')}</dt><dd>{relation.data.difference}</dd></div>{/if}
            {#if relation.data?.evidence}<div class="wide"><dt>{t('field.relatedEvidence')}</dt><dd>{relation.data.evidence}</dd></div>{/if}
          </dl>
        {/each}
      </div>
    {/if}
  </div>
{/if}

<style>
  .snapshot { display: flex; flex-direction: column; gap: 14px; min-width: 0 }
  .source-head { display: flex; flex-direction: column; gap: 3px; min-width: 0 }
  .source-head h3 { font-size: 16px; font-weight: 600 }
  .description { max-width: 75ch; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.6 }
  .facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(140px, 100%), 1fr)); gap: 10px 20px; margin: 0 }
  .facts:empty { display: none }
  dt { color: var(--muted); font-size: 11px }
  dd { margin: 2px 0 0; white-space: pre-wrap; overflow-wrap: anywhere }
  .wide { grid-column: 1 / -1 }
  .claims { margin: 0; padding: 0; list-style: none }
  .claims.ids li:first-child { font-size: 20px; line-height: 1.35 }
  h3 { font-size: 13px; font-weight: 600; color: var(--muted) }
  .relations { display: flex; flex-direction: column; gap: 10px }
  .relation { grid-template-columns: 1fr; padding: 12px 14px; border: 1px solid var(--line); border-radius: 7px; background: var(--surface) }
  .relation-character { font-size: 20px }
  .claims li, .linked { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px }
  .scope { display: inline-flex; align-items: baseline; gap: 6px; min-width: 0; max-width: 100%; padding: 1px 9px; border: 1px solid var(--line); border-radius: 999px; font-size: 12.5px }
  .scope .kind { flex: none; color: var(--muted); font-size: 11.5px }
  .scope .text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
  .basis { color: var(--muted); font-size: 11.5px; white-space: nowrap }
  .cite-detail { color: var(--muted); font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere }
  .url { font-size: 12.5px; overflow-wrap: anywhere }
</style>

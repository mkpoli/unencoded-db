<script lang="ts">
  import EvidenceDate from './EvidenceDate.svelte'
  import IdsGlyph from './IdsGlyph.svelte'
  import RelationCharacter from './RelationCharacter.svelte'
  import type { DateReading } from '$lib/dates'
  import { KIND_LABELS, type EntryFieldChange, type SightingFieldChange, type TextSpan } from '$lib/revision-diff'
  import { t } from '$lib/t'

  let {
    entryChanges = null,
    sightingChanges = null,
    dates,
    revisionId = null,
    prevRevisionId = null,
  }: {
    entryChanges?: EntryFieldChange[] | null
    sightingChanges?: SightingFieldChange[] | null
    dates?: Map<string, DateReading | null>
    revisionId?: number | null
    prevRevisionId?: number | null
  } = $props()

  const changes = $derived(entryChanges ?? sightingChanges ?? [])
</script>

{#snippet inlineSpans(spans: TextSpan[])}
  {#each spans as span, i (i)}
    {#if span.kind === 'add'}<ins class="diff-inline ins">{span.text}</ins>{:else if span.kind === 'del'}<del class="diff-inline del">{span.text}</del>{:else}{span.text}{/if}
  {/each}
{/snippet}

{#snippet valueText(value: string, isDate?: boolean, isUrl?: boolean)}
  {#if isDate}<EvidenceDate text={value} reading={dates?.get(value)} />{:else if isUrl}<a class="text-link url" href={value} target="_blank" rel="noopener noreferrer">{value} ↗</a>{:else}{value}{/if}
{/snippet}

{#if !changes.length}
  <p class="muted no-changes">{t('history.noTextChanges')}</p>
{:else}
  <dl class="diff-list">
    {#if entryChanges}
      {#each entryChanges as change (change.kind === 'text' ? change.field : change.claimKind)}
        <div class="diff-field">
          <dt>{t(change.labelKey)}</dt>
          <dd>
            {#if change.kind === 'text'}
              {#if change.spans}
                <p class="diff-prose">{@render inlineSpans(change.spans)}</p>
              {:else if change.before && change.after}
                <div class="diff-pair">
                  <del class="diff-chip del"><span class="diff-mark" aria-hidden="true">−</span>{change.before}</del>
                  <ins class="diff-chip ins"><span class="diff-mark" aria-hidden="true">+</span>{change.after}</ins>
                </div>
              {:else if change.after}
                <ins class="diff-block ins" class:prose={change.inline}><span class="diff-mark" aria-hidden="true">+</span><span>{change.after}</span></ins>
              {:else if change.before}
                <del class="diff-block del" class:prose={change.inline}><span class="diff-mark" aria-hidden="true">−</span><span>{change.before}</span></del>
              {/if}
            {:else}
              {#if change.reorderedPrimary}
                <div class="diff-reorder">
                  <span class="reorder-label">{t('history.primaryIds')}</span>
                  <del class="diff-chip del ids-glyph">{change.reorderedPrimary.before}</del>
                  <span class="arrow" aria-hidden="true">→</span>
                  <ins class="diff-chip ins ids-glyph">{change.reorderedPrimary.after}</ins>
                </div>
              {/if}
              {#if change.items.length}
                <ul class="diff-claims" class:ids={change.claimKind === 'ids'}>
                  {#each change.items as item, i (i)}
                    {#if item.status === 'add' || item.status === 'del'}
                      <li class="diff-row {item.status}">
                        <span class="diff-mark" aria-hidden="true">{item.status === 'add' ? '+' : '−'}</span>
                        {#if item.status === 'add'}
                          <ins class="diff-row-body">
                            {#if item.kind === 'tag'}<span class="tag-chip" data-tag-type={item.tagType ?? 'general'}>{item.text}</span>
                            {:else if item.kind === 'relation'}<span class="ids-glyph"><RelationCharacter value={item.claim.value} /></span><span class="rel-kind">{t(`relationship.${String(item.claim.data?.relationship ?? '')}`)}</span>{#if item.claim.data?.difference}<span class="rel-meta">{item.claim.data.difference}</span>{/if}{#if item.claim.data?.evidence}<span class="rel-meta">{item.claim.data.evidence}</span>{/if}
                            {:else}<span class:ids-glyph={item.kind === 'ids'}>{item.text}</span>{/if}
                            {#if item.layout}<span class="scope">{t('field.layoutAdjusted')}</span>{/if}
                            {#each item.scopes as scope, si (si)}<span class="scope"><span class="kind">{t(KIND_LABELS[scope.kind])}</span><span class="text">{scope.text}</span></span>{/each}
                            {#each item.sightings as id (id)}<span class="basis">#{id}</span>{/each}
                          </ins>
                        {:else}
                          <del class="diff-row-body">
                            {#if item.kind === 'tag'}<span class="tag-chip" data-tag-type={item.tagType ?? 'general'}>{item.text}</span>
                            {:else if item.kind === 'relation'}<span class="ids-glyph"><RelationCharacter value={item.claim.value} /></span><span class="rel-kind">{t(`relationship.${String(item.claim.data?.relationship ?? '')}`)}</span>{#if item.claim.data?.difference}<span class="rel-meta">{item.claim.data.difference}</span>{/if}{#if item.claim.data?.evidence}<span class="rel-meta">{item.claim.data.evidence}</span>{/if}
                            {:else}<span class:ids-glyph={item.kind === 'ids'}>{item.text}</span>{/if}
                            {#if item.layout}<span class="scope">{t('field.layoutAdjusted')}</span>{/if}
                            {#each item.scopes as scope, si (si)}<span class="scope"><span class="kind">{t(KIND_LABELS[scope.kind])}</span><span class="text">{scope.text}</span></span>{/each}
                            {#each item.sightings as id (id)}<span class="basis">#{id}</span>{/each}
                          </del>
                        {/if}
                      </li>
                    {:else if item.status === 'change'}
                      <li class="diff-row change">
                        {#if item.relation}
                          <div class="diff-relation">
                            <div class="diff-relation-head">
                              {#if item.relation.character.changed}
                                <del class="diff-chip del ids-glyph"><RelationCharacter value={item.relation.character.before} /></del>
                                <ins class="diff-chip ins ids-glyph"><RelationCharacter value={item.relation.character.after} /></ins>
                              {:else}
                                <span class="ids-glyph"><RelationCharacter value={item.relation.character.after} /></span>
                              {/if}
                              {#if item.relation.relationship.changed}
                                <del class="diff-chip del"><span class="diff-mark" aria-hidden="true">−</span>{item.relation.relationship.before}</del>
                                <ins class="diff-chip ins"><span class="diff-mark" aria-hidden="true">+</span>{item.relation.relationship.after}</ins>
                              {:else}
                                <span class="rel-kind">{item.relation.relationship.after}</span>
                              {/if}
                              {#each item.scopes as scope, si (si)}
                                {#if scope.status === 'add'}<ins class="scope diff-pill ins"><span class="diff-mark" aria-hidden="true">+</span><span class="kind">{t(KIND_LABELS[scope.kind])}</span><span class="text">{scope.text}</span></ins>
                                {:else if scope.status === 'del'}<del class="scope diff-pill del"><span class="diff-mark" aria-hidden="true">−</span><span class="kind">{t(KIND_LABELS[scope.kind])}</span><span class="text">{scope.text}</span></del>
                                {:else}<span class="scope"><span class="kind">{t(KIND_LABELS[scope.kind])}</span><span class="text">{scope.text}</span></span>{/if}
                              {/each}
                              {#each item.sightings as ref (ref.id)}
                                {#if ref.status === 'add'}<ins class="basis diff-pill ins">+#{ref.id}</ins>
                                {:else if ref.status === 'del'}<del class="basis diff-pill del">−#{ref.id}</del>
                                {:else}<span class="basis">#{ref.id}</span>{/if}
                              {/each}
                            </div>
                            {#if item.relation.difference.changed}
                              <div class="diff-sub">
                                <span class="sub-label">{t('field.relatedDifference')}</span>
                                {#if item.relation.difference.spans}<span class="diff-prose">{@render inlineSpans(item.relation.difference.spans)}</span>
                                {:else if item.relation.difference.after}<ins class="diff-inline ins">{item.relation.difference.after}</ins>
                                {:else if item.relation.difference.before}<del class="diff-inline del">{item.relation.difference.before}</del>{/if}
                              </div>
                            {/if}
                            {#if item.relation.evidence.changed}
                              <div class="diff-sub">
                                <span class="sub-label">{t('field.relatedEvidence')}</span>
                                {#if item.relation.evidence.spans}<span class="diff-prose">{@render inlineSpans(item.relation.evidence.spans)}</span>
                                {:else if item.relation.evidence.after}<ins class="diff-inline ins">{item.relation.evidence.after}</ins>
                                {:else if item.relation.evidence.before}<del class="diff-inline del">{item.relation.evidence.before}</del>{/if}
                              </div>
                            {/if}
                          </div>
                        {:else}
                          <div class="diff-row-body">
                            {#if item.textChanged}
                              {#if item.textSpans}
                                <span class="diff-prose">{@render inlineSpans(item.textSpans)}</span>
                              {:else}
                                <del class="diff-chip del" class:ids-glyph={item.kind === 'ids'}><span class="diff-mark" aria-hidden="true">−</span>{item.beforeText}</del>
                                <ins class="diff-chip ins" class:ids-glyph={item.kind === 'ids'}><span class="diff-mark" aria-hidden="true">+</span>{item.afterText}</ins>
                              {/if}
                            {:else}
                              <span class:ids-glyph={item.kind === 'ids'}>{item.afterText}</span>
                            {/if}
                            {#if item.layout === 'add'}
                              <ins class="scope diff-pill ins"><span class="diff-mark" aria-hidden="true">+</span>{t('field.layoutAdjusted')}</ins>
                            {:else if item.layout === 'del'}
                              <del class="scope diff-pill del"><span class="diff-mark" aria-hidden="true">−</span>{t('field.layoutAdjusted')}</del>
                            {:else if item.layout === 'change'}
                              <ins class="scope diff-pill mod"><span class="diff-mark" aria-hidden="true">~</span>{t('history.layoutUpdated')}</ins>
                            {/if}
                            {#each item.scopes as scope, si (si)}
                              {#if scope.status === 'add'}<ins class="scope diff-pill ins"><span class="diff-mark" aria-hidden="true">+</span><span class="kind">{t(KIND_LABELS[scope.kind])}</span><span class="text">{scope.text}</span></ins>
                              {:else if scope.status === 'del'}<del class="scope diff-pill del"><span class="diff-mark" aria-hidden="true">−</span><span class="kind">{t(KIND_LABELS[scope.kind])}</span><span class="text">{scope.text}</span></del>
                              {:else}<span class="scope"><span class="kind">{t(KIND_LABELS[scope.kind])}</span><span class="text">{scope.text}</span></span>{/if}
                            {/each}
                            {#each item.sightings as ref (ref.id)}
                              {#if ref.status === 'add'}<ins class="basis diff-pill ins">+#{ref.id}</ins>
                              {:else if ref.status === 'del'}<del class="basis diff-pill del">−#{ref.id}</del>
                              {:else}<span class="basis">#{ref.id}</span>{/if}
                            {/each}
                          </div>
                          {#if item.layoutPreviews?.length}
                            <div class="layout-previews">
                              {#each item.layoutPreviews as preview, pi (preview.style ?? pi)}
                                <div class="layout-compare">
                                  {#if preview.style || preview.movedParts.length}
                                    <div class="layout-compare-meta">
                                      {#if preview.style}<span class="layout-style">{t(`glyphStyle.${preview.style}`)}</span>{/if}
                                      {#each preview.movedParts as part (part)}<span class="moved-part">{part}</span>{/each}
                                    </div>
                                  {/if}
                                  <div class="layout-pair">
                                    <div class="glyph-box del">
                                      <span class="glyph-tag" aria-hidden="true">−</span>
                                      <IdsGlyph ids={preview.beforeIds} layout={preview.beforeLayout} style={preview.style} rev={prevRevisionId} />
                                    </div>
                                    <span class="arrow" aria-hidden="true">→</span>
                                    <div class="glyph-box ins">
                                      <span class="glyph-tag" aria-hidden="true">+</span>
                                      <IdsGlyph ids={preview.afterIds} layout={preview.afterLayout} style={preview.style} rev={revisionId} />
                                    </div>
                                  </div>
                                </div>
                              {/each}
                            </div>
                          {/if}
                        {/if}
                      </li>
                    {/if}
                  {/each}
                </ul>
              {/if}
            {/if}
          </dd>
        </div>
      {/each}
    {:else if sightingChanges}
      {#each sightingChanges as change (change.kind === 'text' || change.kind === 'list' ? change.field : change.kind)}
        <div class="diff-field">
          <dt>{t(change.labelKey)}</dt>
          <dd>
            {#if change.kind === 'text'}
              {#if change.spans}
                <p class="diff-prose">{@render inlineSpans(change.spans)}</p>
              {:else if change.before && change.after}
                <div class="diff-pair">
                  <del class="diff-chip del"><span class="diff-mark" aria-hidden="true">−</span>{@render valueText(change.before, change.isDate, change.isUrl)}</del>
                  <ins class="diff-chip ins"><span class="diff-mark" aria-hidden="true">+</span>{@render valueText(change.after, change.isDate, change.isUrl)}</ins>
                </div>
              {:else if change.after}
                <ins class="diff-block ins" class:prose={change.inline}><span class="diff-mark" aria-hidden="true">+</span><span>{@render valueText(change.after, change.isDate, change.isUrl)}</span></ins>
              {:else if change.before}
                <del class="diff-block del" class:prose={change.inline}><span class="diff-mark" aria-hidden="true">−</span><span>{@render valueText(change.before, change.isDate, change.isUrl)}</span></del>
              {/if}
            {:else if change.kind === 'list'}
              <div class="diff-pills">
                {#each change.items as item (item.value)}
                  {#if item.status === 'add'}<ins class="diff-pill ins"><span class="diff-mark" aria-hidden="true">+</span>{item.label}</ins>
                  {:else if item.status === 'del'}<del class="diff-pill del"><span class="diff-mark" aria-hidden="true">−</span>{item.label}</del>
                  {:else}<span class="diff-pill same">{item.label}</span>{/if}
                {/each}
              </div>
            {:else if change.kind === 'quotes'}
              <ul class="diff-claims">
                {#each change.items as item, i (i)}
                  {#if item.status === 'add' && item.after}
                    <li class="diff-row add">
                      <span class="diff-mark" aria-hidden="true">+</span>
                      <ins class="diff-row-body quote-body">
                        {#if item.after.locator}<span class="quote-locator">{item.after.locator}</span>{/if}
                        <span class="diff-prose">{item.after.text}</span>
                      </ins>
                    </li>
                  {:else if item.status === 'del' && item.before}
                    <li class="diff-row del">
                      <span class="diff-mark" aria-hidden="true">−</span>
                      <del class="diff-row-body quote-body">
                        {#if item.before.locator}<span class="quote-locator">{item.before.locator}</span>{/if}
                        <span class="diff-prose">{item.before.text}</span>
                      </del>
                    </li>
                  {:else if item.status === 'change' && item.before && item.after}
                    <li class="diff-row change">
                      <div class="diff-row-body quote-body">
                        {#if item.before.locator !== item.after.locator}
                          <div class="diff-pair">
                            {#if item.before.locator}<del class="diff-chip del"><span class="diff-mark" aria-hidden="true">−</span>{item.before.locator}</del>{/if}
                            {#if item.after.locator}<ins class="diff-chip ins"><span class="diff-mark" aria-hidden="true">+</span>{item.after.locator}</ins>{/if}
                          </div>
                        {:else if item.after.locator}
                          <span class="quote-locator">{item.after.locator}</span>
                        {/if}
                        {#if item.textSpans}<p class="diff-prose">{@render inlineSpans(item.textSpans)}</p>{/if}
                      </div>
                    </li>
                  {/if}
                {/each}
              </ul>
            {:else if change.kind === 'vias'}
              <ul class="diff-claims">
                {#each change.items as item, i (i)}
                  <li class="diff-row {item.status}">
                    <span class="diff-mark" aria-hidden="true">{item.status === 'add' ? '+' : '−'}</span>
                    {#if item.status === 'add'}<ins class="diff-row-body">{item.label}</ins>
                    {:else}<del class="diff-row-body">{item.label}</del>{/if}
                  </li>
                {/each}
              </ul>
            {:else if change.kind === 'cites'}
              <ul class="diff-claims">
                {#each change.items as item, i (i)}
                  <li class="diff-row {item.status}">
                    <span class="diff-mark" aria-hidden="true">{item.status === 'add' ? '+' : '−'}</span>
                    {#if item.status === 'add'}<ins class="diff-row-body">{item.label}</ins>
                    {:else}<del class="diff-row-body">{item.label}</del>{/if}
                  </li>
                {/each}
              </ul>
            {/if}
          </dd>
        </div>
      {/each}
    {/if}
  </dl>
{/if}

<style>
  .no-changes { margin: 0; font-size: 13px }
  .diff-list { display: flex; flex-direction: column; gap: 14px; margin: 0 }
  .diff-field { display: flex; flex-direction: column; gap: 5px; min-width: 0 }
  dt { color: var(--muted); font-size: 11.5px; font-weight: 500 }
  dd { margin: 0; min-width: 0 }
  .diff-prose { margin: 0; max-width: 75ch; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.6 }
  .diff-inline { padding: 0 2px; border-radius: 3px; text-decoration: none }
  .diff-inline.ins { background: var(--good-light); color: var(--good) }
  .diff-inline.del { background: var(--wrong-light); color: var(--wrong); text-decoration: line-through }
  .diff-pair { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 8px }
  .diff-chip { display: inline-flex; align-items: baseline; gap: 4px; max-width: 100%; padding: 2px 8px; border-radius: 5px; font-size: 13px; text-decoration: none; overflow-wrap: anywhere }
  .diff-chip.ins { background: var(--good-light); color: var(--good) }
  .diff-chip.del { background: var(--wrong-light); color: var(--wrong); text-decoration: line-through }
  .diff-block { display: inline-flex; align-items: baseline; gap: 6px; max-width: 100%; padding: 4px 10px; border-radius: 6px; text-decoration: none; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.55 }
  .diff-block.prose { display: flex; max-width: 75ch }
  .diff-block.ins { background: var(--good-light); color: var(--good) }
  .diff-block.del { background: var(--wrong-light); color: var(--wrong); text-decoration: line-through }
  .diff-mark { flex: none; font-weight: 600; font-variant-numeric: tabular-nums }
  .diff-claims { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; list-style: none }
  .diff-row { display: flex; align-items: baseline; gap: 7px; padding: 5px 10px; border-radius: 6px; min-width: 0 }
  .diff-row.add { background: var(--good-light); color: var(--good) }
  .diff-row.del { background: var(--wrong-light); color: var(--wrong) }
  .diff-row.change { flex-direction: column; align-items: stretch; gap: 8px; padding: 4px 0; background: none }
  .diff-row-body { display: flex; flex-wrap: wrap; align-items: baseline; gap: 5px 8px; min-width: 0; text-decoration: none; overflow-wrap: anywhere }
  .diff-row.del > .diff-row-body { text-decoration: line-through }
  .ids-glyph { font-size: 20px; line-height: 1.35 }
  .diff-reorder { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin-bottom: 6px }
  .reorder-label { color: var(--muted); font-size: 12px }
  .arrow { color: var(--muted) }
  .diff-pills { display: flex; flex-wrap: wrap; gap: 6px }
  .diff-pill { display: inline-flex; align-items: baseline; gap: 4px; padding: 1px 8px; border-radius: 999px; font-size: 12px; text-decoration: none }
  .diff-pill.ins { border: 1px solid color-mix(in srgb, var(--good) 35%, transparent); background: var(--good-light); color: var(--good) }
  .diff-pill.del { border: 1px solid color-mix(in srgb, var(--wrong) 35%, transparent); background: var(--wrong-light); color: var(--wrong); text-decoration: line-through }
  .diff-pill.mod { border: 1px solid color-mix(in srgb, var(--uncertain-ink) 35%, transparent); background: var(--uncertain-badge); color: var(--uncertain-ink) }
  .diff-pill.same { border: 1px solid var(--line); background: var(--surface); color: var(--muted) }
  .scope { display: inline-flex; align-items: baseline; gap: 5px; min-width: 0; max-width: 100%; padding: 1px 9px; border: 1px solid var(--line); border-radius: 999px; font-size: 12.5px }
  .scope .kind { flex: none; color: var(--muted); font-size: 11.5px }
  .scope.diff-pill .kind { color: inherit; opacity: 0.85 }
  .scope .text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
  .basis { color: var(--muted); font-size: 11.5px; white-space: nowrap }
  .basis.diff-pill { padding: 0 6px }
  .diff-relation { display: flex; flex-direction: column; gap: 6px; min-width: 0 }
  .diff-relation-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 8px }
  .rel-kind { font-size: 13px }
  .rel-meta { color: var(--muted); font-size: 12.5px }
  .diff-sub { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; font-size: 13px }
  .sub-label { color: var(--muted); font-size: 11.5px }
  .quote-body { flex-direction: column; gap: 2px }
  .quote-locator { color: var(--muted); font-size: 11.5px; font-weight: 500 }
  .url { font-size: 12.5px; overflow-wrap: anywhere }
  .layout-previews { display: flex; flex-wrap: wrap; gap: 12px 16px; margin-top: 2px }
  .layout-compare { display: flex; flex-direction: column; gap: 5px }
  .layout-compare-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; font-size: 11.5px }
  .layout-style { color: var(--muted); font-weight: 500 }
  .moved-part { padding: 0 5px; border: 1px solid var(--line); border-radius: 4px; background: var(--surface); color: var(--ink); font-size: 12px; line-height: 1.45 }
  .layout-pair { display: inline-flex; align-items: center; gap: 8px }
  .glyph-box { position: relative; width: 88px; height: 88px; padding: 8px; border-radius: 8px; border: 1px solid var(--line); background: var(--surface); color: var(--ink); overflow: hidden }
  .glyph-box :global(.sequence) { font-size: 13px; line-height: 1.25 }
  .glyph-box.del { border-color: color-mix(in srgb, var(--wrong) 45%, var(--line)); background: color-mix(in srgb, var(--wrong-light) 55%, var(--surface)) }
  .glyph-box.ins { border-color: color-mix(in srgb, var(--good) 45%, var(--line)); background: color-mix(in srgb, var(--good-light) 55%, var(--surface)) }
  .glyph-tag { position: absolute; top: 3px; left: 5px; font-size: 11px; font-weight: 700; line-height: 1; pointer-events: none; z-index: 1 }
  .glyph-box.del .glyph-tag { color: var(--wrong) }
  .glyph-box.ins .glyph-tag { color: var(--good) }
</style>

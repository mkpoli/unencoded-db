<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { Claim } from '$lib/claims'
  import { evidenceGroups, FOLD_AFTER } from '$lib/evidence-groups'
  import type { Sighting } from '$lib/server/entries'
  import { t } from '$lib/t'
  import RelationCharacter from './RelationCharacter.svelte'

  let { claims, sightings, heading, card }: { claims: Claim[]; sightings: Sighting[]; heading: Snippet<[Snippet]>; card: Snippet<[Sighting]> } = $props()
  const groups = $derived(evidenceGroups(claims, sightings))
  const folded = $derived(sightings.length > FOLD_AFTER || groups.length > FOLD_AFTER)
  let list = $state<HTMLDivElement>()
  let allOpen = $state(false)
  const sections = () => list ? [...list.querySelectorAll<HTMLDetailsElement>(':scope > details')] : []
  function syncOpen() {
    allOpen = sections().every(section => section.open)
  }
  // Editing citations can add or remove whole groups without a toggle event.
  $effect(() => { if (groups.length) syncOpen() })
  function toggleAll() {
    for (const section of sections()) section.open = !allOpen
    syncOpen()
  }
</script>

{#snippet toggle()}
  {#if list && groups.length > 1}
    <button type="button" class="text-link small" onclick={toggleAll}>{t(allOpen ? 'entry.collapseAll' : 'entry.expandAll')}</button>
  {/if}
{/snippet}

{@render heading(toggle)}
{#if groups.length}
  <div class="groups" bind:this={list}>
    {#each groups as group (group.target)}
      <details open={!folded} ontoggle={syncOpen}>
        <summary>
          {#if group.target}
            <span class="target"><RelationCharacter value={group.target} compact /></span>
            <span class="kinds">
              {#each [...new Set(group.claims.map(c => String(c.data?.relationship)))] as kind}
                <span class="badge">{t(`relationship.${kind}`)}</span>
              {/each}
            </span>
          {:else}
            <span>{t('entry.otherEvidence')}</span>
          {/if}
          <span class="count">{group.items.length}</span>
        </summary>
        <div class="stack cards">
          {#each group.items as { sighting, shared } (sighting.id)}
            {#if shared}
              <a class="reference" href="#sighting-{sighting.id}">
                <span>#{sighting.id}</span>
                <span>{sighting.title || sighting.author || sighting.place}{#if sighting.page}<small>{sighting.page}</small>{/if}</span>
                <span aria-hidden="true">↩</span>
              </a>
            {:else}
              {@render card(sighting)}
            {/if}
          {/each}
        </div>
      </details>
    {/each}
  </div>
{:else}
  {#each sightings as sighting (sighting.id)}
    {@render card(sighting)}
  {/each}
{/if}

<style>
  .groups { display:flex; flex-direction:column; gap:8px; min-width:0 }
  button { cursor:pointer; padding:0; border:none; background:none }
  details { min-width:0; border:1px solid var(--line); border-radius:10px; background:var(--surface) }
  summary, .reference { display:flex; align-items:center; gap:12px; padding:10px 16px; overflow-wrap:anywhere }
  summary { cursor:pointer; min-height:52px; font-weight:600; list-style:none; border-radius:9px }
  summary::-webkit-details-marker { display:none }
  summary::before { content:""; flex:none; width:7px; height:7px; border-right:1.5px solid currentColor; border-bottom:1.5px solid currentColor; transform:rotate(-45deg); color:var(--muted); margin-right:4px }
  details[open] > summary::before { transform:rotate(45deg) }
  summary:hover, .reference:hover { background:var(--surface-sunken) }
  .target { font-size:24px; font-weight:400; line-height:1.3; min-width:1em }
  .kinds { display:flex; gap:4px; flex-wrap:wrap; min-width:0 }
  .count { margin-inline-start:auto; font-size:14px; font-variant-numeric:tabular-nums; min-width:2ch; text-align:end; color:var(--muted) }
  .cards { padding:0 10px 10px; gap:10px }
  .reference { border:1px solid var(--line); border-radius:8px; font-size:14px }
  .reference > :first-child { color:var(--accent); font-variant-numeric:tabular-nums; flex:none }
  .reference > :last-child { margin-inline-start:auto; color:var(--muted) }
  small { display:block; color:var(--muted) }
  @media (max-width:560px) { summary, .reference { padding:9px 10px; gap:8px } .cards { padding:0 5px 5px } }
</style>

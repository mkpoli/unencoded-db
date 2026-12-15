<script lang="ts" module>
  // The tables ids-input ships, each read when a part is first looked up in it.
  import { babelStoneAdapter } from 'ids-input/adapter'
  import { provideTables } from '$lib/ids-tables'
  import ids from 'ids-input/data/babelstone-ids.tsv.gz?url'
  import projectIds from 'ids-input/data/ids-project.tsv.gz?url'
  import overwriteIds from 'ids-input/data/ids-overwrites.tsv?url'
  import components from 'ids-input/data/ids-components.tsv?url'
  import parts from 'ids-input/data/ids-parts.json?url'
  import forms from 'ids-input/data/component-forms.tsv?url'
  import positional from 'ids-input/data/positional-forms.tsv?url'
  import names from 'ids-input/data/component-names.tsv?url'
  import folds from 'ids-input/data/component-name-folds.tsv?url'
  import characterInfo from 'ids-input/data/character-info.json.gz?url'
  import characters from 'ids-input/data/character-vocabulary.tsv.gz?url'

  export const adapter = babelStoneAdapter({ ids, project: projectIds, overwrite: overwriteIds, components, parts, forms, positional, names, folds, characters, characterInfo })
  provideTables(adapter)
</script>

<script lang="ts">
  // The IDS Workshop's tools over the editor of a description's own field: the operators, the
  // description as a tree, the chosen part, and the pickers a part is taken from. They edit the text in
  // the field, so the drawing beside it follows each part as it is placed.
  import { createUnifiable, grassForm, IdsAlternatives, IdsCharacterInfo, IdsOperators, IdsPartTools, IdsPicker, IdsTree, type IdsEditor } from 'ids-input/svelte'
  // ids-input loads a font shard for each rare character a panel shows; its entry point does not export the watcher.
  import { watchFallback } from '../../../node_modules/ids-input/src/svelte/fallback-font.js'

  let { editor, scope = null, messages, locale = 'en' }: {
    editor: IdsEditor
    /** What holds the field and these tools: a character anywhere in it opens its card. */
    scope?: HTMLElement | null
    messages?: Record<string, string>; locale?: string
  } = $props()
  let root = $state<HTMLElement | null>(null)
  let slot = $state<HTMLInputElement | null>(null)
  const unifiable = createUnifiable(() => editor)
  const say = $derived(editor.t)
  $effect(() => { if (root) return watchFallback(root) })

  function keydown(event: KeyboardEvent) {
    editor.keydown(event, { root, slot })
    // Enter in one of the tools' own inputs is theirs, and never sends the form the tools stand in.
    const target = event.target
    if (event.key === 'Enter' && target instanceof HTMLInputElement && !(target.form && root?.contains(target.form))) event.preventDefault()
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="builder" bind:this={root} onkeydown={keydown}>
  <IdsOperators {editor} />
  <IdsTree {editor} variations />
  <IdsPartTools {editor} variations bind:slot />
  <IdsPicker {editor} recentKey="ug.recentParts" />
  <div class="history">
    <button type="button" class="button" disabled={!editor.canUndo} onclick={() => editor.undo()}>{say('ids.undo.label')}</button>
    <button type="button" class="button" disabled={!editor.canRedo} onclick={() => editor.redo()}>{say('ids.redo.label')}</button>
  </div>
</div>
{#snippet formChoices({ path, close, hasFamilies }: { path: number[] | undefined; close: () => void; hasFamilies: boolean })}
  {#if path && path.join('.') === editor.chosen?.join('.')}
    <IdsAlternatives {editor} variations showFamilies={!hasFamilies} onchoose={close} />
  {/if}
{/snippet}
<IdsCharacterInfo root={scope ?? root} adapter={editor.adapter} tree={editor.tree} {messages} {locale} onpick={(part, path) => editor.take(part, path)}
  extra={grassForm(editor) || unifiable.entries.length ? formChoices : undefined} />

<style>
  .builder {
    display: flex; flex-direction: column; gap: 12px; min-width: 0;
    --ids-ink: var(--ink); --ids-ink-soft: var(--ink); --ids-muted: var(--muted); --ids-line: var(--line); --ids-line-strong: var(--line-strong);
    --ids-surface: var(--surface); --ids-surface-subtle: var(--surface-sunken); --ids-surface-selected: var(--surface-selected);
    --ids-accent: var(--accent); --ids-accent-light: var(--accent-light); --ids-focus: var(--focus-ring); --ids-fault: var(--wrong);
  }
  .builder :global(.ids-tree) { border: 1px solid var(--line); border-radius: 10px; background: var(--surface-sunken); min-height: 96px }
  /* The tree names a node by the way its parts run (`row`, `stack`), which are layout classes of this site too. */
  .builder :global(.ids-node:is(.row, .stack)) { flex-wrap: nowrap; align-items: stretch; gap: 0 }
  .history { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end }
  .history .button { min-height: 32px; padding: 4px 12px; font-size: 12.5px }
</style>

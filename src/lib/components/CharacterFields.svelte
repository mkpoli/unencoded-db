<script lang="ts">
  // A character as its form describes it: the drawing of the first description on a plate, and beside it
  // the descriptions and whatever the form states next to them. The plate marks the part the description's
  // tools are working on, over the other glyph styles. While the drawing's layout is adjusted the plate
  // takes the width of the form.
  import type { Snippet } from 'svelte'
  import { untrack } from 'svelte'
  import { page } from '$app/state'
  import { glyphStyleOf } from '$lib/composer'
  import type { Fill } from '$lib/encoded'
  import type { Layout } from '$lib/layout'
  import { t } from '$lib/t'
  import GlyphPad from './GlyphPad.svelte'
  import HandGlyph from './HandGlyph.svelte'
  import IdsDrawing from './IdsDrawing.svelte'
  import IdsField from './IdsField.svelte'

  let { values = [], layout = null, glyph = null, primary = $bindable(''), exclude = null, encoded = false, placed, seed = null, anchor, onfill, children }: {
    values?: string[]; layout?: Layout | null; glyph?: string | null; primary?: string; exclude?: number | null; encoded?: boolean; placed?: (id: number) => string; seed?: { id: number; entry: number } | null; anchor?: string; onfill?: (fill: Fill) => void; children?: Snippet
  } = $props()
  let field = $state<IdsField>()
  export const focus = () => field?.focus()
  export const append = (value?: string) => field?.append(value)
  let adjusting = $state(false)
  let drawing = $state(false)
  let drawnGlyph = $state<string | null>(untrack(() => glyph))
  let style = $derived(glyphStyleOf(page.data.glyphStyle))
  let chosen = $state.raw<number[] | null>(null)
  $effect(() => { if (primary) drawing = false })
</script>

<div class="character-container">
  <div class="character" class:adjusting={adjusting || drawing}>
    <div class="plate">
      {#if !primary && drawing}
        <GlyphPad bind:value={drawnGlyph} />
        <div class="pad-toggle"><button type="button" class="tool" aria-pressed="true" onclick={() => drawing = false}>{t('field.handGlyphDone')}</button></div>
      {:else if !primary && drawnGlyph}
        <div class="hand-plate"><HandGlyph path={drawnGlyph} label={t('field.handGlyph')} /></div>
        <div class="pad-toggle"><button type="button" class="tool" aria-pressed="false" onclick={() => drawing = true}>{t('field.handGlyphDraw')}</button></div>
      {:else}
        <IdsDrawing ids={primary} {layout} {chosen} bind:adjusting bind:style />
        {#if !primary}
          <div class="pad-toggle"><button type="button" class="tool" aria-pressed="false" onclick={() => drawing = true}>{t('field.handGlyphDraw')}</button></div>
        {/if}
      {/if}
      <input type="hidden" name="glyph" value={drawnGlyph ?? ''} />
    </div>
    <div class="described">
      <IdsField bind:this={field} {values} bind:primary bind:chosen fontStyle={style} {exclude} {encoded} {placed} {seed} {anchor} {onfill} />
      {@render children?.()}
    </div>
  </div>
</div>

<style>
  .character-container { container: character / inline-size }
  .character { display: grid; grid-template-columns: 232px minmax(0, 1fr); align-items: start; gap: 24px; min-width: 0 }
  .described { display: flex; flex-direction: column; gap: 16px; min-width: 0 }
  /* The drawing stays in view while the facts beside it are filled in. */
  .plate { position: sticky; inset-block-start: 16px; display: flex; flex-direction: column; gap: 8px; min-width: 0 }
  .hand-plate { display: grid; place-items: center; width: 100%; aspect-ratio: 1; padding: 7%; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); color: var(--ink) }
  .pad-toggle { display: flex; flex-wrap: wrap; gap: 6px }
  .tool { min-height: 30px; padding: 0 10px; border: 1px solid var(--line-strong); border-radius: 7px; background: var(--surface); color: var(--ink); font: inherit; font-size: 12.5px; cursor: pointer }
  .tool:hover { border-color: var(--ink) }
  .tool[aria-pressed='true'] { border-color: var(--accent); background: var(--accent-light); color: var(--accent) }
  .adjusting { grid-template-columns: minmax(0, 1fr) }
  .adjusting .plate { position: static; width: min(100%, 440px); justify-self: center }
  @container character (inline-size < 36rem) {
    .character { grid-template-columns: minmax(0, 1fr); gap: 16px }
    .plate { position: static; inline-size: min(280px, 100%); justify-self: center }
    .adjusting .plate { width: min(100%, 440px) }
  }
</style>

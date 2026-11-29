<script lang="ts">
  import { HAND_GLYPH_STROKE_WIDTH } from '$lib/hand-glyph'

  let { path, label }: { path: string; label?: string } = $props()
</script>

<span class="hand-glyph" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : 'true'}>
  <svg viewBox="0 0 1000 1000">
    <path d={path} fill="none" stroke="currentColor" stroke-width={HAND_GLYPH_STROKE_WIDTH} stroke-linecap="round" stroke-linejoin="round" />
  </svg>
</span>

<style>
  .hand-glyph { display: block; width: 100%; height: 100%; padding: 3% }
  svg { display: block; width: 100%; height: 100% }
</style>

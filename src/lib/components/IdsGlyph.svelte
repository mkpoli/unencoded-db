<script module lang="ts">
  // One shared observer watches every uncached glyph on the page, instead of one observer per tile.
  const pending = new WeakMap<Element, () => void>()
  let sharedObserver: IntersectionObserver | null = null

  function watchGlyph(element: Element, onVisible: () => void) {
    if (typeof IntersectionObserver === 'undefined') {
      onVisible()
      return () => {}
    }
    if (!sharedObserver) {
      sharedObserver = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          const reveal = pending.get(entry.target)
          pending.delete(entry.target)
          sharedObserver?.unobserve(entry.target)
          reveal?.()
        }
      }, { rootMargin: '240px' })
    }
    pending.set(element, onVisible)
    sharedObserver.observe(element)
    return () => {
      pending.delete(element)
      sharedObserver?.unobserve(element)
    }
  }
</script>

<script lang="ts">
  // The character a description names, drawn by han-compose on the server and kept beside its
  // record, with its parts moved as the record's layout says. A drawing the page did not have is asked
  // for once it is near the viewport; until then, and when the composer cannot draw a part, the
  // description stands in. A drawing is one path, or the server's own SVG markup when a layout moved
  // a part or when top-level components are tagged for role coloring.
  import { page } from '$app/state'
  import { GLYPH_STYLE, type GlyphStyle } from '$lib/composer'
  import type { RoleTone } from '$lib/composition-labels'
  import { glyphAddress } from '$lib/glyph-address'

  // `style` draws in one named style whatever the reader chose; without it, the reader's style is used.
  let {
    ids,
    layout = null,
    path: given = null,
    style: named = null,
    partRoles = null,
    colorRoles = false,
    rev = null,
  }: {
    ids: string
    layout?: string | null
    path?: string | null
    style?: GlyphStyle | null
    partRoles?: readonly (RoleTone | null)[] | null
    colorRoles?: boolean
    rev?: number | null
  } = $props()
  let host = $state<HTMLElement>()
  let visible = $state(false)
  const uid = $props.id()
  // The route answers a drawing for a year; a new export or composer must therefore come with a new address.
  const style = $derived(named ?? page.data.glyphStyle ?? GLYPH_STYLE)
  const hasPartRoles = $derived(Boolean(partRoles?.some(Boolean)))
  const wanted = $derived(given ? '' : glyphAddress(ids, layout, style, hasPartRoles, rev))
  // What was fetched belongs to the drawing it was asked for, so a glyph given another description starts again.
  let fetched = $state.raw<{ of: string; d: string } | null>(null)
  const path = $derived(given ?? (fetched?.of === wanted ? fetched.d : null))
  // The server names a drawing's clips and masks after the drawing. Here they are named after this glyph,
  // so two tiles of one drawing do not share them.
  const markup = $derived(path?.startsWith('<') ? path.replace(/\bg[0-9a-f]{12}(?=-)/g, `g${uid}`) : null)
  const colored = $derived(colorRoles && hasPartRoles)
  const partStyle = $derived(
    colored && partRoles
      ? partRoles.map((tone, index) => (tone ? `--part-${index}: var(--role-${tone}-ink)` : '')).filter(Boolean).join('; ')
      : undefined,
  )

  // Only observe tiles that still need a client fetch; SSR-inlined glyphs skip observer registration entirely.
  $effect(() => {
    if (path || visible || !wanted) return
    if (!host) { visible = true; return }
    return watchGlyph(host, () => { visible = true })
  })

  let asking = ''
  $effect(() => {
    const url = wanted
    if (path || !visible || !url || asking === url) return
    asking = url
    let live = true
    fetch(url)
      .then(response => response.ok ? response.json() : null)
      .then((answer: unknown) => {
        if (live && answer && typeof answer === 'object' && 'd' in answer && typeof answer.d === 'string') fetched = { of: url, d: answer.d }
      })
      .catch(() => {})
    return () => { live = false }
  })
  // The text is laid in a square of this many characters a side, small enough to show all of it.
  const side = $derived(Math.ceil(Math.sqrt([...ids].length)))
</script>

<span class="glyph" class:colored style={partStyle} bind:this={host} aria-hidden="true">
  {#if path}
    <svg viewBox="0 0 1000 1000">{#if markup}{@html markup}{:else}<path d={path} />{/if}</svg>
  {:else}
    <span class="sequence" style:--side={side}><span class="whole">{ids}</span></span>
  {/if}
</span>

<style>
  .glyph { display: block; width: 100%; height: 100%; padding: 3% }
  svg { display: block; width: 100%; height: 100% }
  path { fill: currentColor }
  .glyph.colored :global([data-part="0"]) { color: var(--part-0, currentColor) }
  .glyph.colored :global([data-part="1"]) { color: var(--part-1, currentColor) }
  .glyph.colored :global([data-part="2"]) { color: var(--part-2, currentColor) }
  .glyph.colored :global([data-part="3"]) { color: var(--part-3, currentColor) }
  .glyph.colored :global([data-part="4"]) { color: var(--part-4, currentColor) }
  .glyph.colored :global([data-part="5"]) { color: var(--part-5, currentColor) }
  .glyph.colored :global([data-part="6"]) { color: var(--part-6, currentColor) }
  .glyph.colored :global([data-part="7"]) { color: var(--part-7, currentColor) }
  .sequence { container-type: inline-size; display: grid; place-items: center; width: 100%; height: 100%; padding: 4px; font-size: 20px; line-height: 1.3; text-align: center; overflow-wrap: anywhere }
  .whole { font-size: min(1em, 100cqi / (var(--side) * 1.3)) }
  @media (forced-colors: active) {
    .glyph.colored :global([data-part]) { color: currentColor }
  }
</style>

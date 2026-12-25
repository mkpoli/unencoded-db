<script lang="ts">
  import { onDestroy } from 'svelte'
  import HandGlyph from '$lib/components/HandGlyph.svelte'
  import IdsGlyph from '$lib/components/IdsGlyph.svelte'
  import { SHAPE_METHODS, SHAPE_METHOD_INFO, STROKE_PAD, normalizeShapeInput, type ShapeMethod } from '$lib/shape-codes'
  import type { ShapeCandidate } from '$lib/server/entries'
  import { href, media, t } from '$lib/t'

  let {
    onpick,
    onsearch,
    allowedIds,
    compact = false,
  }: {
    onpick: (item: ShapeCandidate) => void
    onsearch?: (prefixedQuery: string) => void
    allowedIds?: ReadonlySet<number>
    compact?: boolean
  } = $props()

  let method = $state<ShapeMethod>('cj5')
  let query = $state('')
  let candidates = $state<ShapeCandidate[]>([])
  let glyphs = $state<Record<number, string>>({})
  let loading = $state(false)
  let imePage = $state(0)
  let inputEl = $state<HTMLInputElement>()
  const PER_PAGE = 9

  const info = $derived(SHAPE_METHOD_INFO[method])
  const normalized = $derived(normalizeShapeInput(method, query))
  const filtered = $derived(allowedIds ? candidates.filter(c => allowedIds.has(c.id)) : candidates)
  const totalPages = $derived(Math.max(1, Math.ceil(filtered.length / PER_PAGE)))
  const barItems = $derived(filtered.slice(imePage * PER_PAGE, (imePage + 1) * PER_PAGE))

  let requestSeq = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  let controller: AbortController | null = null

  function cancelPending() {
    requestSeq++
    if (timer) { clearTimeout(timer); timer = null }
    controller?.abort()
    controller = null
  }

  onDestroy(cancelPending)

  async function runFetch(nextMethod: ShapeMethod, raw: string) {
    const clean = normalizeShapeInput(nextMethod, raw)
    imePage = 0
    if (!clean) {
      cancelPending()
      candidates = []
      glyphs = {}
      loading = false
      return
    }
    const seq = ++requestSeq
    controller?.abort()
    const nextController = new AbortController()
    controller = nextController
    loading = true
    try {
      const res = await fetch(`/api/input?method=${encodeURIComponent(nextMethod)}&q=${encodeURIComponent(clean)}&limit=60`, { signal: nextController.signal })
      if (!res.ok || seq !== requestSeq) return
      const payload = await res.json() as { candidates: ShapeCandidate[]; glyphs: Record<number, string> }
      if (seq !== requestSeq) return
      candidates = payload.candidates
      glyphs = payload.glyphs
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return
    } finally {
      if (seq === requestSeq) loading = false
    }
  }

  function scheduleFetch(nextMethod: ShapeMethod, raw: string) {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => { timer = null; void runFetch(nextMethod, raw) }, 90)
  }

  function selectMethod(next: ShapeMethod) {
    cancelPending()
    method = next
    query = ''
    candidates = []
    glyphs = {}
    imePage = 0
    loading = false
    inputEl?.focus()
  }

  function pick(item: ShapeCandidate) {
    cancelPending()
    onpick(item)
    query = ''
    candidates = []
    glyphs = {}
    imePage = 0
    loading = false
    inputEl?.focus()
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.isComposing || event.keyCode === 229) return
    if (!info.usesDigits && /^[1-9]$/.test(event.key)) {
      const idx = Number(event.key) - 1
      if (barItems[idx]) { event.preventDefault(); pick(barItems[idx]); return }
    }
    if ((event.key === ' ' || event.key === 'Enter') && barItems[0]) {
      event.preventDefault()
      pick(barItems[0])
      return
    }
    if (event.key === 'PageDown' || event.key === '=') {
      if (filtered.length > PER_PAGE) { event.preventDefault(); imePage = Math.min(totalPages - 1, imePage + 1) }
      return
    }
    if (event.key === 'PageUp' || event.key === '-') {
      if (filtered.length > PER_PAGE) { event.preventDefault(); imePage = Math.max(0, imePage - 1) }
    }
  }

  const prefixMap: Record<ShapeMethod, string> = { cj5: 'cj', wb86: 'wb', '4c': '4c', ashide: 'ashide', stroke: 'stroke', zm: 'zm', array30: 'array30', dayi4: 'dayi4' }
</script>

<div class="shape-bar" class:compact>
  <div class="shape-head">
    <div class="methods" role="tablist" aria-label={t('input.scheme')}>
      {#each SHAPE_METHODS as id (id)}
        <button type="button" role="tab" class="chip" class:on={method === id} aria-selected={method === id} onclick={() => selectMethod(id)}>
          {t(`input.method.${id}`)}
        </button>
      {/each}
    </div>
    <a class="text-link small guide-link" href={href('/input')}>{t('input.guideLink')} →</a>
  </div>

  <div class="code-row">
    <input
      class="input code-input"
      class:mono={method !== 'ashide'}
      type="search"
      bind:this={inputEl}
      bind:value={query}
      oninput={() => scheduleFetch(method, query)}
      onkeydown={handleKeydown}
      placeholder={t('input.codePlaceholder', { keys: info.keys })}
      aria-label={t('input.codeLabel')}
      autocorrect="off"
      autocapitalize="none"
      spellcheck="false"
    />
    {#if onsearch && normalized}
      <button class="button small action-btn" type="button" onclick={() => onsearch(`${prefixMap[method]}:${normalized}`)}>{t('browse.filter')}</button>
    {/if}
    {#if query}
      <button class="button small action-btn" type="button" onclick={() => { cancelPending(); query = ''; candidates = []; glyphs = []; loading = false; inputEl?.focus() }}>{t('sources.clear')}</button>
    {/if}
  </div>

  {#if method === 'stroke'}
    <div class="stroke-pad" role="group" aria-label={t('input.method.stroke')}>
      {#each STROKE_PAD as key (key.digit)}
        <button type="button" class="button stroke-key" onpointerdown={e => e.preventDefault()} onclick={() => { query += key.digit; scheduleFetch(method, query); inputEl?.focus() }}>
          <span class="glyph">{key.glyph}</span><span class="digit">{key.digit}</span>
        </button>
      {/each}
      <button type="button" class="button" onpointerdown={e => e.preventDefault()} onclick={() => { query = query.slice(0, -1); scheduleFetch(method, query); inputEl?.focus() }} disabled={!query}>←</button>
    </div>
  {/if}

  {#if barItems.length}
    <div class="candidate-bar" aria-live="polite" aria-busy={loading || undefined}>
      {#each barItems as item, idx (item.id)}
        <button type="button" class="cand-pill" class:exact={item.exact} onclick={() => pick(item)} title={`${item.recordCode} · ${item.code}${item.ids ? ` · ${item.ids}` : ''}`}>
          <span class="idx">{idx + 1}</span>
          <span class="mini-glyph">
            {#if item.ids}<IdsGlyph ids={item.ids} layout={item.layout} path={glyphs[item.id]} />
            {:else if item.glyph}<HandGlyph path={item.glyph} label={item.recordCode} />
            {:else if item.cover_key}<img src={media(item.cover_key)} alt={item.recordCode} width="24" height="24" />
            {/if}
          </span>
          <span class="meta">
            <span class="mono rec">{item.recordCode}</span>
            <span class="mono code">{item.code}</span>
          </span>
        </button>
      {/each}
      {#if totalPages > 1}
        <div class="bar-pager">
          <button type="button" class="button small" disabled={imePage === 0} onclick={() => imePage = Math.max(0, imePage - 1)}>‹</button>
          <span class="muted small">{imePage + 1}/{totalPages}</span>
          <button type="button" class="button small" disabled={imePage >= totalPages - 1} onclick={() => imePage = Math.min(totalPages - 1, imePage + 1)}>›</button>
        </div>
      {/if}
    </div>
  {:else if query.trim() && !normalized}
    <p class="muted small">{t('input.invalidKeys', { keys: info.keys })}</p>
  {:else if normalized && !loading}
    <p class="muted small">{t('input.noMatches')}</p>
  {/if}
</div>

<style>
  .shape-bar { display: flex; flex-direction: column; gap: 10px; padding: 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface) }
  .shape-bar.compact { background: var(--surface-sunken) }
  .shape-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px }
  .methods { display: flex; flex-wrap: wrap; gap: 6px }
  .methods .chip { cursor: pointer }
  .guide-link { white-space: nowrap }
  .code-row { display: flex; align-items: center; gap: 8px }
  .code-input { flex: 1 1 auto; min-inline-size: 0 }
  .action-btn { flex: none; white-space: nowrap }
  .stroke-pad { display: flex; flex-wrap: wrap; gap: 6px }
  .stroke-key { display: inline-flex; align-items: baseline; gap: 5px; padding-inline: 10px }
  .stroke-key .glyph { font-size: 16px; line-height: 1 }
  .stroke-key .digit { font-size: 11px; color: var(--muted) }
  .candidate-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px }
  .cand-pill { display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); color: var(--ink); font: inherit; cursor: pointer }
  .cand-pill:hover { border-color: var(--accent) }
  .cand-pill.exact { border-color: var(--accent); background: var(--surface-sunken) }
  .cand-pill .idx { font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums }
  .mini-glyph { display: grid; grid-template: 100% / 100%; place-items: center; width: 24px; height: 24px; flex: none; overflow: hidden; font-size: 10px; line-height: 1; white-space: nowrap }
  .mini-glyph :global(.ids) { font-size: 10px; line-height: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100% }
  .mini-glyph img { max-width: 100%; max-height: 100%; object-fit: contain }
  .cand-pill .meta { display: flex; flex-direction: column; align-items: start; line-height: 1.15 }
  .cand-pill .rec { font-size: 11.5px; font-weight: 600 }
  .cand-pill .code { font-size: 10.5px; color: var(--muted) }
  .bar-pager { display: inline-flex; align-items: center; gap: 6px; margin-inline-start: auto }
</style>

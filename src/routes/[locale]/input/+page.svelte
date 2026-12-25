<script lang="ts">
  import { replaceState } from '$app/navigation'
  import { page } from '$app/state'
  import { browser } from '$app/environment'
  import { onDestroy, untrack } from 'svelte'
  import CopyButton from '$lib/components/CopyButton.svelte'
  import HandGlyph from '$lib/components/HandGlyph.svelte'
  import IdsGlyph from '$lib/components/IdsGlyph.svelte'
  import { SHAPE_METHODS, SHAPE_METHOD_INFO, STROKE_PAD, normalizeShapeInput, type ShapeMethod } from '$lib/shape-codes'
  import type { ShapeCandidate } from '$lib/server/entries'
  import { href, media, t } from '$lib/t'
  import type { PageData } from './$types'

  let { data }: { data: PageData } = $props()

  let method = $state<ShapeMethod>(untrack(() => data.method))
  let query = $state(untrack(() => data.raw))
  let candidates = $state<ShapeCandidate[]>(untrack(() => data.candidates))
  let glyphs = $state<Record<number, string>>(untrack(() => data.glyphs))
  let loading = $state(false)
  let buffer = $state('')
  let imePage = $state(0)
  let inputEl = $state<HTMLInputElement>()
  const PER_PAGE = 9

  const info = $derived(SHAPE_METHOD_INFO[method])
  const normalized = $derived(normalizeShapeInput(method, query))
  const totalPages = $derived(Math.max(1, Math.ceil(candidates.length / PER_PAGE)))
  const barItems = $derived(candidates.slice(imePage * PER_PAGE, (imePage + 1) * PER_PAGE))

  let requestSeq = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  let request: AbortController | null = null

  function cancelPending() {
    requestSeq++
    if (timer) clearTimeout(timer)
    timer = null
    request?.abort()
    request = null
    loading = false
  }

  onDestroy(cancelPending)

  function syncUrl(nextMethod: ShapeMethod, nextQuery: string) {
    if (!browser) return
    const url = new URL(page.url)
    url.searchParams.set('method', nextMethod)
    if (nextQuery.trim()) url.searchParams.set('q', nextQuery.trim())
    else url.searchParams.delete('q')
    replaceState(`${url.pathname}${url.search}`, page.state)
  }

  async function fetchCandidates(nextMethod: ShapeMethod, clean: string, seq: number) {
    if (seq !== requestSeq) return
    const controller = new AbortController()
    request = controller
    try {
      const res = await fetch(`/api/input?method=${encodeURIComponent(nextMethod)}&q=${encodeURIComponent(clean)}&limit=60`, { signal: controller.signal })
      if (!res.ok || seq !== requestSeq) return
      const payload = await res.json() as { candidates: ShapeCandidate[]; glyphs: Record<number, string> }
      if (seq !== requestSeq) return
      candidates = payload.candidates
      glyphs = payload.glyphs
    } catch {
      // Aborted or failed lookups leave the current query's candidate list empty.
    } finally {
      if (seq === requestSeq) {
        request = null
        loading = false
      }
    }
  }

  function scheduleFetch(nextMethod: ShapeMethod, raw: string) {
    cancelPending()
    candidates = []
    glyphs = {}
    imePage = 0
    syncUrl(nextMethod, raw)
    const clean = normalizeShapeInput(nextMethod, raw)
    if (!clean) return
    const seq = requestSeq
    loading = true
    timer = setTimeout(() => {
      timer = null
      void fetchCandidates(nextMethod, clean, seq)
    }, 90)
  }

  function selectMethod(next: ShapeMethod) {
    cancelPending()
    method = next
    query = ''
    candidates = []
    glyphs = {}
    imePage = 0
    syncUrl(next, '')
    inputEl?.focus()
  }

  function pickCandidate(item: ShapeCandidate) {
    cancelPending()
    buffer = buffer ? `${buffer} ${item.recordCode}` : item.recordCode
    query = ''
    candidates = []
    glyphs = {}
    imePage = 0
    syncUrl(method, '')
    inputEl?.focus()
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.isComposing || event.keyCode === 229) return
    if (!info.usesDigits && /^[1-9]$/.test(event.key)) {
      const idx = Number(event.key) - 1
      if (barItems[idx]) {
        event.preventDefault()
        pickCandidate(barItems[idx])
        return
      }
    }
    if ((event.key === ' ' || event.key === 'Enter') && barItems[0]) {
      event.preventDefault()
      pickCandidate(barItems[0])
      return
    }
    if (event.key === 'PageDown' || event.key === '=') {
      if (candidates.length > PER_PAGE) {
        event.preventDefault()
        imePage = Math.min(totalPages - 1, imePage + 1)
      }
      return
    }
    if (event.key === 'PageUp' || event.key === '-') {
      if (candidates.length > PER_PAGE) {
        event.preventDefault()
        imePage = Math.max(0, imePage - 1)
      }
    }
  }

  function appendStroke(digit: string) {
    query = query + digit
    scheduleFetch(method, query)
    inputEl?.focus()
  }

  function backspaceStroke() {
    query = query.slice(0, -1)
    scheduleFetch(method, query)
    inputEl?.focus()
  }

  function clearQuery() {
    query = ''
    scheduleFetch(method, '')
    inputEl?.focus()
  }
</script>

<svelte:head>
  <title>{t('input.title')} · {t('app.name')}</title>
</svelte:head>

<div class="page stack input-page">
  <div class="heading">
    <div class="stack intro">
      <h1>{t('input.title')}</h1>
      <p class="muted">{t('input.intro')}</p>
    </div>
  </div>

  <div class="methods" role="tablist" aria-label={t('input.scheme')}>
    {#each SHAPE_METHODS as id (id)}
      <button
        type="button"
        role="tab"
        class="chip"
        class:on={method === id}
        aria-selected={method === id}
        onclick={() => selectMethod(id)}
      >
        <span>{t(`input.method.${id}`)}</span>
      </button>
    {/each}
  </div>

  <section class="panel stack ime-panel">
    <div class="buffer-row">
      <input
        class="input mono buffer-input"
        type="text"
        bind:value={buffer}
        placeholder={t('input.bufferPlaceholder')}
        aria-label={t('input.bufferLabel')}
      />
      {#if buffer}
        <CopyButton text={buffer} />
        <button class="button small clear-btn" type="button" onclick={() => { buffer = ''; inputEl?.focus() }}>{t('sources.clear')}</button>
      {/if}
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
      {#if query}
        <button class="button small clear-btn" type="button" onclick={clearQuery}>{t('sources.clear')}</button>
      {/if}
    </div>

    {#if method === 'stroke'}
      <div class="stroke-pad" role="group" aria-label={t('input.method.stroke')}>
        {#each STROKE_PAD as key (key.digit)}
          <button
            type="button"
            class="button stroke-key"
            onpointerdown={e => e.preventDefault()}
            onclick={() => appendStroke(key.digit)}
          >
            <span class="glyph">{key.glyph}</span>
            <span class="digit">{key.digit}</span>
          </button>
        {/each}
        <button type="button" class="button" onpointerdown={e => e.preventDefault()} onclick={backspaceStroke} disabled={!query}>←</button>
      </div>
    {/if}

    {#if barItems.length}
      <div class="candidate-bar" aria-live="polite" aria-busy={loading || undefined}>
        {#each barItems as item, idx (item.id)}
          <button
            type="button"
            class="cand-pill"
            class:exact={item.exact}
            onclick={() => pickCandidate(item)}
            title={`${item.recordCode} · ${item.code}${item.ids ? ` · ${item.ids}` : ''}`}
          >
            <span class="idx">{idx + 1}</span>
            <span class="mini-glyph">
              {#if item.ids}
                <IdsGlyph ids={item.ids} layout={item.layout} path={glyphs[item.id]} />
              {:else if item.glyph}
                <HandGlyph path={item.glyph} label={item.recordCode} />
              {:else if item.cover_key}
                <img src={media(item.cover_key)} alt={item.recordCode} width="28" height="28" />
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
  </section>

  {#if candidates.length}
    <section class="stack">
      <div class="grid">
        {#each candidates as item (item.id)}
          <div class="card" class:exact={item.exact}>
            <a class="card-main" href={href(`/${item.recordCode}`)}>
              <div class="plate">
                {#if item.ids}
                  <IdsGlyph ids={item.ids} layout={item.layout} path={glyphs[item.id]} />
                {:else if item.glyph}
                  <HandGlyph path={item.glyph} label={item.recordCode} />
                {:else if item.cover_key}
                  <img src={media(item.cover_key)} alt={item.recordCode} />
                {/if}
              </div>
              <div class="card-meta">
                <span class="mono rec">{item.recordCode}</span>
                <span class="mono code">{item.code}</span>
                {#if item.ids}<span class="ids muted">{item.ids}</span>{/if}
              </div>
            </a>
            <button type="button" class="button small pick-btn" onclick={() => pickCandidate(item)}>+</button>
          </div>
        {/each}
      </div>
    </section>
  {/if}

  <section class="panel stack guide">
    <h2>{t('input.guideTitle')}</h2>
    <dl class="method-guide">
      {#each SHAPE_METHODS as id (id)}
        {@const meta = SHAPE_METHOD_INFO[id]}
        <div class="guide-row">
          <dt>
            <span>{t(`input.method.${id}`)}</span>
            <span class="mono muted">{meta.prefixes[0]}:</span>
            <span class="muted">({meta.keys})</span>
          </dt>
          <dd>{t(`input.guide.${id}`)}</dd>
        </div>
      {/each}
    </dl>
  </section>
</div>

<style>
  .input-page { gap: 16px }
  .intro { gap: 6px; max-width: 720px }
  .methods { display: flex; flex-wrap: wrap; gap: 6px }
  .methods .chip { display: inline-flex; align-items: center; gap: 6px; cursor: pointer }
  .ime-panel { gap: 12px; padding: 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface) }
  .clear-btn { flex: none; white-space: nowrap }
  .buffer-row, .code-row { display: flex; align-items: center; gap: 8px }
  .buffer-input, .code-input { flex: 1 1 auto; min-inline-size: 0 }
  .code-input { font-size: 18px; padding-block: 10px }
  .stroke-pad { display: flex; flex-wrap: wrap; gap: 6px }
  .stroke-key { display: inline-flex; align-items: baseline; gap: 6px; padding-inline: 12px }
  .stroke-key .glyph { font-size: 18px; line-height: 1 }
  .stroke-key .digit { font-size: 12px; color: var(--muted) }
  .candidate-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px }
  .cand-pill { display: inline-flex; align-items: center; gap: 6px; padding: 5px 9px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); color: var(--ink); font: inherit; cursor: pointer }
  .cand-pill:hover { border-color: var(--accent) }
  .cand-pill.exact { border-color: var(--accent); background: var(--surface-sunken) }
  .cand-pill .idx { font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums }
  .mini-glyph { display: grid; grid-template: 100% / 100%; place-items: center; width: 28px; height: 28px; flex: none; overflow: hidden; font-size: 11px; line-height: 1.1; white-space: nowrap }
  .mini-glyph :global(.ids) { font-size: 10px; line-height: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100% }
  .mini-glyph img { max-width: 100%; max-height: 100%; object-fit: contain }
  .cand-pill .meta { display: flex; flex-direction: column; align-items: start; line-height: 1.15 }
  .cand-pill .rec { font-size: 12px; font-weight: 600 }
  .cand-pill .code { font-size: 11px; color: var(--muted) }
  .bar-pager { display: inline-flex; align-items: center; gap: 6px; margin-inline-start: auto }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px }
  .card { position: relative; display: flex; flex-direction: column; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); overflow: hidden }
  .card.exact { border-color: var(--accent) }
  .card-main { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 12px 10px; color: inherit; text-decoration: none; flex: 1 }
  .card-main:hover .rec { color: var(--accent) }
  .plate { display: grid; grid-template: 100% / 100%; place-items: center; width: 76px; height: 76px; border-radius: 8px; background: var(--surface-tile) }
  .plate img { max-width: 100%; max-height: 100%; object-fit: contain }
  .card-meta { display: flex; flex-direction: column; align-items: center; gap: 2px; text-align: center; min-width: 0; max-width: 100% }
  .card-meta .rec { font-size: 13px; font-weight: 600 }
  .card-meta .code { font-size: 12px; color: var(--accent) }
  .card-meta .ids { font-size: 12px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
  .pick-btn { position: absolute; top: 6px; right: 6px; min-inline-size: 26px; min-block-size: 26px; padding: 0 6px }
  .guide { gap: 10px; padding: 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface) }
  .guide h2 { margin: 0; font-size: 16px }
  .method-guide { display: grid; gap: 10px; margin: 0 }
  .guide-row { display: grid; gap: 3px }
  .guide-row dt { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; font-weight: 600; font-size: 13.5px }
  .guide-row dd { margin: 0; font-size: 13px; color: var(--muted) }
</style>

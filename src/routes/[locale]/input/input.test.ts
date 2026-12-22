import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { normalizeShapeInput, SHAPE_METHOD_INFO } from '$lib/shape-codes'

// Run the component's event handlers with controlled timers and network completion.
// Rendering remains a local browser check; these tests reproduce asynchronous input races.
function inputHarness() {
  const source = readFileSync(new URL('./+page.svelte', import.meta.url), 'utf8').match(/<script lang="ts">([\s\S]*?)<\/script>/)![1]
  const script = source.replace(/^\s*import .*$/gm, '')
  let timer: (() => void) | null = null
  let destroy = () => {}
  let finish: ((response: unknown) => void) | undefined
  const requests: string[] = []
  const urls: string[] = []
  const state = runInNewContext(new Bun.Transpiler({ loader: 'ts' }).transformSync(`${script}\nglobalThis.input = ({ selectMethod, pickCandidate, clearQuery, scheduleFetch, get candidates(){return candidates},get loading(){return loading} })`), {
    $props: () => ({ data: { method: 'cj5', raw: '', candidates: [], glyphs: {} } }),
    $state: (value: unknown) => value,
    $derived: (value: unknown) => value,
    untrack: (fn: () => unknown) => fn(),
    onDestroy: (fn: () => void) => { destroy = fn },
    SHAPE_METHOD_INFO, normalizeShapeInput, browser: true,
    page: { url: new URL('http://localhost/en/input'), state: {} }, URL, AbortController,
    replaceState: (url: string) => { urls.push(url) },
    setTimeout: (fn: () => void) => { timer = fn; return 1 },
    clearTimeout: () => { timer = null },
    fetch: (url: string) => { requests.push(url); return new Promise(resolve => { finish = resolve }) },
  }) as { selectMethod(method: string): void; pickCandidate(item: { recordCode: string }): void; clearQuery(): void; scheduleFetch(method: string, raw: string): void; candidates: unknown[]; loading: boolean }
  return {
    state, requests, urls,
    tick: () => { const pending = timer; timer = null; pending?.() },
    destroy: () => destroy(),
    complete: async () => {
      finish?.({ ok: true, json: async () => ({ candidates: [{ id: 1 }], glyphs: {} }) })
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
    },
  }
}

describe('shape input request lifecycle', () => {
  for (const action of ['clear', 'switch', 'pick', 'edit', 'destroy'] as const) {
    test(`${action} cancels the debounce and ignores an obsolete response`, async () => {
      const reset = (h: ReturnType<typeof inputHarness>) => {
        if (action === 'clear') h.state.clearQuery()
        else if (action === 'switch') h.state.selectMethod('wb86')
        else if (action === 'pick') h.state.pickCandidate({ recordCode: 'UC-1' })
        else if (action === 'edit') h.state.scheduleFetch('cj5', 'ed')
        else h.destroy()
      }
      const pending = inputHarness()
      pending.state.scheduleFetch('cj5', 'eq')
      reset(pending)
      pending.tick()
      expect(pending.requests).toHaveLength(action === 'edit' ? 1 : 0)
      if (action === 'edit') expect(pending.requests[0]).toContain('q=ed')

      const active = inputHarness()
      active.state.scheduleFetch('cj5', 'eq')
      active.tick()
      reset(active)
      await active.complete()
      expect(active.state.candidates).toHaveLength(0)
    })
  }
})

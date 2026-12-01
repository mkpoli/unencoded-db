// The drawing of each description, composed with han-compose and kept beside the composer's own
// files. A page reads what is already drawn; a miss is drawn beside it, so a rare part never holds
// up the page. A drawing is one path, or SVG markup when a layout moves its parts.
import { documentView } from 'han-compose/document-view'
import { compose, sketch } from 'han-compose/loader'
import { onlyBundled } from 'han-compose/local'
import { exportSource, sourceFor, traitKey, traitsOf } from 'han-compose/source'
import { documentRenderer, scopesMarkup, type IdsLayer } from 'ids-input/document'
import { composerDrawing, composerUrl, composerVersion, GLYPH_STYLE, type GlyphStyle } from '$lib/composer'
import { composerDataFor } from '$lib/composer-data'
import { cleanIds } from '$lib/ids'
import { cleanLayout, cleanMatrices, layoutForStyle, layoutText } from '$lib/layout'
import { layoutDocument } from '$lib/layout-document'
import { keptOf, MISSING, type Later } from './glyph-cache'
import { hashHex } from './image'

type Bucket = Pick<R2Bucket, 'get' | 'put'>
type Source = ReturnType<typeof sourceFor>
// Runs one read or write of the bucket, the export or the build's files, and notes when it fails.
type Storage = <T>(work: () => Promise<T>) => Promise<T>
/** A description and, as its stored text, the layout it is drawn with; `parts` tags each top-level component. */
export type Glyph = { ids: string | null; layout?: string | null; parts?: boolean }

// Each style's export and drawings have their own folders, named by the export's version.
const folderOf = (style: GlyphStyle) => `composer/${composerVersion(style)}`
const drawingsOf = (style: GlyphStyle, name: string, parts = false) => `glyphs/${composerDrawing(style, name.includes('\n') || parts, parts)}`
const IMMUTABLE = 'public, max-age=31536000, immutable'

const typeOf = (name: string) => /^[gp]\//.test(name) ? 'application/octet-stream' : 'application/json'

/** A description the composer cannot draw. Its storage answered, so asking again draws nothing more. */
export class UndrawableError extends Error { name = 'UndrawableError' }

const direct: Storage = work => work()

// The export's files pass through the bucket, so a shard fetched once stays here. A file read once
// is kept in the isolate and at the edge, and a shard the export lacks is not asked for again for
// five minutes. A shard the export lacks is its answer; any other failure to read is the storage's.
export function composerReader(bucket: Bucket, style: GlyphStyle, later?: Later, storage: Storage = direct) {
  const kept = keptOf(bucket)
  return async (input: RequestInfo | URL): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    const name = url.pathname.split(`/${composerVersion(style)}/`)[1] ?? ''
    if (!name) throw new Error(`${url} is not a composer export file.`)
    const key = `${folderOf(style)}/${name}`
    const answer = (bytes: Uint8Array) => new Response(bytes as BodyInit, { headers: { 'content-type': typeOf(name) } })
    const known = await kept.file(key)
    if (known === MISSING) return new Response(null, { status: 404 })
    if (known) return answer(known)
    return storage(async () => {
      const stored = await bucket.get(key)
      if (stored) {
        const bytes = new Uint8Array(await stored.arrayBuffer())
        kept.keepFile(key, bytes, typeOf(name), later)
        return answer(bytes)
      }
      const response = await fetch(url)
      if (response.status === 404 && /^[gp]\//.test(name)) {
        kept.keepMissing(key, later)
        return response
      }
      if (!response.ok) throw new Error(`${name}: ${response.status}`)
      const bytes = new Uint8Array(await response.arrayBuffer())
      await bucket.put(key, bytes, { httpMetadata: { contentType: typeOf(name) } })
      kept.keepFile(key, bytes, typeOf(name), later)
      return answer(bytes)
    })
  }
}

export type ComposerAssets = { fetch(input: RequestInfo | URL): Promise<Response> }
type Context = { assets?: ComposerAssets; origin?: string; style?: GlyphStyle; later?: Later }

// The outlines the export lacks are files of this build; the asset binding answers them by URL. The
// build holds every file it lists, and the composer draws without one it cannot read, so a listed
// file is read whole here, where its failure is noted.
function bundled(context: Context, storage: Storage) {
  return async (path: string, url?: string): Promise<Response> => {
    const { assets, origin } = context
    if (!url || !assets || !origin) return new Response(null, { status: 404 })
    return storage(async () => {
      const response = await assets.fetch(new URL(url, origin))
      if (!response.ok) throw new Error(`${path}: ${response.status}`)
      return new Response(await response.arrayBuffer())
    })
  }
}

// A source is chosen by style, what the description calls for, whether bundled outlines alone draw
// it, and whether its parts are drawn one by one; it reads the export through one bucket. A source
// built from bundled outlines alone has no export behind it, so it is never handed a description
// that needs one.
export function sourceKey(sequence: string, context: Context, separate = false) {
  const traits = traitsOf(sequence), style = context.style ?? GLYPH_STYLE
  const local = traits.empty || onlyBundled(sequence, separate, false, style)
  return `${style}:${local ? 'local' : 'remote'}:${traitKey(traits)}:${context.assets ? 1 : 0}:${separate ? 1 : 0}`
}

/** What tells one drawing from another: the description, and its layout when it has one. */
export function glyphName(glyph: Glyph, style: GlyphStyle = GLYPH_STYLE) {
  const ids = cleanIds(glyph.ids ?? '')
  const layout = ids ? layoutText(layoutForStyle(cleanLayout(glyph.layout, ids), style)) : ''
  return layout ? `${ids}\n${layout}` : ids
}

const drawingKey = async (name: string, style: GlyphStyle, parts = false) => `${drawingsOf(style, name, parts)}/${await hashHex(name)}.txt`

// A drawing read once is kept in the isolate and at the edge. One the bucket lacks is asked for
// every time, so a glyph shows on the first page after it is drawn.
async function read(bucket: Bucket, name: string, style: GlyphStyle, parts = false, later?: Later) {
  const key = await drawingKey(name, style, parts), kept = keptOf(bucket)
  const known = await kept.drawing(key)
  if (known) return known
  const stored = await bucket.get(key)
  if (!stored) return null
  const drawing = await stored.text()
  kept.keepDrawing(key, drawing, later)
  return drawing
}

/** Map each leaf component layer ID to its top-level operand index under the root IDS operator. */
function partIndexByNode(root: IdsLayer): Map<string, number> {
  let node: IdsLayer = root
  while (node.kind === 'group' || (node.kind === 'operator' && node.children.length === 1)) {
    node = node.kind === 'group' ? node.child : node.children[0]
  }
  const map = new Map<string, number>()
  if (node.kind !== 'operator' || node.children.length < 2) return map
  const assign = (layer: IdsLayer, index: number) => {
    if (layer.kind === 'component') map.set(layer.id, index)
    else if (layer.kind === 'group') assign(layer.child, index)
    else if (layer.kind === 'operator') layer.children.forEach(child => assign(child, index))
  }
  node.children.forEach((child, index) => assign(child, index))
  return map
}

// The parts drawn one by one and moved as the layout says. Null for a description whose parts the
// composer cannot tell apart, which is then drawn as it stands; a drawing that failed is thrown, so
// that nothing is kept in its place.
async function adjusted(from: Source, ids: string, layout: string, name: string, style: GlyphStyle, parts = false) {
  const document = layoutDocument(ids, cleanMatrices(layout, ids))
  if (!document) return null
  const partIndices = parts ? partIndexByNode(document.root) : null
  if (parts && !layout && (!partIndices || partIndices.size === 0)) return null
  const drawn = await compose(from, ids, { separate: true, fontStyle: style })
  const leaves = await sketch(from, ids, { fontStyle: style })
  const view = documentView(document, drawn, leaves, { renderer: documentRenderer(style === 'sans' ? drawn.stroke : null) })
  if (!view.scopes || !view.complete) return null
  // What a part takes away and the emoji among the parts are drawn as the form's own plate draws them.
  const { defs, body } = scopesMarkup(view.scopes, {
    ink: 'currentColor',
    idPrefix: `g${(await hashHex(name)).slice(0, 12)}`,
    emoji: drawn.emoji,
    cut: drawn.cut,
    cutLeaf: drawn.parts?.find(part => part.cut)?.leaf ?? null,
    layers: parts,
  })
  const tagged = parts && partIndices
    ? body.replace(/\sdata-layer="([^"]+)"/g, (_, id: string) => {
        const index = partIndices.get(id)
        return index === undefined ? '' : ` data-part="${index}"`
      })
    : body
  return defs + tagged
}

// A source retains promises for R2 and asset reads. Only drawings owned by this request
// can await those reads. Finished paths and composer files are shared as settled values:
// kept in the isolate, at the edge, and in R2.
function glyphDrawer(bucket: Bucket, context: Context) {
  const style = context.style ?? GLYPH_STYLE
  const sources = new Map<string, Source>()
  // The composer draws on without a file it could not read and then reports a missing part, so the
  // error alone does not tell an outage from a description nothing draws. Once storage has failed,
  // no later failure of this drawer is laid to the description.
  let failedStorage = false
  const storage: Storage = async work => {
    try { return await work() } catch (error) { failedStorage = true; throw error }
  }
  let exported: ReturnType<typeof exportSource> | undefined
  function source(ids: string, separate = false) {
    const key = sourceKey(ids, context, separate)
    let found = sources.get(key)
    if (!found) {
      exported ??= exportSource(composerUrl(style), { loaders: composerDataFor(style), fetch: composerReader(bucket, style, context.later, storage), read: bundled(context, storage) })
      found = sourceFor(ids, { base: composerUrl(style), fontStyle: style, traits: traitsOf(ids), separate, exported, loaders: composerDataFor(style), read: bundled(context, storage) })
      sources.set(key, found)
    }
    return found
  }
  return async (glyph: Glyph) => {
    const name = glyphName(glyph, style)
    if (!name) return null
    const parts = Boolean(glyph.parts)
    try {
      const stored = await storage(() => read(bucket, name, style, parts, context.later))
      if (stored) return stored
      const [ids, layout] = name.split('\n')
      const drawn = (layout || parts ? await adjusted(source(ids, true), ids, layout ?? '', name, style, parts) : null) ?? (await compose(source(ids), ids, { fontStyle: style })).d
      if (!drawn) return null
      const key = await drawingKey(name, style, parts)
      await storage(() => bucket.put(key, drawn, { httpMetadata: { contentType: 'text/plain; charset=utf-8', cacheControl: IMMUTABLE } }))
      keptOf(bucket).keepDrawing(key, drawn, context.later)
      return drawn
    } catch (error) {
      console.error(`glyph ${style} ${name}:`, error)
      throw failedStorage ? error : new UndrawableError(`${style} ${name}`, { cause: error })
    }
  }
}

/** The drawing, or null for a description that draws nothing. Throws `UndrawableError` when the
 *  composer cannot draw it, and the storage's own error when a read or write failed. */
export function drawGlyph(bucket: Bucket, glyph: Glyph, context: Context = {}) {
  return glyphDrawer(bucket, context)(glyph)
}

// The drawings a page already has, by `glyphName`. A glyph without one keeps its description until it is drawn.
export async function glyphPaths(bucket: Bucket | undefined, glyphs: Glyph[], style: GlyphStyle = GLYPH_STYLE, later?: Later) {
  const wanted = [...new Set(glyphs.map(glyph => glyphName(glyph, style)).filter(Boolean))]
  const paths: Record<string, string> = {}
  if (!bucket?.get) return paths
  await Promise.all(wanted.map(async name => {
    try {
      const path = await read(bucket, name, style, false, later)
      if (path) paths[name] = path
    } catch {
      // A cache that cannot be read leaves the description on the page.
    }
  }))
  return paths
}

// Draw the glyphs a page did not have, a few at a time, after its response.
export async function warmGlyphs(bucket: Bucket | undefined, glyphs: Glyph[], context: Context = {}) {
  if (!bucket?.get) return
  const draw = glyphDrawer(bucket, context)
  let next = 0
  const worker = async () => {
    while (next < glyphs.length) await draw(glyphs[next++]).catch(() => null)
  }
  await Promise.all(Array.from({ length: Math.min(2, glyphs.length) }, worker))
}

/** The drawings of a page's tiles, by record; the ones not drawn yet are drawn after the response. */
export async function tileGlyphs(platform: App.Platform | undefined, origin: string, tiles: (Glyph & { id: number })[], style: GlyphStyle = GLYPH_STYLE) {
  const bucket = platform?.env?.MEDIA
  const shown = tiles.filter(tile => tile.ids)
  const ctx = platform?.ctx
  const later: Later | undefined = ctx ? work => ctx.waitUntil(work) : undefined
  const paths = await glyphPaths(bucket, shown, style, later)
  const missing = new Map(shown.map(tile => [glyphName(tile, style), tile]).filter(([name]) => !paths[name as string]) as [string, Glyph][])
  if (missing.size) platform?.ctx?.waitUntil(warmGlyphs(bucket, [...missing.values()], { assets: platform?.env?.ASSETS, origin, style, later }))
  return Object.fromEntries(shown.flatMap(tile => { const path = paths[glyphName(tile, style)]; return path ? [[tile.id, path]] : [] })) as Record<number, string>
}

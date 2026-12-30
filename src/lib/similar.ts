// Which descriptions are likely the same character as one being typed, in three tiers.
//   same     the same text (NFC, no spaces) as one of the candidate's descriptions;
//   probable equal once both are normalised (radical code points as the ideographs they stand for), their
//            parts with a BabelStone description made of whole components are expanded, or each part is its IWDS
//            group; a description with a placeholder (？, 〓, ①, ○) in it is never this or same;
//   similar  the same parts in another structure, then the same structure with one part different, then mostly the
//            same parts, then every part of the typed one among others: the field guesses a structure for parts
//            typed without one (艹時 becomes ⿰艹時), so the description made of those parts comes first.
// A text that is no description yet, parts typed with no structure (艹時) or a description half written, is
// similar to every description that holds all its parts, the nearer the fewer other parts that one has.
// BabelStone takes most characters down to strokes, so only a part built of components (no ⿻, no stroke) is
// expanded, until none is. Nothing here touches the network or the page, so it runs in the browser, on the server and in tests.
import { idsAtLevel, isNode, parse, type IdsPart } from 'ids-input'
import groupData from './data/component-groups.json'
import { composeKeepingShapes } from './ids'
import { radicalEquivalent } from './radicals'

export type Tier = 'same' | 'probable' | 'similar'
/** What expansion reads: each encoded character to its BabelStone description, atomic characters left out. */
export type Data = { described: ReadonlyMap<string, string> }
export type Tree = string | { op: string; note?: string; parts: Tree[] }

/** Levels of expansion at most: parts are expanded until none is, and a table that loops stops here. */
export const EXPAND_DEPTH = 6
const STROKES = new Set([...'一丨丿丶乙亅乚𠃌⺄㇒'])
/** A stroke: a character of CJK Strokes (U+31C0–U+31EF) or one of the single-stroke ideographs. */
export const isStroke = (leaf: string) => STROKES.has(leaf) || /^[\u31C0-\u31EF]$/u.test(leaf)
/** Jaccard overlap of the grouped parts at which a description is similar. */
export const SIMILAR_MIN = 0.6
/** The score from which a description is made of the typed parts and no other. */
export const MADE_OF = 0.95
const REARRANGED = MADE_OF
const STROKE_SPLIT = 0.92
const ONE_OFF = 0.9
const STROKE_EQUIVALENTS: Record<string, string> = {
  '㇒': '丿', '㇐': '一', '㇑': '丨', '㇚': '亅', '㇔': '丶', '㇏': '丶', '乀': '丶', '乁': '丶', '㇄': '乚', '㇆': '𠃌', '㇠': '乙',
}
const normStroke = (stroke: string) => STROKE_EQUIVALENTS[stroke] ?? stroke

const idOrder = (a: string, b: string) => (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0) || (a < b ? -1 : a > b ? 1 : 0)
const groupsOf = new Map<string, string[]>(Object.entries(groupData.groups as Record<string, string[]>).map(([part, ids]) => [part, [...ids].sort(idOrder)]))
let matesOf: Map<string, string[]> | null = null

/** The parts IWDS lists as one with this part, in no particular order. */
export function groupMates(part: string): string[] {
  if (!matesOf) {
    const members = new Map<string, string[]>()
    for (const [member, ids] of groupsOf) for (const id of ids) members.set(id, [...(members.get(id) ?? []), member])
    matesOf = new Map([...groupsOf].map(([member, ids]) => [member, [...new Set(ids.flatMap(id => members.get(id)!))].filter(other => other !== member)]))
  }
  return matesOf.get(part) ?? []
}

/** What a part counts as: the smallest group it is in, or itself. */
export const groupKey = (part: string) => { const first = groupsOf.get(part)?.[0]; return first === undefined ? part : `\u0001${first}` }

const mapRadicals = (text: string) => [...composeKeepingShapes(text).replace(/\s+/gu, '')].map(radicalEquivalent).join('')
const toTree = (part: IdsPart): Tree => typeof part === 'string' ? part : part === null || part === undefined ? '⬚' : (part.note ? { op: part.op, note: part.note, parts: part.parts.map(toTree) } : { op: part.op, parts: part.parts.map(toTree) })

/** A description as a tree, radical code points as typed, or null when it is no description. */
export function typedTree(text: string): Tree | null {
  const found = parse(plain(text))
  return found.problem || found.tree === undefined ? null : toTree(found.tree)
}

// Rewrite known alternate subtree spellings to one canonical shape (headless 鬼: ⿱田⿺儿厶 -> ⿷⿱田儿厶).
function canonicalizePartTree(tree: Tree): Tree {
  if (typeof tree === 'string') return tree
  const parts = tree.parts.map(canonicalizePartTree)
  if (tree.op === '⿱' && parts.length === 2 && parts[0] === '田' && typeof parts[1] !== 'string' && parts[1].op === '⿺' && parts[1].parts.length === 2 && parts[1].parts[0] === '儿' && parts[1].parts[1] === '厶') {
    return { op: '⿷', parts: [{ op: '⿱', parts: ['田', '儿'] }, '厶'] }
  }
  return tree.note ? { op: tree.op, note: tree.note, parts } : { op: tree.op, parts }
}

/** A description as a tree with radical code points mapped and alternate part spellings normalized, or null when it is no description. */
export const treeOf = (text: string): Tree | null => {
  const tree = typedTree(mapRadicals(text))
  return tree === null ? null : canonicalizePartTree(tree)
}

export const hasOverlay = (tree: Tree): boolean => typeof tree !== 'string' && (tree.op === '⿻' || tree.parts.some(hasOverlay))
export const hasStroke = (tree: Tree): boolean => typeof tree === 'string' ? isStroke(tree) : tree.parts.some(hasStroke)
// What a description expands to, or null when it is not made of whole components.
const wholes = new Map<string, Tree | null>()
const strokeCache = new Map<string, string[]>()
/** Forgets the expansions kept for the descriptions read so far; they are read again when needed. */
export const forgetExpansions = () => { wholes.clear(); strokeCache.clear() }
function wholeTree(description: string) {
  if (wholes.has(description)) return wholes.get(description)!
  const tree = treeOf(description)
  const whole = tree && !hasOverlay(tree) && !hasStroke(tree) ? tree : null
  wholes.set(description, whole)
  return whole
}

function strokeLeaves(leaf: string, data: Data, depth = 3): string[] {
  if (depth === 3) {
    const cached = strokeCache.get(leaf)
    if (cached) return cached
  }
  if (depth <= 0 || isStroke(leaf)) return [normStroke(leaf)]
  const described = data.described.get(leaf)
  if (!described) return [normStroke(leaf)]
  const tree = treeOf(described)
  if (!tree) return [normStroke(leaf)]
  const result = leavesOf(tree).flatMap(part => strokeLeaves(part, data, depth - 1))
  if (depth === 3) strokeCache.set(leaf, result)
  return result
}

function sameRemainderStrokes(q: Prepared, c: Prepared, data: Data): boolean {
  let shared = 0
  const qRem: string[] = [], cRem: string[] = []
  const cLeft = new Map(c.counts)
  for (let i = 0; i < q.keys.length; i++) {
    const k = q.keys[i], n = cLeft.get(k) ?? 0
    if (n > 0) { cLeft.set(k, n - 1); shared++ }
    else qRem.push(q.leaves[i])
  }
  if (shared < 2 || !qRem.length || qRem.length > 4) return false
  const qLeft = new Map(q.counts)
  for (let i = 0; i < c.keys.length; i++) {
    const k = c.keys[i], n = qLeft.get(k) ?? 0
    if (n > 0) qLeft.set(k, n - 1)
    else cRem.push(c.leaves[i])
  }
  if (!cRem.length || cRem.length > 4) return false
  return sameCounts(qRem.flatMap(leaf => strokeLeaves(leaf, data)), cRem.flatMap(leaf => strokeLeaves(leaf, data)))
}

function expandTree(tree: Tree, data: Data, budget: number): Tree {
  if (typeof tree !== 'string') {
    const parts = tree.parts.map(part => expandTree(part, data, budget))
    return tree.note ? { op: tree.op, note: tree.note, parts } : { op: tree.op, parts }
  }
  const described = budget > 0 ? data.described.get(tree) : undefined
  const inner = described ? wholeTree(described) : null
  return inner ? expandTree(inner, data, budget - 1) : tree
}

/** The tree of a description with every part that has a description replaced by it, or null for a text that is none. */
export function expand(ids: string, data: Data): Tree | null {
  const tree = treeOf(ids)
  return tree && expandTree(tree, data, EXPAND_DEPTH)
}

export const write = (tree: Tree, part: (leaf: string) => string = leaf => leaf): string => typeof tree === 'string' ? part(tree) : tree.op + (tree.note ? `[${tree.note}]` : '') + tree.parts.map(inner => write(inner, part)).join('')
const leavesOf = (tree: Tree): string[] => typeof tree === 'string' ? [tree] : tree.parts.flatMap(leavesOf)

/** A description in its normal form: normalised, with every expandable part expanded. */
export function normalise(ids: string, data: Data): string {
  const tree = expand(ids, data)
  return tree === null ? mapRadicals(ids) : write(tree)
}

/** The parts of a description once expanded, in order. */
export function expandedLeaves(ids: string, data: Data): string[] {
  const tree = expand(ids, data)
  return tree === null ? [] : leavesOf(tree)
}

/** NFC with compatibility ideographs kept as their shapes and the spaces taken out: the text two
 *  descriptions must share to be the same. */
export const plain = (text: string) => composeKeepingShapes(text).replace(/\s+/gu, '')

// A part that names no character: a question mark, a box, a circled number, a circle. A letter, an ideograph
// (〇 included) or a private-use character is a part.
const PART = /^[\p{L}\p{M}\p{Nl}\p{Co}]/u
/** Whether a part is a placeholder for one that is unknown. */
export const isPlaceholder = (leaf: string) => !PART.test(leaf)

const canonicalTree = (tree: Tree): string =>
  typeof tree === 'string'
    ? tree
    : tree.op === '⿻' && tree.parts.length === 2
      ? `⿻${tree.parts.map(canonicalTree).sort().join('')}`
      : tree.op + tree.parts.map(canonicalTree).join('')
const canonicalAbstract = (ids: string) => {
  const struct = idsAtLevel(ids, 'structure')
  if (!struct.includes('⿻')) return struct
  const tree = treeOf(struct)
  return tree ? canonicalTree(tree) : struct
}

/** A description read once, for comparing with many. */
export type Prepared = { text: string; normal: string; grouped: string; shape: string; leaves: string[]; keys: string[]; counts: Map<string, number>; placeholder: boolean; _pre?: string; _post?: string }

const preAbstract = (p: Prepared) => (p._pre ??= canonicalAbstract(p.text))
const postAbstract = (p: Prepared) => (p._post ??= p.normal === p.text ? preAbstract(p) : canonicalAbstract(p.normal))
const sameIdcOrder = (a: string, b: string) => {
  let i = 0, j = 0
  while (true) {
    while (i < a.length && (a.charCodeAt(i) < 0x2FF0 || a.charCodeAt(i) > 0x2FFF) && a.charCodeAt(i) !== 0x31EF) i++
    while (j < b.length && (b.charCodeAt(j) < 0x2FF0 || b.charCodeAt(j) > 0x2FFF) && b.charCodeAt(j) !== 0x31EF) j++
    if (i === a.length || j === b.length) return i === a.length && j === b.length
    if (a.charCodeAt(i) !== b.charCodeAt(j)) return false
    i++; j++
  }
}

export function prepare(ids: string, data: Data): Prepared | null {
  const tree = expand(ids, data)
  if (!tree) return null
  const leaves = leavesOf(tree), keys = leaves.map(groupKey)
  const counts = new Map<string, number>()
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1)
  return { text: plain(ids), normal: write(tree), grouped: write(tree, groupKey), shape: write(tree, () => '*'), leaves, keys, counts, placeholder: leaves.some(isPlaceholder) }
}

const sameCounts = (a: string[], b: string[]) => { const left = [...a].sort(), right = [...b].sort(); return left.length === right.length && left.every((leaf, i) => leaf === right[i]) }

function jaccard(a: Map<string, number>, b: Map<string, number>) {
  let both = 0, either = 0
  for (const key of new Set([...a.keys(), ...b.keys()])) { const x = a.get(key) ?? 0, y = b.get(key) ?? 0; both += Math.min(x, y); either += Math.max(x, y) }
  return either ? both / either : 0
}

/** Parts typed with no whole structure, read once: how many of each part, as its group, the text holds once expanded. */
export type Loose = { counts: Map<string, number>; size: number }
/** Parts at least for a text that is no description to be compared. */
export const LOOSE_MIN = 2

// A variation selector stays with the part it follows.
const typedParts = (text: string) => (mapRadicals(text).match(/[^\uFE00-\uFE0F\u{E0100}-\u{E01EF}][\uFE00-\uFE0F\u{E0100}-\u{E01EF}]*/gu) ?? []).filter(part => !/^[\u2FF0-\u2FFF\u31EF]/u.test(part) && !isPlaceholder(part))
/** The parts of a text that is no description once expanded, in order, operators and placeholders aside. */
export const looseLeaves = (text: string, data: Data) => typedParts(text).flatMap(part => leavesOf(expandTree(part, data, EXPAND_DEPTH)))

/** Such a text read for comparing, or null when its parts as typed are too few. */
export function prepareLoose(text: string, data: Data): Loose | null {
  if (typedParts(text).length < LOOSE_MIN) return null
  const counts = new Map<string, number>(), leaves = looseLeaves(text, data)
  for (const key of leaves.map(groupKey)) counts.set(key, (counts.get(key) ?? 0) + 1)
  return { counts, size: leaves.length }
}

const holds = (all: Map<string, number>, some: Map<string, number>) => { for (const [key, n] of some) if ((all.get(key) ?? 0) < n) return false; return true }

export type Hit = { tier: Tier; score: number }
const RANK: Record<Tier, number> = { same: 0, probable: 1, similar: 2 }
/** The nearer of two hits: the better tier, then the higher score. */
export const nearer = (a: Hit | null, b: Hit | null) => !b || (a && (RANK[a.tier] - RANK[b.tier] || b.score - a.score) <= 0) ? a : b

function tierOne(q: Prepared, c: Prepared | null, text: string, data: Data): Hit | null {
  const open = !q.placeholder
  if (open && q.text === text) return { tier: 'same', score: 1 }
  if (!c) return null
  if (open && (q.normal === c.normal || q.grouped === c.grouped)) return { tier: 'probable', score: 1 }
  if (open && ((sameIdcOrder(q.text, c.text) && preAbstract(q) === preAbstract(c)) || (q.shape === c.shape && postAbstract(q) === postAbstract(c)))) return { tier: 'probable', score: 1 }
  if (sameCounts(q.leaves, c.leaves)) return { tier: 'similar', score: REARRANGED }
  if (sameRemainderStrokes(q, c, data)) return { tier: 'similar', score: STROKE_SPLIT }
  const structured = q.shape !== '*' && q.shape === c.shape
  if (structured && q.keys.length === c.keys.length && q.keys.filter((key, i) => key !== c.keys[i]).length === 1) return { tier: 'similar', score: ONE_OFF }
  const score = jaccard(q.counts, c.counts)
  if (score >= SIMILAR_MIN) return { tier: 'similar', score }
  // Every typed part among others: the overlap is then the share of the candidate's parts that were typed.
  return q.keys.length >= LOOSE_MIN && holds(c.counts, q.counts) ? { tier: 'similar', score } : null
}

/** A description that holds every typed part is similar, by the share of its parts that were typed. */
export function looseTier(query: Loose, candidate: string | Prepared | readonly (string | Prepared)[], data: Data): Hit | null {
  let best: Hit | null = null
  for (const own of Array.isArray(candidate) ? candidate : [candidate]) {
    const c = typeof own === 'string' ? prepare(own, data) : own
    if (c && holds(c.counts, query.counts)) best = nearer(best, { tier: 'similar', score: query.size / c.keys.length })
  }
  return best
}

/**
 * How a candidate relates to the description being typed, or null when it does not. A candidate is one
 * description or all of those it has, and takes its nearest. `score` orders a tier: 1 for the first two,
 * below for a similar one. A query with a placeholder in it is never same or probable.
 */
export function tierOf(query: string | Prepared, candidate: string | Prepared | readonly (string | Prepared)[], data: Data): Hit | null {
  const q = typeof query === 'string' ? prepare(query, data) : query
  if (!q) return null
  let best: Hit | null = null
  for (const own of Array.isArray(candidate) ? candidate : [candidate]) {
    const c = typeof own === 'string' ? prepare(own, data) : own
    best = nearer(best, tierOne(q, c, typeof own === 'string' ? plain(own) : own.text, data))
  }
  return best
}

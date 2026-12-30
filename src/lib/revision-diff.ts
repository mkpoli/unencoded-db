import { isNode, parse, write, type IdsPart } from 'ids-input'
import { CLAIM_KINDS, claimsOf, compositionOf, layoutOf, scopesOf, type Claim, type ClaimKind } from './claims'
import { GLYPH_STYLES, type GlyphStyle } from './composer'
import { analyze } from './composition'
import { formationLabel, roleLabel } from './composition-labels'
import { doculectKey } from './doculects'
import { layoutForStyle, layoutText, pathOf, type Matrices } from './layout'
import { quotations, type Quotation } from './quotations'
import { registryLabel } from './registries'
import { parseContexts, parseSightingTypes, sourceKind } from './scripts'
import { sourceName } from './source-name'
import { COLLECTIONS, type TagType } from './tags'
import { formatDocument } from './unicode-docs'
import type { Cite, EntryFields, SightingFields, Via } from './server/entries'

export type Translate = (key: `${string}.${string}`, values?: Record<string, string | number>) => string

export type FormatContext = {
  locale: string
  t: Translate
  labels?: ReadonlyMap<string, string>
  tagTypes?: ReadonlyMap<string, TagType>
}

export const KIND_LABELS: Record<ClaimKind, `${string}.${string}`> = {
  ids: 'field.ids',
  composition: 'field.formation',
  reading: 'field.reading',
  meaning: 'field.meaning',
  encoding: 'field.encodings',
  shape_code: 'field.shapeCodes',
  document: 'field.documents',
  relation: 'field.relatedCharacters',
  ivd: 'field.ivd',
  collection: 'field.collection',
  tag: 'field.tags',
  creator: 'field.creator',
}

export function formatClaim(claim: Claim, claims: Claim[], { locale, t, labels }: FormatContext): string {
  switch (claim.kind) {
    case 'encoding':
      return `${registryLabel(String(claim.data?.charset ?? ''))} ${claim.value}`
    case 'shape_code':
      return `${t(`input.method.${String(claim.data?.method ?? '')}`)} ${claim.value}`
    case 'document': {
      const label = formatDocument(claim.value, typeof claim.data?.page === 'string' ? claim.data.page : null)
      const url = typeof claim.data?.url === 'string' ? claim.data.url : ''
      return url ? `${label} · ${url}` : label
    }
    case 'ivd':
      return claim.value === 'none' ? t('field.ivdNone') : claim.value
    case 'collection':
      return COLLECTIONS.find(item => item.slug === claim.value)?.label ?? claim.value
    case 'tag':
      return labels?.get(claim.value) ?? claim.value
    case 'reading': {
      const doculect = typeof claim.data?.doculect === 'string' ? claim.data.doculect : ''
      const key = doculectKey(doculect)
      return doculect ? `${key ? t(key) : doculect} ${claim.value}` : claim.value
    }
    case 'composition': {
      const comp = compositionOf(claims)
      const analysis = analyze(claim.value, comp)
      if (!analysis) return claim.value
      const hasCustomParts = Boolean(comp?.parts?.length)
      return [
        formationLabel(locale, analysis.formation),
        ...analysis.parts
          .filter(part => hasCustomParts || part.role || part.func || part.script)
          .map(part => [part.part, part.role && roleLabel(locale, part.role), part.func, part.script && (labels?.get(part.script) ?? part.script)].filter(Boolean).join(' · ')),
      ].join(', ')
    }
    default:
      return claim.value
  }
}

export type TextSpan = { kind: 'same' | 'add' | 'del'; text: string }

const TOKEN_RE = /\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}|[A-Za-z0-9_'-]+|\s+|./gu
const LCS_CELL_LIMIT = 40_000

function pushSpan(out: TextSpan[], kind: TextSpan['kind'], text: string) {
  if (!text) return
  const last = out[out.length - 1]
  if (last && last.kind === kind) last.text += text
  else out.push({ kind, text })
}

/** Inline token diff suitable for mixed CJK and Latin prose. */
export function diffText(before: string, after: string): TextSpan[] {
  if (before === after) return before ? [{ kind: 'same', text: before }] : []
  if (!before) return [{ kind: 'add', text: after }]
  if (!after) return [{ kind: 'del', text: before }]

  const a = before.match(TOKEN_RE) ?? []
  const b = after.match(TOKEN_RE) ?? []

  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--
    endB--
  }

  const out: TextSpan[] = []
  if (start > 0) pushSpan(out, 'same', a.slice(0, start).join(''))

  const midA = a.slice(start, endA)
  const midB = b.slice(start, endB)
  const m = midA.length
  const n = midB.length

  if (m === 0) {
    pushSpan(out, 'add', midB.join(''))
  } else if (n === 0) {
    pushSpan(out, 'del', midA.join(''))
  } else if (m * n > LCS_CELL_LIMIT) {
    pushSpan(out, 'del', midA.join(''))
    pushSpan(out, 'add', midB.join(''))
  } else {
    const dp = new Uint32Array((m + 1) * (n + 1))
    const stride = n + 1
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        dp[i * stride + j] =
          midA[i] === midB[j]
            ? dp[(i + 1) * stride + (j + 1)] + 1
            : Math.max(dp[(i + 1) * stride + j], dp[i * stride + (j + 1)])
      }
    }
    let i = 0
    let j = 0
    while (i < m && j < n) {
      if (midA[i] === midB[j]) {
        pushSpan(out, 'same', midA[i])
        i++
        j++
      } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
        pushSpan(out, 'del', midA[i])
        i++
      } else {
        pushSpan(out, 'add', midB[j])
        j++
      }
    }
    while (i < m) pushSpan(out, 'del', midA[i++])
    while (j < n) pushSpan(out, 'add', midB[j++])
  }

  if (endA < a.length) pushSpan(out, 'same', a.slice(endA).join(''))
  return out
}

export type ScopeTag = { kind: ClaimKind; text: string }
export type DiffScopeTag = ScopeTag & { status: 'same' | 'add' | 'del' }
export type DiffSightingRef = { status: 'same' | 'add' | 'del'; id: number }

export type RelationDiff = {
  character: { before: string; after: string; changed: boolean }
  relationship: { before: string; after: string; changed: boolean }
  difference: { before: string | null; after: string | null; changed: boolean; spans?: TextSpan[] }
  evidence: { before: string | null; after: string | null; changed: boolean; spans?: TextSpan[] }
}

export type LayoutDiffPreview = {
  style: GlyphStyle | null
  beforeIds: string
  afterIds: string
  beforeLayout: string | null
  afterLayout: string | null
  movedParts: string[]
}

export type ClaimDiffItem =
  | {
      status: 'add' | 'del'
      kind: ClaimKind
      claim: Claim
      text: string
      layout: boolean
      scopes: ScopeTag[]
      sightings: number[]
      tagType?: TagType
    }
  | {
      status: 'change'
      kind: ClaimKind
      before: Claim
      after: Claim
      textChanged: boolean
      beforeText: string
      afterText: string
      textSpans?: TextSpan[]
      layout: 'none' | 'same' | 'add' | 'del' | 'change'
      layoutPreviews?: LayoutDiffPreview[]
      scopes: DiffScopeTag[]
      sightings: DiffSightingRef[]
      tagType?: TagType
      relation?: RelationDiff
    }

export type EntryFieldChange =
  | {
      kind: 'text'
      field: 'description' | 'radical' | 'strokes'
      labelKey: `${string}.${string}`
      before: string | null
      after: string | null
      spans?: TextSpan[]
      inline: boolean
    }
  | {
      kind: 'claims'
      claimKind: ClaimKind
      labelKey: `${string}.${string}`
      items: ClaimDiffItem[]
      reorderedPrimary?: { before: string; after: string }
    }

const INLINE_CLAIM_KINDS = new Set<ClaimKind>(['meaning', 'reading', 'composition'])
const UNORDERED_CLAIM_KINDS = new Set<ClaimKind>(['tag', 'collection'])

function scopeList(claim: Claim, claims: Claim[], ctx: FormatContext): ScopeTag[] {
  return scopesOf(claims, claim).map(scope => ({ kind: scope.kind, text: formatClaim(scope, claims, ctx) }))
}

function stableJson(value: unknown): string {
  if (value === null || value === undefined || typeof value !== 'object') return JSON.stringify(value ?? null)
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(',')}}`
}

function claimSignature(claim: Claim, claims: Claim[], ctx: FormatContext): string {
  const scopes = scopeList(claim, claims, ctx)
    .map(s => `${s.kind}:${s.text}`)
    .sort()
  const sightings = [...claim.sightings].sort((a, b) => a - b)
  return `${claim.kind}|${claim.value}|${stableJson(claim.data)}|${scopes.join(',')}|${sightings.join(',')}`
}

function diffScopes(before: ScopeTag[], after: ScopeTag[]): { list: DiffScopeTag[]; changed: boolean } {
  const keyOf = (s: ScopeTag) => `${s.kind}\0${s.text}`
  const beforeMap = new Map(before.map(s => [keyOf(s), s]))
  const afterMap = new Map(after.map(s => [keyOf(s), s]))
  const list: DiffScopeTag[] = []
  let changed = false
  for (const s of after) {
    const status = beforeMap.has(keyOf(s)) ? 'same' : 'add'
    if (status !== 'same') changed = true
    list.push({ ...s, status })
  }
  for (const s of before) {
    if (!afterMap.has(keyOf(s))) {
      changed = true
      list.push({ ...s, status: 'del' })
    }
  }
  return { list, changed }
}

function diffSightingIds(before: number[], after: number[]): { list: DiffSightingRef[]; changed: boolean } {
  const beforeSet = new Set(before)
  const afterSet = new Set(after)
  const list: DiffSightingRef[] = []
  let changed = false
  for (const id of after) {
    const status = beforeSet.has(id) ? 'same' : 'add'
    if (status !== 'same') changed = true
    list.push({ id, status })
  }
  for (const id of before) {
    if (!afterSet.has(id)) {
      changed = true
      list.push({ id, status: 'del' })
    }
  }
  return { list, changed }
}

function diffLayout(before: Claim, after: Claim): 'none' | 'same' | 'add' | 'del' | 'change' {
  if (before.kind !== 'ids') return 'none'
  const b = layoutOf(before)
  const a = layoutOf(after)
  if (!b && !a) return 'none'
  if (!b && a) return 'add'
  if (b && !a) return 'del'
  return stableJson(b) === stableJson(a) ? 'same' : 'change'
}

function partAt(tree: IdsPart, path: readonly number[]): IdsPart | undefined {
  let part: IdsPart | undefined = tree
  for (const step of path) {
    if (!isNode(part)) return undefined
    part = part.parts[step]
  }
  return part
}

function changedMatrixParts(ids: string, before: Matrices | null, after: Matrices | null): string[] {
  const places = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])
  const changed = [...places].filter(place => stableJson(before?.[place] ?? null) !== stableJson(after?.[place] ?? null)).sort()
  if (!changed.length) return []
  const tree = parse(ids, { open: true }).tree
  if (!tree) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const place of changed) {
    const label = place === '' ? ids : (() => { const node = partAt(tree, pathOf(place)); return node ? write(node) : '' })()
    if (label && !seen.has(label)) {
      seen.add(label)
      out.push(label)
    }
  }
  return out
}

function buildLayoutPreviews(before: Claim, after: Claim, textChanged: boolean, layout: 'none' | 'same' | 'add' | 'del' | 'change'): LayoutDiffPreview[] | undefined {
  if (before.kind !== 'ids') return undefined
  const layoutChanged = layout === 'add' || layout === 'del' || layout === 'change'
  if (!textChanged && !layoutChanged) return undefined
  const bLayout = layoutOf(before)
  const aLayout = layoutOf(after)
  const beforeLayout = layoutText(bLayout) || null
  const afterLayout = layoutText(aLayout) || null
  if (textChanged) {
    const faceStyles = GLYPH_STYLES.filter(
      style =>
        (bLayout && 'faces' in bLayout && style in bLayout.faces) ||
        (aLayout && 'faces' in aLayout && style in aLayout.faces),
    )
    if (faceStyles.length) {
      return faceStyles.map(style => ({
        style,
        beforeIds: before.value,
        afterIds: after.value,
        beforeLayout,
        afterLayout,
        movedParts: [],
      }))
    }
    return [{ style: null, beforeIds: before.value, afterIds: after.value, beforeLayout, afterLayout, movedParts: [] }]
  }
  const perStyle = GLYPH_STYLES.flatMap(style => {
    const bMat = layoutForStyle(bLayout, style)
    const aMat = layoutForStyle(aLayout, style)
    if (stableJson(bMat) === stableJson(aMat)) return []
    return [{ style, bKey: stableJson(bMat), aKey: stableJson(aMat), movedParts: changedMatrixParts(after.value, bMat, aMat) }]
  })
  if (!perStyle.length) return undefined
  if (
    perStyle.length === GLYPH_STYLES.length &&
    perStyle.every(entry => entry.bKey === perStyle[0].bKey && entry.aKey === perStyle[0].aKey)
  ) {
    return [{ style: null, beforeIds: before.value, afterIds: after.value, beforeLayout, afterLayout, movedParts: perStyle[0].movedParts }]
  }
  return perStyle.map(entry => ({
    style: entry.style,
    beforeIds: before.value,
    afterIds: after.value,
    beforeLayout,
    afterLayout,
    movedParts: entry.movedParts,
  }))
}

function diffMatchedClaim(before: Claim, after: Claim, beforeClaims: Claim[], afterClaims: Claim[], ctx: FormatContext): ClaimDiffItem | null {
  const beforeText = formatClaim(before, beforeClaims, ctx)
  const afterText = formatClaim(after, afterClaims, ctx)
  const textChanged = beforeText !== afterText
  const layout = diffLayout(before, after)
  const scopes = diffScopes(scopeList(before, beforeClaims, ctx), scopeList(after, afterClaims, ctx))
  const sightings = diffSightingIds(before.sightings, after.sightings)

  let relation: RelationDiff | undefined
  let relationChanged = false
  if (before.kind === 'relation') {
    const bRel = ctx.t(`relationship.${String(before.data?.relationship ?? '')}`)
    const aRel = ctx.t(`relationship.${String(after.data?.relationship ?? '')}`)
    const bDiff = typeof before.data?.difference === 'string' && before.data.difference ? before.data.difference : null
    const aDiff = typeof after.data?.difference === 'string' && after.data.difference ? after.data.difference : null
    const bEv = typeof before.data?.evidence === 'string' && before.data.evidence ? before.data.evidence : null
    const aEv = typeof after.data?.evidence === 'string' && after.data.evidence ? after.data.evidence : null
    const charChanged = before.value !== after.value
    const relChanged = bRel !== aRel
    const diffChanged = bDiff !== aDiff
    const evChanged = bEv !== aEv
    relationChanged = charChanged || relChanged || diffChanged || evChanged
    relation = {
      character: { before: before.value, after: after.value, changed: charChanged },
      relationship: { before: bRel, after: aRel, changed: relChanged },
      difference: { before: bDiff, after: aDiff, changed: diffChanged, spans: diffChanged && bDiff && aDiff ? diffText(bDiff, aDiff) : undefined },
      evidence: { before: bEv, after: aEv, changed: evChanged, spans: evChanged && bEv && aEv ? diffText(bEv, aEv) : undefined },
    }
  }

  const changed = textChanged || layout === 'add' || layout === 'del' || layout === 'change' || scopes.changed || sightings.changed || relationChanged
  if (!changed) return null

  const layoutPreviews = buildLayoutPreviews(before, after, textChanged, layout)

  return {
    status: 'change',
    kind: after.kind,
    before,
    after,
    textChanged,
    beforeText,
    afterText,
    textSpans: textChanged && INLINE_CLAIM_KINDS.has(after.kind) ? diffText(beforeText, afterText) : undefined,
    layout,
    layoutPreviews,
    scopes: scopes.list,
    sightings: sightings.list,
    tagType: after.kind === 'tag' ? (ctx.tagTypes?.get(after.value) ?? 'general') : undefined,
    relation,
  }
}

export function diffEntry(before: EntryFields, after: EntryFields, ctx: FormatContext): EntryFieldChange[] {
  const changes: EntryFieldChange[] = []

  const bDesc = before.description ?? null
  const aDesc = after.description ?? null
  if (bDesc !== aDesc) {
    changes.push({
      kind: 'text',
      field: 'description',
      labelKey: 'field.description',
      before: bDesc,
      after: aDesc,
      spans: bDesc && aDesc ? diffText(bDesc, aDesc) : undefined,
      inline: true,
    })
  }

  const bRad = before.radical ?? null
  const aRad = after.radical ?? null
  if (bRad !== aRad) {
    changes.push({ kind: 'text', field: 'radical', labelKey: 'field.radical', before: bRad, after: aRad, inline: false })
  }

  if ((before.strokes ?? null) !== (after.strokes ?? null)) {
    changes.push({
      kind: 'text',
      field: 'strokes',
      labelKey: 'field.strokes',
      before: before.strokes != null ? String(before.strokes) : null,
      after: after.strokes != null ? String(after.strokes) : null,
      inline: false,
    })
  }

  for (const claimKind of CLAIM_KINDS) {
    const beforeItems = claimsOf(before.claims, claimKind)
    const afterItems = claimsOf(after.claims, claimKind)
    if (!beforeItems.length && !afterItems.length) continue

    const items: ClaimDiffItem[] = []
    const matchedBefore = new Set<number>()
    const matchedAfter = new Set<number>()

    if (UNORDERED_CLAIM_KINDS.has(claimKind)) {
      const beforeByVal = new Map<string, number>()
      beforeItems.forEach((c, i) => beforeByVal.set(c.value, i))
      afterItems.forEach((a, ai) => {
        const bi = beforeByVal.get(a.value)
        if (bi !== undefined && !matchedBefore.has(bi)) {
          matchedBefore.add(bi)
          matchedAfter.add(ai)
          const diff = diffMatchedClaim(beforeItems[bi], a, before.claims, after.claims, ctx)
          if (diff) items.push(diff)
        }
      })
    } else {
      const beforeByKey = new Map<string, number>()
      beforeItems.forEach((c, i) => beforeByKey.set(c.key, i))
      afterItems.forEach((a, ai) => {
        const bi = beforeByKey.get(a.key)
        if (bi !== undefined && !matchedBefore.has(bi)) {
          matchedBefore.add(bi)
          matchedAfter.add(ai)
          const diff = diffMatchedClaim(beforeItems[bi], a, before.claims, after.claims, ctx)
          if (diff) items.push(diff)
        }
      })

      // Match remaining claims with identical content (e.g. re-created with a fresh key) as unchanged.
      const remainingBeforeBySig = new Map<string, number[]>()
      beforeItems.forEach((b, bi) => {
        if (matchedBefore.has(bi)) return
        const sig = claimSignature(b, before.claims, ctx)
        const list = remainingBeforeBySig.get(sig) ?? []
        list.push(bi)
        remainingBeforeBySig.set(sig, list)
      })
      afterItems.forEach((a, ai) => {
        if (matchedAfter.has(ai)) return
        const sig = claimSignature(a, after.claims, ctx)
        const list = remainingBeforeBySig.get(sig)
        if (list?.length) {
          matchedBefore.add(list.shift()!)
          matchedAfter.add(ai)
        }
      })
    }

    beforeItems.forEach((b, bi) => {
      if (matchedBefore.has(bi)) return
      items.push({
        status: 'del',
        kind: claimKind,
        claim: b,
        text: formatClaim(b, before.claims, ctx),
        layout: claimKind === 'ids' && Boolean(layoutOf(b)),
        scopes: scopeList(b, before.claims, ctx),
        sightings: b.sightings,
        tagType: claimKind === 'tag' ? (ctx.tagTypes?.get(b.value) ?? 'general') : undefined,
      })
    })

    afterItems.forEach((a, ai) => {
      if (matchedAfter.has(ai)) return
      items.push({
        status: 'add',
        kind: claimKind,
        claim: a,
        text: formatClaim(a, after.claims, ctx),
        layout: claimKind === 'ids' && Boolean(layoutOf(a)),
        scopes: scopeList(a, after.claims, ctx),
        sightings: a.sightings,
        tagType: claimKind === 'tag' ? (ctx.tagTypes?.get(a.value) ?? 'general') : undefined,
      })
    })

    let reorderedPrimary: { before: string; after: string } | undefined
    if (
      claimKind === 'ids' &&
      beforeItems.length > 1 &&
      afterItems.length > 1 &&
      beforeItems[0].value !== afterItems[0].value &&
      afterItems.some(c => c.value === beforeItems[0].value) &&
      beforeItems.some(c => c.value === afterItems[0].value)
    ) {
      reorderedPrimary = { before: beforeItems[0].value, after: afterItems[0].value }
    }

    if (items.length || reorderedPrimary) {
      changes.push({ kind: 'claims', claimKind, labelKey: KIND_LABELS[claimKind], items, reorderedPrimary })
    }
  }

  return changes
}

export type SightingFieldChange =
  | {
      kind: 'text'
      field: string
      labelKey: `${string}.${string}`
      before: string | null
      after: string | null
      spans?: TextSpan[]
      inline: boolean
      isDate?: boolean
      isUrl?: boolean
    }
  | {
      kind: 'list'
      field: 'contexts' | 'types'
      labelKey: `${string}.${string}`
      items: { status: 'same' | 'add' | 'del'; value: string; label: string }[]
    }
  | {
      kind: 'quotes'
      labelKey: `${string}.${string}`
      items: { status: 'add' | 'del' | 'change'; before?: Quotation; after?: Quotation; textSpans?: TextSpan[] }[]
    }
  | {
      kind: 'vias'
      labelKey: `${string}.${string}`
      items: { status: 'add' | 'del'; via: Via; label: string }[]
    }
  | {
      kind: 'cites'
      labelKey: `${string}.${string}`
      items: { status: 'add' | 'del'; cite: Cite; label: string }[]
    }

const SIGHTING_TEXT_FIELDS: readonly {
  key: keyof SightingFields
  label: `${string}.${string}`
  inline?: boolean
  isDate?: boolean
  isUrl?: boolean
  format?: (value: string, t: Translate) => string
}[] = [
  { key: 'place', label: 'field.place', inline: true },
  { key: 'url', label: 'field.url', isUrl: true },
  { key: 'title', label: 'field.title', inline: true },
  { key: 'author', label: 'field.author' },
  { key: 'container', label: 'field.container', inline: true },
  { key: 'source_kind', label: 'field.sourceKind', format: (value, t) => { const kind = sourceKind(value); return kind ? t(`sourceKind.${kind}`) : value } },
  { key: 'publication_kind', label: 'field.publicationKind', format: (value, t) => t(`publicationKind.${value}`) },
  { key: 'publisher', label: 'field.publisher' },
  { key: 'volume', label: 'field.volume' },
  { key: 'number', label: 'field.number' },
  { key: 'report_date', label: 'field.reportDate', isDate: true },
  { key: 'original_date', label: 'field.originalDate', isDate: true },
  { key: 'page', label: 'field.page' },
  { key: 'location', label: 'field.location' },
  { key: 'style', label: 'field.style', format: (value, t) => t(`style.${value}`) },
  { key: 'closeness', label: 'field.closeness', format: (value, t) => t(`closeness.${value}`) },
  { key: 'reaction_by', label: 'field.reactionBy' },
  { key: 'reaction_where', label: 'field.reactionWhere' },
]

function formatCitationMeta(item: Pick<Via, 'title' | 'author' | 'container' | 'publisher' | 'volume' | 'number' | 'report_date' | 'url' | 'source_kind' | 'publication_kind'>, t: Translate): string {
  const kind = sourceKind(item.source_kind)
  const parts = [
    item.title,
    item.author,
    item.container,
    kind ? t(`sourceKind.${kind}`) : null,
    item.publication_kind ? t(`publicationKind.${item.publication_kind}`) : null,
    item.publisher,
    item.volume ? `${t('field.volume')} ${item.volume}` : null,
    item.number ? `${t('field.number')} ${item.number}` : null,
    item.report_date,
    item.url,
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : sourceName(item, t).text
}

function formatVia(via: Via, t: Translate): string {
  return [formatCitationMeta(via, t), via.quote].filter(Boolean).join(' — ')
}

function formatCite(cite: Cite, t: Translate): string {
  const hasMeta = Boolean(cite.title || cite.url || cite.author || cite.publisher || cite.report_date || cite.container || cite.volume || cite.number || cite.source_kind || cite.publication_kind)
  const meta = hasMeta ? formatCitationMeta(cite, t) : null
  const head = [t(`cite.kind.${cite.kind}`), cite.sighting ? `#${cite.sighting}` : null, meta].filter(Boolean).join(' · ')
  return [head, cite.quote, cite.note].filter(Boolean).join(' — ')
}

export function diffSighting(before: SightingFields, after: SightingFields, ctx: FormatContext): SightingFieldChange[] {
  const changes: SightingFieldChange[] = []

  for (const spec of SIGHTING_TEXT_FIELDS) {
    const rawBefore = before[spec.key]
    const rawAfter = after[spec.key]
    const bStr = typeof rawBefore === 'string' && rawBefore ? rawBefore : null
    const aStr = typeof rawAfter === 'string' && rawAfter ? rawAfter : null
    if (bStr === aStr) continue
    const bDisplay = bStr && spec.format ? spec.format(bStr, ctx.t) : bStr
    const aDisplay = aStr && spec.format ? spec.format(aStr, ctx.t) : aStr
    changes.push({
      kind: 'text',
      field: String(spec.key),
      labelKey: spec.label,
      before: bDisplay,
      after: aDisplay,
      spans: spec.inline && bDisplay && aDisplay ? diffText(bDisplay, aDisplay) : undefined,
      inline: Boolean(spec.inline),
      isDate: spec.isDate,
      isUrl: spec.isUrl,
    })
  }

  // Coordinates
  const bCoords = before.lat != null && before.lng != null ? `${before.lat}, ${before.lng}` : null
  const aCoords = after.lat != null && after.lng != null ? `${after.lat}, ${after.lng}` : null
  if (bCoords !== aCoords) {
    changes.push({ kind: 'text', field: 'coordinates', labelKey: 'history.coordinates', before: bCoords, after: aCoords, inline: false })
  }

  // Contexts
  const bContexts = parseContexts(before.contexts)
  const aContexts = parseContexts(after.contexts)
  if (bContexts.join(',') !== aContexts.join(',')) {
    const bSet = new Set(bContexts)
    const aSet = new Set(aContexts)
    const items: { status: 'same' | 'add' | 'del'; value: string; label: string }[] = []
    let changed = false
    for (const value of aContexts) {
      const status = bSet.has(value) ? 'same' : 'add'
      if (status !== 'same') changed = true
      items.push({ status, value, label: ctx.t(`context.${value}`) })
    }
    for (const value of bContexts) {
      if (!aSet.has(value)) {
        changed = true
        items.push({ status: 'del', value, label: ctx.t(`context.${value}`) })
      }
    }
    if (changed) changes.push({ kind: 'list', field: 'contexts', labelKey: 'field.context', items })
  }

  // Source types
  const bTypes = parseSightingTypes(before.types)
  const aTypes = parseSightingTypes(after.types)
  if (bTypes.join(',') !== aTypes.join(',')) {
    const bSet = new Set(bTypes)
    const aSet = new Set(aTypes)
    const items: { status: 'same' | 'add' | 'del'; value: string; label: string }[] = []
    let changed = false
    for (const value of aTypes) {
      const status = bSet.has(value) ? 'same' : 'add'
      if (status !== 'same') changed = true
      items.push({ status, value, label: ctx.t(`evidence.type.${value}`) })
    }
    for (const value of bTypes) {
      if (!aSet.has(value)) {
        changed = true
        items.push({ status: 'del', value, label: ctx.t(`evidence.type.${value}`) })
      }
    }
    if (changed) changes.push({ kind: 'list', field: 'types', labelKey: 'field.sourceTypes', items })
  }

  // Cites
  const bCites = before.cites ?? []
  const aCites = after.cites ?? []
  if (stableJson(bCites) !== stableJson(aCites)) {
    const bSigs = new Map<string, number>()
    bCites.forEach((c, i) => bSigs.set(`${stableJson(c)}#${i}`, i))
    const usedB = new Set<number>()
    const usedA = new Set<number>()
    aCites.forEach((a, ai) => {
      const sig = stableJson(a)
      const bi = bCites.findIndex((b, idx) => !usedB.has(idx) && stableJson(b) === sig)
      if (bi !== -1) {
        usedB.add(bi)
        usedA.add(ai)
      }
    })
    const items: { status: 'add' | 'del'; cite: Cite; label: string }[] = []
    bCites.forEach((b, bi) => {
      if (!usedB.has(bi)) items.push({ status: 'del', cite: b, label: formatCite(b, ctx.t) })
    })
    aCites.forEach((a, ai) => {
      if (!usedA.has(ai)) items.push({ status: 'add', cite: a, label: formatCite(a, ctx.t) })
    })
    if (items.length) changes.push({ kind: 'cites', labelKey: 'field.cites', items })
  }

  // Vias (ordered provenance chain: position changes matter)
  const bVias = before.vias ?? []
  const aVias = after.vias ?? []
  if (stableJson(bVias) !== stableJson(aVias)) {
    const items: { status: 'add' | 'del'; via: Via; label: string }[] = []
    let start = 0
    while (start < bVias.length && start < aVias.length && stableJson(bVias[start]) === stableJson(aVias[start])) start++
    let endB = bVias.length
    let endA = aVias.length
    while (endB > start && endA > start && stableJson(bVias[endB - 1]) === stableJson(aVias[endA - 1])) {
      endB--
      endA--
    }
    for (let i = start; i < endB; i++) items.push({ status: 'del', via: bVias[i], label: formatVia(bVias[i], ctx.t) })
    for (let i = start; i < endA; i++) items.push({ status: 'add', via: aVias[i], label: formatVia(aVias[i], ctx.t) })
    if (items.length) changes.push({ kind: 'vias', labelKey: 'field.via', items })
  }

  // Quotes
  const bQuotes = safeQuotes(before.quotes)
  const aQuotes = safeQuotes(after.quotes)
  if (stableJson(bQuotes) !== stableJson(aQuotes)) {
    const usedB = new Set<number>()
    const usedA = new Set<number>()
    aQuotes.forEach((a, ai) => {
      const bi = bQuotes.findIndex((b, idx) => !usedB.has(idx) && b.text === a.text && b.locator === a.locator)
      if (bi !== -1) {
        usedB.add(bi)
        usedA.add(ai)
      }
    })
    const items: { status: 'add' | 'del' | 'change'; before?: Quotation; after?: Quotation; textSpans?: TextSpan[] }[] = []
    const remB = bQuotes.map((q, i) => ({ q, i })).filter(({ i }) => !usedB.has(i))
    const remA = aQuotes.map((q, i) => ({ q, i })).filter(({ i }) => !usedA.has(i))
    // Pair single-quote edits or same-locator edits for inline diffing.
    const pairedB = new Set<number>()
    const pairedA = new Set<number>()
    if (remB.length === 1 && remA.length === 1) {
      pairedB.add(remB[0].i)
      pairedA.add(remA[0].i)
      items.push({ status: 'change', before: remB[0].q, after: remA[0].q, textSpans: diffText(remB[0].q.text, remA[0].q.text) })
    } else {
      for (const a of remA) {
        if (!a.q.locator) continue
        const match = remB.find(b => !pairedB.has(b.i) && b.q.locator === a.q.locator)
        if (match) {
          pairedB.add(match.i)
          pairedA.add(a.i)
          items.push({ status: 'change', before: match.q, after: a.q, textSpans: diffText(match.q.text, a.q.text) })
        }
      }
    }
    for (const b of remB) if (!pairedB.has(b.i)) items.push({ status: 'del', before: b.q })
    for (const a of remA) if (!pairedA.has(a.i)) items.push({ status: 'add', after: a.q })
    if (items.length) changes.push({ kind: 'quotes', labelKey: 'field.quote', items })
  }

  // Note
  const bNote = before.note ?? null
  const aNote = after.note ?? null
  if (bNote !== aNote) {
    changes.push({
      kind: 'text',
      field: 'note',
      labelKey: 'field.note',
      before: bNote,
      after: aNote,
      spans: bNote && aNote ? diffText(bNote, aNote) : undefined,
      inline: true,
    })
  }

  return changes
}

function safeQuotes(raw: string | null | undefined): Quotation[] {
  try {
    return quotations(raw)
  } catch {
    return []
  }
}

/** Short list of changed field label keys for the collapsed revision row summary. */
export function changedEntryLabels(changes: EntryFieldChange[]): `${string}.${string}`[] {
  return changes.map(change => {
    if (change.kind === 'claims' && change.claimKind === 'ids' && change.items.length > 0 && change.items.every(item => item.status === 'change' && !item.textChanged && !item.scopes.some(s => s.status !== 'same') && !item.sightings.some(s => s.status !== 'same') && (item.layout === 'add' || item.layout === 'del' || item.layout === 'change'))) {
      return 'field.layoutAdjusted'
    }
    return change.labelKey
  })
}

export function changedSightingLabels(changes: SightingFieldChange[]): `${string}.${string}`[] {
  return changes.map(change => change.labelKey)
}

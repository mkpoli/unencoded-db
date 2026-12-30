import { describe, expect, test } from 'bun:test'
import { CLAIM_LIMITS, CLAIMS_LENGTH_MAX, CLAIM_SCOPES_MAX, CLAIM_SIGHTINGS_MAX, claimsUnder, documentsOf, idsForms, isClaimKey, joinClaims, mapSightings, partClaims, newClaimKey, parseClaims, readClaims, scopesOf, splitCharacters, supportedBy, validClaim, type Claim } from './claims'
import { cleanTag } from './tags'
import { cleanIds, IDS_LENGTH_MAX, IDS_MAX } from './ids'

// A claim without its key, which a test names only where the key matters.
type Stated = Omit<Claim, 'key'>
const claim = (kind: Claim['kind'], value: string, data: Claim['data'] = null, links: Partial<Pick<Claim, 'sightings' | 'under'>> = {}): Stated => ({ kind, value, data, sightings: [], under: [], ...links })
const keyed = (claims: Stated[], prefix = 'base'): Claim[] => claims.map((item, index) => ({ key: `${prefix}${String(index).padStart(8 - prefix.length, '0')}`, ...item }))
const stated = ({ key, ...rest }: Claim): Stated => rest
const form = (entries: [string, string][]) => { const data = new FormData(); for (const [name, value] of entries) data.append(name, value); return data }
// What a route acts on: the claims to store, or the error that stops it.
const read = (entries: [string, string][], base: Stated[] = []) => {
  const { claims, error } = readClaims(form(entries), [], keyed(base))
  return error ? { error } : { claims: claims.map(stated) }
}
const valid = (item: Stated) => validClaim({ key: 'abcd1234', ...item })

describe('descriptions', () => {
  test('several sequences are split, cleaned and kept in order', () => {
    expect(read([['ids', '⿰木木, ⿱木木'], ['ids', '⿰木水']])).toEqual({ claims: [claim('ids', '⿰木木'), claim('ids', '⿱木木'), claim('ids', '⿰木水')] })
  })

  test('more sequences than a record holds are refused', () => {
    expect(read([['ids', Array.from({ length: IDS_MAX + 1 }, (_, i) => `⿰木${String.fromCodePoint(0x4e00 + i)}`).join(' ')]])).toEqual({ error: 'ids' })
    expect(read([['ids', Array.from({ length: IDS_MAX }, (_, i) => `⿰木${String.fromCodePoint(0x4e00 + i)}`).join(' ')]])).toHaveProperty('claims')
  })

  test('a sequence past the length limit is refused', () => {
    expect(read([['ids', `⿰木${'木'.repeat(IDS_LENGTH_MAX)}`]])).toEqual({ error: 'ids' })
  })

  test('a record\'s forms keep one per normalized description, each with its own layout', () => {
    const layout = { '0': [1, 0, 0, 1, 40, 0] }
    const forms = idsForms(keyed([claim('ids', '⿰亻木'), claim('ids', '⿱日木', { layout }), claim('ids', '⿱日木', { layout })]))
    expect(forms).toEqual([{ ids: '⿰亻木', layout: null }, { ids: '⿱日木', layout }])
  })

  test('a form without the field keeps the record\'s sequences', () => {
    const base = [claim('ids', '⿰木木')]
    expect(read([], base)).toEqual({ claims: base })
    expect(read([['ids', '']], base)).toEqual({ claims: [] })
  })
})

describe('encodings', () => {
  test('rows pair a set with a code and drop empty and repeated rows', () => {
    const result = read([['encodings_present', '1'], ['encoding_charset', 'unicode'], ['encoding_code', 'U+5D20'], ['encoding_charset', 'big5'], ['encoding_code', '  A140 '], ['encoding_charset', 'unicode'], ['encoding_code', 'U+5D20'], ['encoding_charset', 'gb2312'], ['encoding_code', '']])
    expect(result).toEqual({ claims: [claim('encoding', 'U+5D20', { charset: 'unicode' }), claim('encoding', 'A140', { charset: 'big5' })] })
  })

  test('a code without a set is refused', () => {
    expect(read([['encoding_charset', ''], ['encoding_code', 'U+5D20']])).toEqual({ error: 'encodings' })
  })

  test('an empty list clears the record\'s codes', () => {
    expect(read([['encodings_present', '1']], [claim('encoding', 'U+5D20', { charset: 'unicode' })])).toEqual({ claims: [] })
  })

  test('columns of different lengths are refused', () => {
    expect(read([['encoding_charset', 'big5'], ['encoding_code', 'A140'], ['encoding_code', 'A141']])).toEqual({ error: 'encodings' })
  })

  test('a code or set name that is too long, or a custom set name with a bar, is refused', () => {
    expect(read([['encoding_charset', 'unicode'], ['encoding_code', 'U'.repeat(CLAIM_LIMITS.encoding.length + 1)]])).toEqual({ error: 'encodings' })
    expect(read([['encoding_charset', 'x'.repeat(41)], ['encoding_code', 'A']])).toEqual({ error: 'encodings' })
    expect(read([['encoding_charset', 'my|set'], ['encoding_code', 'A']])).toEqual({ error: 'encodings' })
    expect(read([['encoding_charset', 'my set'], ['encoding_code', 'A']])).toEqual({ claims: [claim('encoding', 'A', { charset: 'my set' })] })
  })

  test('more codes than a record holds are refused', () => {
    const rows = Array.from({ length: CLAIM_LIMITS.encoding.max + 1 }, (_, i): [string, string][] => [['encoding_charset', 'unicode'], ['encoding_code', `U+${(0x5d20 + i).toString(16)}`]]).flat()
    expect(read(rows)).toEqual({ error: 'encodings' })
  })
})

describe('documents', () => {
  const row = (doc: string, page = '', url = ''): [string, string][] => [['document_number', doc], ['document_page', page], ['document_url', url]]

  test('normalizes document numbers, skips blank rows, keeps distinct pages/URLs and drops exact duplicates', () => {
    const pdf = 'https://www.unicode.org/L2/L2025/25056-uax45-3-abbreviated%20ideographs.pdf'
    const result = read([
      ['documents_present', '1'],
      ...row('l2/25-056', '12', pdf),
      ...row('L2/25-056', '12', pdf),
      ...row('L2/25-056', '12', ''),
      ...row('L2/25-056', '15', ''),
      ...row('irg n2850r', '', ''),
      ...row('WG2N5234', '3', ''),
      ...row('', '', ''),
    ])
    expect(result).toEqual({
      claims: [
        claim('document', 'L2/25-056', { page: '12', url: pdf }),
        claim('document', 'L2/25-056', { page: '12' }),
        claim('document', 'L2/25-056', { page: '15' }),
        claim('document', 'IRG N2850R'),
        claim('document', 'WG2 N5234', { page: '3' }),
      ],
    })
    expect(documentsOf(keyed(result.claims!))).toEqual([
      { doc: 'L2/25-056', page: '12', url: pdf },
      { doc: 'L2/25-056', page: '12', url: null },
      { doc: 'L2/25-056', page: '15', url: null },
      { doc: 'IRG N2850R', page: null, url: null },
      { doc: 'WG2 N5234', page: '3', url: null },
    ])
  })

  test('an empty list clears documents, and omitting the fields preserves existing ones', () => {
    const base = [claim('document', 'L2/25-056', { page: '4' })]
    expect(read([], base)).toEqual({ claims: base })
    expect(read([['documents_present', '1']], base)).toEqual({ claims: [] })
  })

  test('rejects invalid document numbers, overlong pages, non-http(s) URLs, mismatched columns and too many rows', () => {
    expect(read([['documents_present', '1'], ...row('not-a-doc')])).toEqual({ error: 'documents' })
    expect(read([['documents_present', '1'], ...row('', '12')])).toEqual({ error: 'documents' })
    expect(read([['documents_present', '1'], ...row('L2/25-056', 'x'.repeat(81))])).toEqual({ error: 'documents' })
    expect(read([['documents_present', '1'], ...row('L2/25-056', '', 'javascript:alert(1)')])).toEqual({ error: 'documents' })
    expect(read([['documents_present', '1'], ...row('L2/25-056', '', 'ftp://example.com/doc.pdf')])).toEqual({ error: 'documents' })
    expect(read([['documents_present', '1'], ['document_number', 'L2/25-056'], ['document_page', '1'], ['document_page', '2']])).toEqual({ error: 'documents' })
    const tooMany = Array.from({ length: CLAIM_LIMITS.document.max + 1 }, (_, i) => row(`L2/25-${String(i).padStart(3, '0')}`)).flat()
    expect(read([['documents_present', '1'], ...tooMany])).toEqual({ error: 'documents' })
  })

  test('returns typed draft rows when document validation fails', () => {
    const draft = readClaims(form([['documents_present', '1'], ...row('bad-doc', '7', 'https://example.com/a.pdf')]), [])
    expect(draft.error).toBe('documents')
    expect(draft.claims.map(stated)).toEqual([claim('document', 'bad-doc', { page: '7', url: 'https://example.com/a.pdf' })])
  })

  test('validates stored document claims strictly and preserves claim keys by doc + page', () => {
    expect(valid(claim('document', 'L2/25-056'))).toBe(true)
    expect(valid(claim('document', 'IRG N2850', { page: '5', url: 'https://example.com/irg.pdf' }))).toBe(true)
    expect(valid(claim('document', 'l2/25-056'))).toBe(false)
    expect(valid(claim('document', 'L2/25-056', {}))).toBe(false)
    expect(valid(claim('document', 'L2/25-056', { page: '' }))).toBe(false)
    expect(valid(claim('document', 'L2/25-056', { page: 'x'.repeat(81) }))).toBe(false)
    expect(valid(claim('document', 'L2/25-056', { url: 'ftp://example.com/x.pdf' }))).toBe(false)
    expect(valid(claim('document', 'L2/25-056', { page: '1', extra: true }))).toBe(false)
    expect(valid(claim('document', 'L2/25-056', null, { under: ['mean0001'] }))).toBe(false)

    const pdf = 'https://www.unicode.org/L2/L2025/25056.pdf'
    const base = keyed([claim('document', 'L2/25-056', { page: '4', url: pdf }), claim('document', 'L2/25-056', { page: '9' })])
    const kept = readClaims(form([['documents_present', '1'], ...row('L2/25-056', '9'), ...row('L2/25-056', '4', pdf)]), [], base)
    expect(kept.error).toBeNull()
    expect(kept.claims.map(item => [item.key, item.data?.page])).toEqual([[base[1].key, '9'], [base[0].key, '4']])
  })
})

describe('related characters', () => {
  const row = (character: string, relationship = 'variant', difference = '', evidence = ''): [string, string][] => [['related_character', character], ['related_relationship', relationship], ['related_difference', difference], ['related_evidence', evidence]]

  test('rows become relations with only the text they carry', () => {
    expect(read([['related_characters_present', '1'], ...row('木', 'variant', 'a stroke'), ...row('林', 'sound')])).toEqual({
      claims: [claim('relation', '木', { relationship: 'variant', difference: 'a stroke' }), claim('relation', '林', { relationship: 'sound' })],
    })
  })

  test('an empty character, unknown relationship, long text or too many rows are refused', () => {
    // A record's code is kept in its one written form; four 千字文 digits stay the characters they are.
    expect(read([['related_characters_present', '1'], ...row(' r+00a1 '), ...row('Ｒ＋00A2'), ...row('天天盈地')])).toEqual({ claims: [claim('relation', 'R+00A1', { relationship: 'variant' }), claim('relation', 'R+00A2', { relationship: 'variant' }), claim('relation', '天天盈地', { relationship: 'variant' })] })
    expect(read([['related_characters_present', '1'], ...row('  ')])).toEqual({ error: 'relatedCharacters' })
    expect(read([['related_characters_present', '1'], ...row('木', 'invented')])).toEqual({ error: 'relatedCharacters' })
    expect(read([['related_characters_present', '1'], ...row('木', 'variant', 'x'.repeat(5001))])).toEqual({ error: 'relatedCharacters' })
    expect(read([['related_characters_present', '1'], ...row('木', 'variant', '', 'x'.repeat(5001))])).toEqual({ error: 'relatedCharacters' })
    expect(read([['related_characters_present', '1'], ...Array.from({ length: CLAIM_LIMITS.relation.max + 1 }, () => row('木')).flat()])).toEqual({ error: 'relatedCharacters' })
  })

  test('a row beside a column of another length is refused', () => {
    expect(read([['related_characters_present', '1'], ...row('木'), ['related_evidence', 'extra']])).toEqual({ error: 'relatedCharacters' })
  })

  test('a relation rests on the sightings its row names', () => {
    const result = read([['related_characters_present', '1'], ['related_key', 'rel00001'], ['sightings.rel00001', '7'], ['sightings.rel00001', '3'], ['sightings.rel00001', '7'], ['sightings.rel00001', 'x'], ...row('木')])
    expect(result).toEqual({ claims: [claim('relation', '木', { relationship: 'variant' }, { sightings: [3, 7] })] })
  })
})

describe('unification', () => {
  test('the character a record should be unified with is a relation', () => {
    const result = read([['related_characters_present', '1'], ['related_character', '木'], ['related_relationship', 'unifiable'], ['related_difference', ''], ['related_evidence', '']])
    expect(result).toEqual({ claims: [claim('relation', '木', { relationship: 'unifiable' })] })
  })
  test('an encoded character of the same shape and another origin is a homograph', () => {
    const result = read([['related_characters_present', '1'], ['related_character', '哦'], ['related_relationship', 'homograph'], ['related_difference', ''], ['related_evidence', '']])
    expect(result).toEqual({ claims: [claim('relation', '哦', { relationship: 'homograph' })] })
  })

  test('the former field is not read', () => {
    expect(read([['normalizes_to', '木']])).toEqual({ claims: [] })
  })
})

describe('variation sequences', () => {
  test('a registered sequence is stored in its canonical form, and none is its own value', () => {
    expect(read([['ivd_status', 'registered'], ['ivd_sequence', 'u+20000 e0100']])).toEqual({ claims: [claim('ivd', 'U+20000 U+E0100')] })
    expect(read([['ivd_status', 'none']])).toEqual({ claims: [claim('ivd', 'none')] })
    expect(read([['ivd_status', '']], [claim('ivd', 'none')])).toEqual({ claims: [] })
  })

  test('a malformed sequence, an unknown status, or a sequence beside "none" is refused', () => {
    expect(read([['ivd_status', 'registered'], ['ivd_sequence', 'U+20000']])).toEqual({ error: 'ivd' })
    expect(read([['ivd_status', 'registered'], ['ivd_sequence', 'U+20000 U+FE00']])).toEqual({ error: 'ivd' })
    expect(read([['ivd_status', 'registered'], ['ivd_sequence', '']])).toEqual({ error: 'ivd' })
    expect(read([['ivd_status', 'maybe']])).toEqual({ error: 'ivd' })
    expect(read([['ivd_status', 'none'], ['ivd_sequence', 'U+20000 U+E0100']])).toEqual({ error: 'ivd' })
  })
})

describe('doculects', () => {
  const doculect = (code: string, value: string) => claim('reading', value, { doculect: code })

  test('a reading keeps the doculect given beside it', () => {
    expect(read([['reading', 'ê'], ['reading_doculect', 'nan'], ['reading', 'tung'], ['reading_doculect', ''], ['reading', 'e5'], ['reading_doculect', '潮州話']]))
      .toEqual({ claims: [doculect('nan', 'ê'), claim('reading', 'tung'), doculect('潮州話', 'e5')] })
  })

  test('the same reading in two doculects is two readings', () => {
    expect(read([['reading', 'ki'], ['reading_doculect', 'ja'], ['reading', 'ki'], ['reading_doculect', 'ko'], ['reading', 'ki'], ['reading_doculect', 'ja']]))
      .toEqual({ claims: [doculect('ja', 'ki'), doculect('ko', 'ki')] })
  })

  test('a doculect list out of step, a long name or a control character is refused', () => {
    expect(read([['reading', 'a'], ['reading', 'b'], ['reading_doculect', 'nan']])).toMatchObject({ error: 'readings' })
    expect(read([['reading', 'a'], ['reading_doculect', 'x'.repeat(41)]])).toMatchObject({ error: 'readings' })
    expect(read([['reading', 'a'], ['reading_doculect', 'a\u0007b']])).toMatchObject({ error: 'readings' })
  })

  test('a stored reading carries only a doculect', () => {
    expect(valid(doculect('nan', 'ê'))).toBe(true)
    expect(valid(claim('reading', 'ê', { doculect: ' nan' }))).toBe(false)
    expect(valid(claim('reading', 'ê', { doculect: 'nan', extra: 1 }))).toBe(false)
    expect(valid(claim('reading', 'ê', { language: 'nan' }))).toBe(false)
  })
})

describe('readings, meanings and tags', () => {
  test('texts are deduplicated and limited', () => {
    expect(read([['reading', 'tung'], ['reading', ' tung '], ['reading', 'dong'], ['meaning', 'east']])).toEqual({ claims: [claim('reading', 'tung'), claim('reading', 'dong'), claim('meaning', 'east')] })
    expect(read([['reading', 'x'.repeat(CLAIM_LIMITS.reading.length + 1)]])).toEqual({ error: 'readings' })
    expect(read(Array.from({ length: CLAIM_LIMITS.reading.max + 1 }, (_, i): [string, string] => ['reading', `r${i}`]))).toEqual({ error: 'readings' })
  })

  test('tags split on separators, lose a leading hash and are bounded', () => {
    expect(read([['tags', '#IRG, IDS|new  IRG']])).toEqual({ claims: [claim('tag', 'IRG'), claim('tag', 'IDS'), claim('tag', 'new')] })
    expect(read([['tags', 'x'.repeat(41)]])).toEqual({ error: 'tags' })
    expect(read([['tags', Array.from({ length: CLAIM_LIMITS.tag.max + 1 }, (_, i) => `t${i}`).join(' ')]])).toEqual({ error: 'tags' })
  })

  test('a group the form does not carry is left as the record has it', () => {
    const base = [claim('reading', 'tung'), claim('tag', 'IRG'), claim('tag', 'hakka')]
    expect(read([['meaning', 'east']], base)).toEqual({ claims: [claim('reading', 'tung'), claim('meaning', 'east'), claim('tag', 'IRG'), claim('tag', 'hakka')] })
  })
})

describe('tags and legacy category forms', () => {
  const listed = [{ name: 'hakka', label: '客家語' }, { name: 'dialect', label: '方言字' }, { name: '近古字書', label: '近古字書' }, { name: 'renamed', label: '改名後' }]
  test('a name is kept, a label names its tag, and any other valid name is kept', () => {
    expect(cleanTag('hakka', listed)).toBe('hakka')
    expect(cleanTag('客家語', listed)).toBe('hakka')
    expect(cleanTag('方言字', listed)).toBe('dialect')
    expect(cleanTag('改名後', listed)).toBe('renamed')
    expect(cleanTag(' 近古字書 ', listed)).toBe('近古字書')
    expect(cleanTag('戶籍用字', listed)).toBe('戶籍用字')
    expect(cleanTag('#越南', listed)).toBe('越南')
    expect(cleanTag('x'.repeat(40), listed)).toBe('x'.repeat(40))
  })
  test('whitespace, separators, control characters and a long name are rejected', () => {
    for (const bad of ['', '  ', 'a b', 'a|b', 'a,b', 'a，b', 'a、b', 'a\u0000b', 'x'.repeat(41)]) expect(cleanTag(bad, listed)).toBeNull()
  })
  test('a form saves a typed label as its tag, merges tag & legacy genre fields, and keeps each tag once', () => {
    expect(read([['tags_present', '1'], ['tag', '戶籍用字'], ['tag', '戶籍用字'], ['tag', 'bad name']])).toEqual({ claims: [claim('tag', '戶籍用字')] })
    const typed = readClaims(form([['tags_present', '1'], ['tag', '客家語'], ['genre', 'hakka'], ['tags', '#改名後 戶籍用字']]), listed)
    expect(typed.claims.map(item => item.value)).toEqual(['hakka', 'renamed', '戶籍用字'])
    // A stored claim is checked for its shape: a label renamed later never makes it invalid.
    expect(valid(claim('tag', '戶籍用字'))).toBe(true)
    expect(valid(claim('tag', '客家語'))).toBe(true)
    expect(valid(claim('tag', 'a b'))).toBe(false)
  })
})

describe('stored claims', () => {
  test('a claim this app writes is valid, and a list with a bad or surplus claim is not parsed', () => {
    expect(valid(claim('encoding', 'U+5D20', { charset: 'unicode' }))).toBe(true)
    expect(valid(claim('encoding', 'U+5D20'))).toBe(false)
    expect(valid(claim('relation', '木', { relationship: 'nope' }))).toBe(false)
    expect(valid(claim('ivd', 'U+20000'))).toBe(false)
    expect(valid(claim('tag', 'not a tag'))).toBe(false)
    const stored = keyed([claim('reading', 'a')])
    expect(parseClaims(JSON.stringify(stored))).toEqual(stored)
    expect(parseClaims('{broken')).toBeNull()
    expect(parseClaims(keyed([claim('reading', 'a'), claim('reading', '')]))).toBeNull()
    expect(parseClaims(keyed(Array.from({ length: CLAIM_LIMITS.reading.max + 1 }, (_, i) => claim('reading', `r${i}`))))).toBeNull()
  })

  test('a stored claim has a key, a bounded list of distinct sightings and a scope its kind allows', () => {
    expect(validClaim(claim('reading', 'a'))).toBe(false)
    expect(validClaim({ key: 'Short', ...claim('reading', 'a') })).toBe(false)
    expect(valid(claim('reading', 'a', null, { sightings: [3, 7] }))).toBe(true)
    for (const sightings of [[0], [1.5], [3, 3], ['3'], Array.from({ length: CLAIM_SIGHTINGS_MAX + 1 }, (_, i) => i + 1)]) expect(valid(claim('reading', 'a', null, { sightings: sightings as number[] }))).toBe(false)
    expect(valid({ ...claim('reading', 'a'), sightings: undefined as unknown as number[] })).toBe(false)
    expect(valid(claim('reading', 'a', null, { under: ['mean0001'] }))).toBe(true)
    expect(valid(claim('reading', 'a', null, { under: ['mean0001', 'mean0001'] }))).toBe(false)
    expect(valid(claim('reading', 'a', null, { under: Array.from({ length: CLAIM_SCOPES_MAX + 1 }, (_, i) => `mean${String(i).padStart(4, '0')}`) }))).toBe(false)
    // A meaning and a code are facts of the whole record.
    expect(valid(claim('meaning', 'east', null, { under: ['mean0001'] }))).toBe(false)
    expect(valid(claim('encoding', 'U+5D20', { charset: 'unicode' }, { under: ['mean0001'] }))).toBe(false)
  })

  test('a stored list names each claim once and scopes only to its own meanings and readings', () => {
    const [meaning, reading] = keyed([claim('meaning', 'east'), claim('reading', 'tung')])
    const scoped = (item: Stated, key = 'rel00000'): Claim => ({ key, ...item })
    expect(parseClaims([meaning, reading, scoped(claim('relation', '東', { relationship: 'variant' }, { under: [meaning.key, reading.key] }))])).not.toBeNull()
    expect(parseClaims([meaning, scoped(claim('reading', 'dong', null, { under: [meaning.key] }))])).not.toBeNull()
    expect(parseClaims([meaning, { ...reading, key: meaning.key }])).toBeNull()
    expect(parseClaims([meaning, scoped(claim('relation', '東', { relationship: 'variant' }, { under: ['gone0000'] }))])).toBeNull()
    expect(parseClaims([reading, scoped(claim('reading', 'dong', null, { under: [reading.key] }))])).toBeNull()
  })

  test('characters keep their marks and variation selectors attached', () => {
    expect(splitCharacters('木𠀀󠄀x\u20DD')).toEqual(['木', '𠀀󠄀', 'x\u20DD'])
  })
})

describe('keys', () => {
  test('a key is eight lowercase letters and digits', () => {
    const keys = Array.from({ length: 200 }, newClaimKey)
    expect(keys.every(isClaimKey)).toBe(true)
    expect(new Set(keys).size).toBe(200)
    for (const bad of ['', 'abc', 'ABCD1234', 'abcd12345', 'abcd-123', 7, null]) expect(isClaimKey(bad)).toBe(false)
  })

  test('every claim a form states has a key of its own', () => {
    const { claims } = readClaims(form([['ids', '⿰木木 ⿱木木'], ['reading', 'tung'], ['meaning', 'east'], ['tags', 'a b'], ['related_characters_present', '1'], ['related_character', '木'], ['related_relationship', 'variant'], ['related_difference', ''], ['related_evidence', '']]), [])
    expect(claims).toHaveLength(7)
    expect(claims.every(item => isClaimKey(item.key))).toBe(true)
    expect(new Set(claims.map(item => item.key)).size).toBe(7)
  })

  test('a row keeps its key when its text, doculect or relationship is edited', () => {
    const base = keyed([claim('reading', 'tung', null, { sightings: [4] }), claim('meaning', 'east'), claim('relation', '木', { relationship: 'variant' })])
    const { claims, error } = readClaims(form([
      ['reading', 'tang'], ['reading_doculect', 'nan'], ['reading_key', base[0].key],
      ['meaning', 'east hill'], ['meaning_key', base[1].key],
      ['related_characters_present', '1'], ['related_character', '林'], ['related_relationship', 'unifiable'], ['related_difference', ''], ['related_evidence', ''], ['related_key', base[2].key],
    ]), [], base)
    expect(error).toBeNull()
    expect(claims.map(item => [item.key, item.value])).toEqual([[base[0].key, 'tang'], [base[1].key, 'east hill'], [base[2].key, '林']])
    // A keyed row's links are the ones its own fields give.
    expect(claims[0].sightings).toEqual([])
  })

  test('a row made in the browser keeps the key it was made with', () => {
    const { claims } = readClaims(form([['meaning', 'east'], ['meaning_key', 'new00001'], ['meaning', 'west'], ['meaning_key', '']]), [])
    expect(claims[0].key).toBe('new00001')
    expect(isClaimKey(claims[1].key)).toBe(true)
  })

  test('a claim stated again without a key continues the one the record holds', () => {
    const base = keyed([claim('ids', '⿰木木'), claim('ids', '⿱木木'), claim('reading', 'ki', { doculect: 'ja' }, { sightings: [2] }), claim('reading', 'ki', { doculect: 'ko' }), claim('encoding', 'A140', { charset: 'big5' }), claim('ivd', 'none'), claim('tag', 'hakka'), claim('tag', 'IRG')])
    const { claims } = readClaims(form([
      ['ids', '⿱木木 ⿰木水'], ['reading', 'ki'], ['reading_doculect', 'ko'], ['reading', 'ki'], ['reading_doculect', 'ja'],
      ['encodings_present', '1'], ['encoding_charset', 'cns11643'], ['encoding_code', 'A140'], ['encoding_charset', 'big5'], ['encoding_code', 'A140'],
      ['ivd_status', 'registered'], ['ivd_sequence', 'U+20000 U+E0100'], ['tags_present', '1'], ['tag', 'hakka'], ['tags', 'new IRG'],
    ]), [], base)
    const key = (kind: Claim['kind'], value: string, data?: string) => claims.find(item => item.kind === kind && item.value === value && (!data || Object.values(item.data ?? {}).includes(data)))!.key
    expect(key('ids', '⿱木木')).toBe(base[1].key)
    expect(base.map(item => item.key)).not.toContain(key('ids', '⿰木水'))
    expect(key('reading', 'ki', 'ko')).toBe(base[3].key)
    expect(key('reading', 'ki', 'ja')).toBe(base[2].key)
    expect(claims.find(item => item.key === base[2].key)!.sightings).toEqual([2])
    expect(key('encoding', 'A140', 'big5')).toBe(base[4].key)
    expect(base.map(item => item.key)).not.toContain(key('encoding', 'A140', 'cns11643'))
    // A kind a record holds once is the same claim whatever it now says.
    expect(key('ivd', 'U+20000 U+E0100')).toBe(base[5].key)
    expect(key('tag', 'hakka')).toBe(base[6].key)
    expect(key('tag', 'IRG')).toBe(base[7].key)
    expect(new Set(claims.map(item => item.key)).size).toBe(claims.length)
  })

  test('a key given twice, or one that names a claim of another kind, is not taken', () => {
    const base = keyed([claim('meaning', 'east')])
    const { claims } = readClaims(form([['reading', 'a'], ['reading_key', 'dup00001'], ['reading', 'b'], ['reading_key', 'dup00001'], ['reading', 'c'], ['reading_key', base[0].key]]), [], base)
    expect(claims.map(item => item.kind)).toEqual(['reading', 'reading', 'reading', 'meaning'])
    expect(claims[0].key).toBe('dup00001')
    expect(new Set(claims.map(item => item.key)).size).toBe(4)
    expect(claims[3].key).toBe(base[0].key)
  })
})

describe('scopes', () => {
  const related = (character: string, key: string): [string, string][] => [['related_character', character], ['related_relationship', 'usage'], ['related_difference', ''], ['related_evidence', ''], ['related_key', key]]

  test('rows of one form name each other: a relation under a meaning and a reading, a reading under a meaning', () => {
    const { claims, error } = readClaims(form([
      ['meaning', 'a boastful person'], ['meaning_key', 'mean0001'], ['meaning', 'east'], ['meaning_key', 'mean0002'],
      ['reading', 'kua'], ['reading_key', 'read0001'], ['under.read0001', 'mean0001'],
      ['related_characters_present', '1'], ...related('侉', 'rela0001'), ...related('東', 'rela0002'),
      ['under.rela0001', 'mean0001'], ['under.rela0001', 'read0001'], ['under.rela0002', 'mean0002'],
    ]), [])
    expect(error).toBeNull()
    const [reading, first, second, 侉, 東] = claims
    expect(reading.under).toEqual([first.key])
    expect(侉.under).toEqual([first.key, reading.key])
    expect(東.under).toEqual([second.key])
    // Read from the other side.
    expect(claimsUnder(claims, first.key).map(item => item.value)).toEqual(['kua', '侉'])
    expect(claimsUnder(claims, second.key).map(item => item.value)).toEqual(['東'])
    expect(scopesOf(claims, 侉).map(item => item.value)).toEqual(['a boastful person', 'kua'])
    expect(parseClaims(claims)).toEqual(claims)
  })

  test('a name for no claim, or for a claim that cannot be a scope, is refused', () => {
    const base = keyed([claim('meaning', 'east'), claim('reading', 'tung'), claim('tag', 'IRG')])
    const [meaning, reading, tag] = base.map(item => item.key)
    const under = (target: string, kind: 'reading' | 'related' = 'related'): [string, string][] => kind === 'reading'
      ? [['reading', 'tung'], ['reading_key', reading], ['under.' + reading, target]]
      : [['related_characters_present', '1'], ...related('東', 'rela0001'), ['under.rela0001', target]]
    expect(readClaims(form(under(meaning)), [], base).error).toBeNull()
    expect(readClaims(form(under(reading)), [], base).error).toBeNull()
    expect(readClaims(form(under(meaning, 'reading')), [], base).error).toBeNull()
    expect(readClaims(form(under('nosuch00')), [], base).error).toBe('links')
    expect(readClaims(form(under('not a key')), [], base).error).toBe('links')
    expect(readClaims(form(under(tag)), [], base).error).toBe('links')
    // A reading holds under a meaning, not under itself or another reading; a relation not under a relation.
    expect(readClaims(form(under(reading, 'reading')), [], base).error).toBe('links')
    expect(readClaims(form([['related_characters_present', '1'], ...related('東', 'rela0001'), ...related('侉', 'rela0002'), ['under.rela0001', 'rela0002']]), [], base).error).toBe('links')
    // A meaning has no scope, whatever the form sends for it.
    expect(readClaims(form([['meaning', 'east'], ['meaning_key', meaning], ['under.' + meaning, reading]]), [], base).error).toBe('links')
  })

  test('a scope that is removed leaves every claim that held under it, in the same read', () => {
    const base = keyed([claim('reading', 'tung'), claim('meaning', 'east'), claim('meaning', 'hill')])
    const [reading, east, hill] = base.map(item => item.key)
    base[0].under = [east, hill]
    base.push({ key: 'rela0001', ...claim('relation', '東', { relationship: 'usage' }, { under: [reading, east] }) })
    // The form carries the meanings alone, and the readings and relations stay as the record has them.
    const kept = readClaims(form([['meaning', 'hill'], ['meaning_key', hill]]), [], base)
    expect(kept.error).toBeNull()
    expect(kept.claims.map(item => [item.value, item.under])).toEqual([['tung', [hill]], ['hill', []], ['東', [reading]]])
    // A removed row and what was under it travel in one form.
    const both = readClaims(form([['readings_present', '1'], ['meanings_present', '1'], ['related_characters_present', '1'], ...related('東', 'rela0001'), ['under.rela0001', reading], ['under.rela0001', east]]), [], base)
    expect(both).toEqual({ error: null, claims: [{ ...base[3], under: [] }] })
  })

  test('a row left empty or left out as a repeat is not a scope, and the repeat means the row that is kept', () => {
    const { claims, error } = readClaims(form([
      ['meaning', ''], ['meaning_key', 'mean0001'], ['meaning', 'east'], ['meaning_key', 'mean0002'], ['meaning', 'east'], ['meaning_key', 'mean0003'],
      ['related_characters_present', '1'], ...related('東', 'rela0001'), ['under.rela0001', 'mean0001'], ['under.rela0001', 'mean0003'], ['under.rela0001', 'mean0002'],
    ]), [])
    expect(error).toBeNull()
    expect(claims.map(item => [item.key, item.under])).toEqual([['mean0002', []], ['rela0001', ['mean0002']]])
  })

  test('a claim names a bounded number of sightings and scopes', () => {
    const many = (name: string, values: string[]): [string, string][] => values.map(value => [name, value])
    const sightings = Array.from({ length: CLAIM_SIGHTINGS_MAX + 1 }, (_, i) => String(i + 1))
    expect(readClaims(form([['meaning', 'east'], ['meaning_key', 'mean0001'], ...many('sightings.mean0001', sightings.slice(1))]), []).error).toBeNull()
    expect(readClaims(form([['meaning', 'east'], ['meaning_key', 'mean0001'], ...many('sightings.mean0001', sightings)]), []).error).toBe('links')
  })

  test('sightings are renamed or dropped together, and read from the sighting', () => {
    const claims = keyed([claim('reading', 'a', null, { sightings: [1, 2, 3] }), claim('meaning', 'b', null, { sightings: [3] }), claim('tag', 'c')])
    const mapped = mapSightings(claims, id => id === 2 ? null : id === 3 ? 10 : 30)
    expect(mapped.map(item => item.sightings)).toEqual([[10, 30], [10], []])
    expect(mapped[2]).toBe(claims[2])
    expect(supportedBy(mapped, 10).map(item => item.value)).toEqual(['a', 'b'])
  })
})

test('preserves compatibility grass forms in the IDS, component roles and layout', () => {
  const raw = '⿰艹艹', ids = '⿰艹\uFE00艹\uFE01'
  const layout = { '0': [1, 0, 0, 1, 40, 0] }
  const composition = { ids: raw, parts: ['艹', '艹'], roles: ['semantic', 'phonetic'], formation: null }
  const result = read([['ids', raw], ['layout_ids', raw], ['layout', JSON.stringify(layout)], ['composition', JSON.stringify(composition)]])
  expect(result.claims?.find(c => c.kind === 'ids')).toMatchObject({ value: ids, data: { layout } })
  expect(result.claims?.find(c => c.kind === 'composition')).toMatchObject({ value: ids, data: { parts: ['艹\uFE00', '艹\uFE01'], roles: composition.roles } })
})

test('preserves UCV compatibility spellings along with nested selections', () => {
  expect(cleanIds('⿰歹北')).toEqual('⿰歹\uFE00北\uFE01')
  for (const ids of ['⿰半\u{E0101}肖\u{E0100}', '⿰査舍', '⿱&GW-u51ab-01;木']) {
    expect(cleanIds(ids)).toBe(ids)
  }
})

describe('joining a duplicate', () => {
  const make = (kind: Claim['kind'], value: string, key: string, links: Partial<Pick<Claim, 'sightings' | 'under' | 'data'>> = {}): Claim => ({ key, kind, value, data: links.data ?? null, sightings: links.sightings ?? [], under: links.under ?? [] })

  test('a claim both records state is kept once and rests on the sightings of both', () => {
    const kept = [make('ids', '⿱赤相', 'aaaaaaaa'), make('meaning', 'fish', 'mmmmmmmm', { sightings: [1] }), make('reading', 'sou', 'rrrrrrrr', { sightings: [1], under: ['mmmmmmmm'], data: { doculect: 'ja' } })]
    const joining = [make('ids', '⿱赤相', 'bbbbbbbb'), make('meaning', 'fish', 'mmmmmmmm', { sightings: [2] }), make('reading', 'sou', 'rrrrrrrr', { sightings: [2], under: ['mmmmmmmm'], data: { doculect: 'ja' } })]
    const { claims, added } = joinClaims(kept, joining)
    expect(added).toEqual([])
    expect(claims).toEqual([kept[0], { ...kept[1], sightings: [1, 2] }, { ...kept[2], sightings: [1, 2] }])
  })

  test('other claims are added with their scopes, under a new key where theirs is taken', () => {
    const kept = [make('ids', '⿰木木', 'aaaaaaaa'), make('meaning', 'grove', 'mmmmmmmm')]
    const joining = [make('ids', '⿰木林', 'bbbbbbbb'), make('meaning', 'wood', 'mmmmmmmm', { sightings: [7] }), make('reading', 'rin', 'rrrrrrrr', { under: ['mmmmmmmm'] }), make('reading', 'rin', 'ssssssss', { sightings: [8] })]
    const { claims, added } = joinClaims(kept, joining)
    const wood = claims.find(claim => claim.value === 'wood')!
    expect(wood.key).not.toBe('mmmmmmmm')
    expect(added).toEqual(['bbbbbbbb', wood.key, 'rrrrrrrr'])
    expect(claims.find(claim => claim.value === 'rin')).toEqual(make('reading', 'rin', 'rrrrrrrr', { sightings: [8], under: [wood.key] }))
    expect(parseClaims(claims)).toEqual(claims)
  })

  test('a kind that is full takes no more, and the list stays one the app writes', () => {
    const kept = [make('ivd', 'none', 'aaaaaaaa')]
    const { claims, added } = joinClaims(kept, [make('ivd', 'U+4E00 U+E0100', 'bbbbbbbb')])
    expect(claims).toEqual(kept)
    expect(added).toEqual([])
  })

  test('a claim comes only with a scope it holds under, and a full list of claims takes no longer links', () => {
    const meanings = Array.from({ length: CLAIM_LIMITS.meaning.max }, (_, index) => make('meaning', `m${index}`, `m${String(index).padStart(7, '0')}`))
    const joined = joinClaims(meanings, [make('meaning', 'one more', 'nnnnnnnn'), make('reading', 'rin', 'rrrrrrrr', { under: ['nnnnnnnn'] }), make('reading', 'free', 'ssssssss')])
    expect(joined.added).toEqual(['ssssssss'])
    const relations = (last: number) => [make('meaning', 'x'.repeat(480), 'mmmmmmmm'), ...Array.from({ length: 14 }, (_, index) => make('relation', '木', `r${String(index).padStart(7, '0')}`, { data: { relationship: 'variant', difference: 'y'.repeat(index === 13 ? last : 5000) } }))]
    const long = relations(CLAIMS_LENGTH_MAX - 10 - JSON.stringify(relations(0)).length)
    expect(JSON.stringify(long).length).toBe(CLAIMS_LENGTH_MAX - 10)
    expect(parseClaims(long)).toEqual(long)
    const full = joinClaims(long, [make('meaning', 'x'.repeat(480), 'bbbbbbbb', { sightings: Array.from({ length: 20 }, (_, index) => 1000 + index) })])
    expect(JSON.stringify(full.claims).length).toBeLessThanOrEqual(CLAIMS_LENGTH_MAX)
    expect(parseClaims(full.claims)).toEqual(full.claims)
  })

  test('parting strips the sightings that leave and the added claims that rested only on them', () => {
    const claims = [make('meaning', 'grove', 'mmmmmmmm', { sightings: [1, 2] }), make('meaning', 'wood', 'nnnnnnnn', { sightings: [2] }), make('reading', 'rin', 'rrrrrrrr', { sightings: [1], under: ['nnnnnnnn'] }), make('ids', '⿰木林', 'bbbbbbbb')]
    expect(partClaims(claims, new Set([2]), { added: ['nnnnnnnn', 'rrrrrrrr', 'bbbbbbbb'], scoped: [] })).toEqual([make('meaning', 'grove', 'mmmmmmmm', { sightings: [1] }), make('reading', 'rin', 'rrrrrrrr', { sightings: [1] })])
  })

  test('what two duplicates gave stays until the last of them parts', () => {
    const kept = [make('ids', '⿰木木', 'aaaaaaaa')]
    const b = [make('reading', 'rin', 'bbbbbbbb')], c = [make('reading', 'rin', 'cccccccc')]
    const first = joinClaims(kept, b), second = joinClaims(first.claims, c)
    const merged = { added: [...first.added, ...second.added], scoped: [] }
    expect(partClaims(second.claims, new Set(), merged, [c])).toEqual(second.claims)
    expect(partClaims(second.claims, new Set(), merged)).toEqual(kept)
  })

  test('a scope a duplicate gave a claim leaves with it', () => {
    const kept = [make('meaning', 'one', 'mmmmmmmm'), make('meaning', 'two', 'nnnnnnnn'), make('reading', 'rin', 'rrrrrrrr', { under: ['mmmmmmmm'] })]
    const b = [make('meaning', 'two', 'xxxxxxxx'), make('reading', 'rin', 'yyyyyyyy', { under: ['xxxxxxxx'] })]
    const joined = joinClaims(kept, b)
    expect(joined.claims[2].under).toEqual(['mmmmmmmm', 'nnnnnnnn'])
    expect(joined.scoped).toEqual(['rrrrrrrr>nnnnnnnn'])
    expect(partClaims(joined.claims, new Set(), joined, [b])).toEqual(joined.claims)
    expect(partClaims(joined.claims, new Set(), joined)).toEqual(kept)
  })
})

describe('headless 鬼 normalization', () => {
  test('readClaims normalizes ⿱田⿺儿厶 to ⿷⿱田儿厶, deduplicates both, and carries layout from raw layout_ids', () => {
    const result = read([
      ['ids', '⿰云⿱田⿺儿厶'],
      ['ids', '⿰云⿷⿱田儿厶'],
      ['layout_ids', '⿰云⿱田⿺儿厶'],
      ['layout', JSON.stringify({ '0': [1, 0, 0, 1, 12, 0], '1.0': [1, 0, 0, 1, 8, 0] })],
    ])
    // Path 0 (云) carries over; path 1.0 (田 in ⿱田⿺儿厶 vs ⿱田儿 in ⿷⿱田儿厶) is dropped rather than misapplied.
    expect(result).toEqual({ claims: [claim('ids', '⿰云⿷⿱田儿厶', { layout: { '0': [1, 0, 0, 1, 12, 0] } })] })
  })

  test('parseClaims keeps two claims of one spelling that hold their own layouts', () => {
    const claim = (key: string, x: number) => ({ key, kind: 'ids', value: '⿰木木', data: { layout: { '0': [1, 0, 0, 1, x, 0] } }, sightings: [], under: [] })
    expect(parseClaims([claim('aaaaaaaa', 10), claim('bbbbbbbb', 20)])?.map(({ data }) => data)).toEqual([{ layout: { '0': [1, 0, 0, 1, 10, 0] } }, { layout: { '0': [1, 0, 0, 1, 20, 0] } }])
  })

  test('parseClaims upgrades legacy snapshots containing ⿱田⿺儿厶, carries valid layout, and merges sightings on dedup', () => {
    const legacy = [
      { key: 'aaaaaaaa', kind: 'ids', value: '⿰云⿱田⿺儿厶', data: { layout: { '0': [1, 0, 0, 1, 10, 0], '1.1.0': [1, 0, 0, 1, 5, 0] } }, sightings: [1], under: [] },
      { key: 'bbbbbbbb', kind: 'ids', value: '⿰云⿷⿱田儿厶', data: null, sightings: [2], under: [] },
      { key: 'cccccccc', kind: 'composition', value: '⿰云⿱田⿺儿厶', data: { parts: ['云', '⿱田⿺儿厶'], roles: ['phonetic', 'semantic'], formation: null }, sightings: [], under: [] },
    ]
    const parsed = parseClaims(legacy)
    expect(parsed).not.toBeNull()
    expect(parsed!.filter(c => c.kind === 'ids')).toEqual([
      { key: 'aaaaaaaa', kind: 'ids', value: '⿰云⿷⿱田儿厶', data: { layout: { '0': [1, 0, 0, 1, 10, 0] } }, sightings: [1, 2], under: [] },
    ])
    expect(parsed!.find(c => c.kind === 'composition')).toEqual({
      key: 'cccccccc', kind: 'composition', value: '⿰云⿷⿱田儿厶', data: { parts: ['云', '⿷⿱田儿厶'], roles: ['phonetic', 'semantic'], formation: null }, sightings: [], under: [],
    })
  })
})

describe('creators', () => {
  test('rows name who made the character, drop empty and repeated rows and keep their evidence', () => {
    expect(read([['creators_present', '1'], ['creator', ' 陸貫一 '], ['creator_key', 'aaaaaaa1'], ['sightings.aaaaaaa1', '7'], ['creator', ''], ['creator_key', 'aaaaaaa2'], ['creator', '陸貫一'], ['creator_key', 'aaaaaaa3'], ['creator', 'Lu  Guanyi'], ['creator_key', 'aaaaaaa4']]))
      .toEqual({ claims: [claim('creator', '陸貫一', null, { sightings: [7] }), claim('creator', 'Lu Guanyi')] })
  })

  test('two spellings of one name are one claim that rests on the evidence of both', () => {
    expect(read([['creator', 'Ａlice'], ['creator_key', 'aaaaaaa1'], ['sightings.aaaaaaa1', '1'], ['creator', 'Alice'], ['creator_key', 'aaaaaaa2'], ['sightings.aaaaaaa2', '2']]))
      .toEqual({ claims: [claim('creator', 'Ａlice', null, { sightings: [1, 2] })] })
  })

  test('a name with a bar, or more names than a record holds, is refused', () => {
    expect(read([['creator', '陸|貫一']])).toEqual({ error: 'creators' })
    expect(read(Array.from({ length: CLAIM_LIMITS.creator.max + 1 }, (_, index): [string, string] => ['creator', `甲${index}`]))).toEqual({ error: 'creators' })
    expect(valid(claim('creator', '陸貫一'))).toBe(true)
    expect(valid(claim('creator', '陸\n貫一'))).toBe(false)
  })

  test('an empty list clears the record\'s creators, and a form without the field keeps them', () => {
    expect(read([['creators_present', '1']], [claim('creator', '陸貫一')])).toEqual({ claims: [] })
    expect(read([['ivd_status', '']], [claim('creator', '陸貫一')])).toEqual({ claims: [claim('creator', '陸貫一')] })
  })
})

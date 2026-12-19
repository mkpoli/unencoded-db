import { describe, expect, test } from 'bun:test'
import { newClaim } from '$lib/claims'
import { assimilationStructures } from '$lib/structure'
import { spellings } from './candidates'
import { createEntry, list, type EntryFields, type SightingFields, type StoredImage } from './entries'
import { createPerson } from './people'
import { openTestDb } from './testdb'

const described = (sequence: string): EntryFields => ({
  description: null,
  radical: null,
  strokes: null,
  claims: [newClaim('ids', sequence)],
})
const seen: SightingFields = {
  place: 'test',
  url: 'https://example.com',
  title: null,
  author: null,
  publisher: null,
  report_date: null,
  container: null,
  source_kind: null,
  publication_kind: null,
  volume: null,
  number: null,
  vias: [],
  closeness: null,
  original_date: null,
  page: null,
  contexts: null,
  style: null,
  types: null,
  quotes: null,
  note: null,
}
const image: StoredImage = { image_key: 'a.webp', image_type: 'image/webp', image_w: 100, image_h: 100, thumb_key: 't.webp', box: null }

describe('cross-script assimilation search in RCC', () => {
  test('assimilationStructures generates bounded cross-script structure keys', () => {
    expect(assimilationStructures('⿵門T')).toEqual(['⿵門丅', '⿵門丁', '⿵門ㄒ'])
    expect(assimilationStructures('⿵門丅')).toEqual(['⿵門T', '⿵門丁', '⿵門ㄒ'])
    expect(assimilationStructures('⿵門ㄒ')).toEqual(['⿵門T', '⿵門丅', '⿵門丁'])
    expect(assimilationStructures('⿰木ㄎ')).toEqual(['⿰木丂'])
    expect(assimilationStructures('⿹了丶')).toEqual(['⿹3丶'])
    expect(assimilationStructures('⿰彳卫')).toEqual(['⿰ㄔ卫', '⿰彳ヱ'])
    expect(assimilationStructures('⿰卜云')).toEqual(['⿰ト云'])
    expect(assimilationStructures('⿰舟カ')).toEqual(['⿰舟力'])
    expect(assimilationStructures('⿰木口')).toEqual(['⿰木ロ', '⿰木ㅁ', '⿰木ᄆ', '⿰木ᆷ'])
    expect(assimilationStructures('⿰木〸')).toEqual(['⿰木十'])
    expect(assimilationStructures('⿰木十')).toEqual(['⿰木〸'])
    expect(assimilationStructures('⿰木火')).toEqual([])
  })

  test('candidate spellings include assimilated structures and parts for duplicate lookup', () => {
    const tags = spellings('⿹3丶')
    expect(tags).toContain('p:⿹了丶')
    expect(tags).toContain('p:了')

    const weiTags = spellings('⿰彳ヱ')
    expect(weiTags).toContain('p:⿰彳卫')
    expect(weiTags).toContain('p:卫')
  })

  test('list finds cross-script assimilated IDS records', async () => {
    const { db } = openTestDb()
    const who = { actor: (await createPerson(db)).id, ip: null }

    await createEntry(db, described('⿵門T'), seen, [image], who)
    await createEntry(db, described('⿹了丶'), seen, [image], who)
    await createEntry(db, described('⿰彳ヱ'), seen, [image], who)
    await createEntry(db, described('⿰ト云'), seen, [image], who)

    const menHits = await list(db, { query: '⿵門丅' })
    expect(menHits!.tiles.map(e => e.ids)).toContain('⿵門T')

    const threeHits = await list(db, { query: '⿹3丶' })
    expect(threeHits!.tiles.map(e => e.ids)).toContain('⿹了丶')

    const weiHits = await list(db, { query: '⿰彳卫' })
    expect(weiHits!.tiles.map(e => e.ids)).toContain('⿰彳ヱ')

    const toHits = await list(db, { query: '⿰卜云' })
    expect(toHits!.tiles.map(e => e.ids)).toContain('⿰ト云')
  })
})

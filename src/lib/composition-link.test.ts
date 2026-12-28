import { expect, test } from 'bun:test'
import { isCompositionLink, isOwnLink } from './composition-link'

test('start and composition pages of IDS sites', () => {
  for (const link of [
    'https://zi.tools', 'https://zi.tools/', 'https://zi.tools:', 'http://www.zi.tools/', 'https://ZI.tools/#top',
    'https://zi.tools/?secondary=ids', 'https://zi.tools/secondary=ids', 'https://zi.tools/?secondary=ids&seq=%E2%BF%B0%E6%AD%BB%E6%89%81',
    'https://ids.mkpo.li', 'https://ids.mkpo.li/%E2%BF%B1%E4%BA%96%E4%BA%96', 'https://ids.mkpo.li/⿱亖亖',
  ]) expect(isCompositionLink(link), link).toBe(true)
})

test('character pages and other sites are ordinary links', () => {
  for (const link of [
    'https://zi.tools/zi/%E6%9D%B1', 'https://zi.tools/zi/%E2%BF%B0%E7%9F%B3%E5%8F%95?secondary=ids&seq=%E2%BF%B0%E7%9F%B3%E5%8F%95', 'https://zi.tools/ab/3DE7D',
    'https://example.test/?secondary=ids', 'https://notzi.tools/', 'https://han.mkpo.li/?c=5650', 'https://ids.mkpo.li/ucv?lang=en#ucv-22', 'zi.tools', '',
  ]) expect(isCompositionLink(link), link).toBe(false)
})

test('pages of this site and its short links', () => {
  for (const link of ['https://rare.glyphatlas.org', 'https://RARE.glyphatlas.org/ja/R+0001', 'http://www.rare.glyphatlas.org/', 'https://mkpo.li/r/1', 'https://mkpo.li/r']) expect(isOwnLink(link), link).toBe(true)
  for (const link of ['https://glyphatlas.org/', 'https://mkpo.li/read', 'https://example.test/?u=https://rare.glyphatlas.org', 'rare', '']) expect(isOwnLink(link), link).toBe(false)
})

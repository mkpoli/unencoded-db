import { describe, expect, test } from 'bun:test'
import { COMMUNITY_NAME, contactPage } from './community'

describe('community', () => {
  test('exports the community name', () => {
    expect(COMMUNITY_NAME).toBe('集字淵藪｜Glyphotheca')
  })

  test('maps supported locales directly and falls back to en', () => {
    for (const locale of ['en', 'ja', 'zh-Hans', 'zh-Hant', 'ko', 'vi']) {
      expect(contactPage(locale)).toBe(`https://glyphatlas.org/${locale}/contact`)
    }
    expect(contactPage('ru')).toBe('https://glyphatlas.org/en/contact')
    expect(contactPage('')).toBe('https://glyphatlas.org/en/contact')
  })
})

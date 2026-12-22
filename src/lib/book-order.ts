import { boxesOf } from './picture'

/** Sentinel for sightings without a parseable page number; sorts after all paged sightings in ASC order. */
export const UNPAGED = 999_999_999_999

/** Sentinel for sightings without a character crop box; sorts after boxed characters on the same page in ASC order. */
export const UNBOXED = 999_999_999

const VOL_UNIT = 10_000_000
const PAGE_MAX = 999_999
const VOL_MAX = 9_999
const COL_BUCKETS = 16
const ROW_SCALE = 9_999
const COL_UNIT = 10_000

const FULLWIDTH = /[\uFF01-\uFF5E]/g
const normalizeWidth = (text: string) =>
  text.replace(FULLWIDTH, ch => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))

const CN_DIGITS: Record<string, number> = {
  '〇': 0, '零': 0, '一': 1, '二': 2, '三': 3, '四': 4,
  '五': 5, '六': 6, '七': 7, '八': 8, '九': 9,
}

/** Parse a Chinese numeral (1..9999) such as 十二, 二十五, 廿三, 一百零三. Returns null when not valid. */
export function parseChineseNumeral(raw: string): number | null {
  const s = raw.trim()
  if (!s) return null
  // Pure positional digits like 一〇三 or 二五
  if (/^[〇零一二三四五六七八九]+$/.test(s)) {
    let n = 0
    for (const ch of s) n = n * 10 + CN_DIGITS[ch]
    return n > 0 && n <= 9999 ? n : null
  }
  if (!/^[〇零一二三四五六七八九十廿卅卌百千]+$/.test(s)) return null
  let total = 0
  let current = 0
  for (const ch of s) {
    if (ch in CN_DIGITS) {
      current = CN_DIGITS[ch]
    } else if (ch === '十') {
      total += (current || 1) * 10
      current = 0
    } else if (ch === '廿') {
      total += 20
      current = 0
    } else if (ch === '卅') {
      total += 30
      current = 0
    } else if (ch === '卌') {
      total += 40
      current = 0
    } else if (ch === '百') {
      total += (current || 1) * 100
      current = 0
    } else if (ch === '千') {
      total += (current || 1) * 1000
      current = 0
    }
  }
  total += current
  return total > 0 && total <= 9999 ? total : null
}

const ROMAN_VAL: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100 }

/** Parse a front-matter Roman numeral (1..399), returning null when invalid. */
function parseRomanNumeral(raw: string): number | null {
  const s = raw.toLowerCase()
  if (!/^(?:c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})$/.test(s) || !s) return null
  let total = 0
  for (let i = 0; i < s.length; i++) {
    const val = ROMAN_VAL[s[i]]
    const next = i + 1 < s.length ? ROMAN_VAL[s[i + 1]] : 0
    total += val < next ? -val : val
  }
  return total > 0 && total <= 399 ? total : null
}

/** Extract folio/half-page side offset immediately following a page number. */
function sideOffset(after: string): number {
  const trimmed = after.replace(/^[\s.,:;、，。]*(?:頁|页|丁|葉|叶|枚|面|葉目|丁目|p\.?|f\.?|fol\.?)?[\s]*/i, '')
  if (!trimmed) return 0
  if (/^(?:a(?![a-z])|r(?![a-z])|recto(?![a-z])|表|オ|ｵ|前|上|右)/i.test(trimmed)) return 1
  if (/^中/.test(trimmed)) return 2
  if (/^(?:b(?![a-z])|v(?![a-z])|verso(?![a-z])|裏|里|ウ|ｳ|後|后|下|左)/i.test(trimmed)) return 3
  return 0
}

const POS_VOL: Record<string, number> = { '上': 1, '中': 2, '下': 3 }

/** Extract an optional leading volume/juan number when a page specifier follows it. */
function extractVolume(text: string): { vol: number; rest: string } {
  // Prefix form: 巻2, 卷三, 冊1, Vol. 2, v. 3, 卷上
  const prefix = text.match(/^(?:(?:第\s*)?(?:卷|巻|冊|册|編|编|部)|vol\.?|v\.)\s*(\d{1,4}|[〇零一二三四五六七八九十廿卅卌百千]+|[上中下])(?:\s*[,.:;/\-、，\s]+|\s*(?=[第pPfF\d〇零一二三四五六七八九十廿卅卌百千]))([\s\S]+)$/i)
  if (prefix) {
    const rawVol = prefix[1]
    const rest = prefix[2].trim()
    const vol = /^\d+$/.test(rawVol)
      ? Number(rawVol)
      : rawVol in POS_VOL
        ? POS_VOL[rawVol]
        : parseChineseNumeral(rawVol)
    if (vol !== null && vol >= 1 && vol <= VOL_MAX && rest) return { vol, rest }
  }
  // Suffix form: 上巻 12, 下卷 第5頁
  const suffix = text.match(/^([上中下])\s*(?:卷|巻|冊|册|編|编)\s*[,.:;/\-、，\s]*([\s\S]+)$/)
  if (suffix && suffix[2].trim()) {
    return { vol: POS_VOL[suffix[1]], rest: suffix[2].trim() }
  }
  return { vol: 0, rest: text }
}

/**
 * Compute a monotonic integer sort key for a sighting's free-text `page` field so SQLite can
 * order sightings within a source by original volume, page/folio number, and recto/verso side
 * directly from an index without a temp B-tree.
 */
export function pageOrderOf(page: string | null | undefined): number {
  if (!page) return UNPAGED
  const normalized = normalizeWidth(page).trim()
  if (!normalized) return UNPAGED

  const { vol, rest } = extractVolume(normalized)

  // 1. Arabic page number (e.g. "12", "p. 12", "pp. 12-13", "第12頁", "12a", "12裏", "fol. 12v").
  const arabic = rest.match(/(\d{1,6})([\s\S]*)/)
  if (arabic) {
    const num = Number(arabic[1])
    if (num >= 0 && num <= PAGE_MAX) {
      return vol * VOL_UNIT + num * 10 + sideOffset(arabic[2])
    }
  }

  // 2. Chinese numeral (e.g. "第十二頁", "二十五", "十三裏", "廿五").
  const cn = rest.match(/([〇零一二三四五六七八九十廿卅卌百千]+)([\s\S]*)/)
  if (cn) {
    const num = parseChineseNumeral(cn[1])
    if (num !== null) {
      return vol * VOL_UNIT + num * 10 + sideOffset(cn[2])
    }
  }

  // 3. Front-matter Roman numeral (e.g. "p. iv", "pp. ii-iii", "xii"). Sorts before page 1.
  const roman = rest.match(/^(?:(?:pp?\.?|f\.?|fol\.?)\s*)?([ivxlc]+)(?=$|[\s\-–—,.;:/])([\s\S]*)$/i)
  if (roman) {
    const num = parseRomanNumeral(roman[1])
    if (num !== null) {
      return vol * VOL_UNIT - 10_000 + num * 10 + sideOffset(roman[2])
    }
  }

  return UNPAGED
}

/**
 * Compute an indexed character-position key within a page from the sighting's first crop box.
 * Uses traditional vertical book reading order (right-to-left columns, top-to-bottom within
 * each column). Sightings without a crop box return `UNBOXED` and sort after boxed items.
 */
export function charOrderOf(media: readonly { image_w: number; image_h: number; box: string | null }[]): number {
  const first = media[0]
  if (!first || !(first.image_w > 0 && first.image_h > 0) || !first.box) return UNBOXED
  const boxes = boxesOf(first.box)
  if (!boxes.length) return UNBOXED
  const [x, y, w, h] = boxes[0]
  const cx = Math.min(1, Math.max(0, (x + w / 2) / first.image_w))
  const cy = Math.min(1, Math.max(0, (y + h / 2) / first.image_h))
  const col = Math.min(COL_BUCKETS - 1, Math.max(0, Math.floor((1 - cx) * COL_BUCKETS)))
  const row = Math.round(cy * ROW_SCALE)
  return col * COL_UNIT + row
}

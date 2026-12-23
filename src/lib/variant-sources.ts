// Short badge labels and full provenance names for `han-variants` source IDs.

export const VARIANT_SOURCE_META: Record<string, { short: string; label: string }> = {
  rcc: { short: 'RCC', label: '珍字集覽 (RCC)' },
  'moedict-variants': { short: 'MOE', label: '教育部《異體字字典》' },
  cbeta: { short: 'CBETA', label: 'CBETA 缺字' },
  glyphwiki: { short: 'GW', label: 'GlyphWiki' },
  iwds: { short: 'IWDS', label: 'IRG IWDS' },
  unihan: { short: 'Unihan', label: 'Unihan' },
  'unicode-ucd': { short: 'UCD', label: 'Unicode UCD' },
  'cjkvi-variants': { short: 'CJKVI', label: 'CJKVI Variants' },
  yitizi: { short: 'Yitizi', label: 'Yitizi (nk2028)' },
  opencc: { short: 'OpenCC', label: 'OpenCC' },
  wikidata: { short: 'WD', label: 'Wikidata' },
  'mj-shrink-map': { short: 'MJ', label: 'MJ縮退マップ' },
  'mj-kanji': { short: 'MJ', label: 'MJ文字情報一覧表' },
  'hng-basic-data': { short: 'HNG', label: 'HNG' },
  'tongyong-guifan': { short: '規範', label: '通用规范汉字表' },
  nyukanseiji: { short: '入管', label: '入国管理局正字' },
  joyokanjihyo: { short: '常用', label: '常用漢字表' },
  doon: { short: '同音', label: '同音の漢字による書きかえ' },
  'cursive-glyphs': { short: '草書', label: 'Cursive Glyphs' },
  'moe-pua': { short: 'PUA', label: 'MOE PUA' },
  chd: { short: 'CHD', label: '電腦漢字字典（疑難字考釋・俗字叢考・大正大藏經等）' },
  xinhua12: { short: '新華', label: '《新華字典》第12版' },
  mcpdict: { short: '音典', label: '漢字音典 (MCPDict)' },
  hdic: { short: '古辭書', label: '古辭書（宋本玉篇・新撰字鏡・新修玉篇）' },
  'kip-sutian': { short: '台語', label: '教育部《臺灣台語常用詞辭典》異用字' },
  'classical-dicts': { short: '字書', label: '古典字書・韻書釋義（康熙・洪武・廣韻・說文等）' },
  'ids-input': { short: 'IDS', label: 'IDS Input（IRG撤回字構字式）' },
  'koryo-tripitaka': { short: '高麗藏', label: '《高麗大藏經異體字典》' },
  'glyph-atlas': { short: 'GA', label: 'Glyph Atlas 審訂字形組' },
}

const PRIORITY = [
  'rcc',
  'moedict-variants',
  'cbeta',
  'koryo-tripitaka',
  'glyphwiki',
  'iwds',
  'unihan',
  'cjkvi-variants',
  'mj-shrink-map',
  'mj-kanji',
  'yitizi',
  'opencc',
  'hng-basic-data',
  'chd',
  'hdic',
  'classical-dicts',
  'mcpdict',
  'glyph-atlas',
  'ids-input',
  'tongyong-guifan',
  'xinhua12',
  'kip-sutian',
  'joyokanjihyo',
  'nyukanseiji',
  'wikidata',
  'unicode-ucd',
]

export function primaryVariantSource(sources: readonly string[]): string | null {
  if (!sources.length) return null
  for (const id of PRIORITY) if (sources.includes(id)) return id
  return sources[0]
}

export function variantSourceBadge(sources: readonly string[], hop: 1 | 2): string {
  const primary = primaryVariantSource(sources)
  if (!primary) return hop === 2 ? '2°' : ''
  const short = VARIANT_SOURCE_META[primary]?.short ?? primary
  return sources.length > 1 ? `${short}+${sources.length - 1}` : short
}

export function variantSourceTitle(
  sources: readonly string[],
  note: string | undefined,
  hop: 1 | 2,
  twoHopLabel = '2-hop variant',
): string {
  if (!sources.length) return hop === 2 ? twoHopLabel : ''
  const names = sources.map(id => VARIANT_SOURCE_META[id]?.label ?? id).join(' · ')
  return note ? `${names} (${note})` : names
}

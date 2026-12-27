import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { buildWsIndex, lookupWs, parseWs2024ChartHtml, parseWs2024Tsv, parseWsArchiveTsv, parseWsChartHtml, rankWsHits, serializeWs2024Tsv, serializeWsArchiveTsv } from './irg-ws-candidates'

const SAMPLE_HTML = `
<tr class="sheet-0">
  <td><div class=ws2017_chart_sn><a href="index.php?id=00003" target=_blank>00003</a></div></td>
  <td><div class=ws2017_chart_attributes>
    <div>一 1.3.3</div>
    <div style="white-space:nowrap"><div><span>⿰</span><span>㐅</span><span>丂</span></div></div>
    <div style="grid-template-columns:1fr 1fr"><div>㇒ (3)</div><div>4</div></div>
  </div></td>
  <td class=ws2017_chart_source_cell><img src="../data/bitmaps/GZ-3932501.svg"><br>GZ-3932501</td>
  <td class=ws2017_chart_source_cell></td>
  <td><div class=ws2017_chart_table_discussion><div>No change, IRG 63.</div></div></td>
</tr>
<tr class="sheet-1">
  <td><div class=ws2017_chart_sn><a href="index.php?id=00082" target=_blank>00082</a></div></td>
  <td><div class=ws2017_chart_attributes>
    <div>钅 167′.3.5</div>
    <div style="white-space:nowrap"><div><span>⿱</span><span>天</span><span>𠃵</span></div></div>
    <div style="grid-template-columns:1fr 1fr"><div>㇐ (1)</div><div>13</div></div>
  </div></td>
  <td class=ws2017_chart_source_cell><img src="../data/bitmaps/T13-2267.svg"><br>T13-2267</td>
  <td><div class=ws2017_chart_table_discussion><div><b>IRGN2932WS2024v5.0Unified&amp;Withdrawn</b><br>Unified to 𰋮 U+302EE, IRG 63.</div></div></td>
</tr>
<tr class="sheet-1">
  <td><div class=ws2017_chart_sn><a href="index.php?id=00169" target=_blank>00169</a></div></td>
  <td><div class=ws2017_chart_attributes>
    <div>人 9.13.2</div>
    <div style="white-space:nowrap"><div><span>⿰</span><span>亻</span><span>路</span></div></div>
    <div style="grid-template-columns:1fr 1fr"><div>㇑ (2)</div><div>15</div></div>
  </div></td>
  <td class=ws2017_chart_source_cell><img src="../data/bitmaps/VN-F165E.svg"><br>VN-F165E</td>
  <td><div class=ws2017_chart_table_discussion><div><b>IRGN2932WS2024v5.0Unified&amp;Withdrawn</b><br>Unified to 00168, IRG 63.</div></div></td>
</tr>
<tr class="sheet-1">
  <td><div class=ws2017_chart_sn><a href="index.php?id=00079" target=_blank>00079</a></div></td>
  <td><div class=ws2017_chart_attributes>
    <div>乙 5.8.1</div>
    <div style="white-space:nowrap"><div><span>⿱</span><span>芿</span><span>乙</span></div></div>
    <div style="grid-template-columns:1fr 1fr"><div>㇐ (1)</div><div>10</div></div>
  </div></td>
  <td class=ws2017_chart_source_cell><img src="../data/bitmaps/KC-10032.svg"><br>KC-10032</td>
  <td><div class=ws2017_chart_table_discussion><div><b>IRGN2932WS2024v5.0Unified&amp;Withdrawn</b><br>Withdrawn, IRG 66.</div></div></td>
</tr>
<tr class="sheet-2">
  <td><div class=ws2017_chart_sn><a href="index.php?id=00036" target=_blank>00036</a></div></td>
  <td><div class=ws2017_chart_attributes>
    <div>丨 2.4.1</div>
    <div style="white-space:nowrap"><div><span>⿰</span><span>丨</span><span>云</span></div></div>
    <div style="grid-template-columns:1fr 1fr"><div>㇐ (1)</div><div>5</div></div>
  </div></td>
  <td class=ws2017_chart_source_cell><img src="../data/bitmaps/SAT-01303.svg"><br>SAT-01303</td>
  <td><div class=ws2017_chart_table_discussion><div><b>IRGN2932WS2024v5.0Pending</b><br>Postponed for further investigation, IRG 65.</div></div></td>
</tr>
`

test('parseWs2024ChartHtml parses active, simplified-radical, unified (Unicode and serial), withdrawn, and pending rows', () => {
  const rows = parseWs2024ChartHtml(SAMPLE_HTML)
  expect(rows).toHaveLength(5)
  expect(rows[0]).toMatchObject({
    serial: '00003',
    code: 'WS2024-00003',
    ids: '⿰㐅丂',
    radical: 1,
    strokes: 4,
    sources: ['GZ-3932501'],
    status: 'active',
    unifiedTo: null,
    href: 'https://hc.jsecs.org/irg/ws2024/app/index.php?id=00003',
  })
  expect(rows[1]).toMatchObject({
    serial: '00082',
    radical: 167,
    strokes: 13,
    status: 'unified',
    unifiedTo: 'U+302EE',
  })
  expect(rows[2]).toMatchObject({
    serial: '00169',
    status: 'unified',
    unifiedTo: 'WS2024-00168',
  })
  expect(rows[3]).toMatchObject({ serial: '00079', status: 'withdrawn', unifiedTo: null })
  expect(rows[4]).toMatchObject({ serial: '00036', status: 'pending', unifiedTo: null })

  const roundTripped = parseWs2024Tsv(serializeWs2024Tsv(rows, '2026-11-29'))
  expect(roundTripped).toEqual(rows)
})

test('parseWs2024ChartHtml ignores earlier U+ mentions before Unified to and rejects IDS cells containing <img>', () => {
  const html = `
<tr class="sheet-1">
  <td><div class=ws2017_chart_sn><a href="index.php?id=00500">00500</a></div></td>
  <td><div class=ws2017_chart_attributes>
    <div>口 30.5.1</div>
    <div style="white-space:nowrap"><div><span>⿰</span><span>口</span><span>古</span></div></div>
    <div style="grid-template-columns:1fr 1fr"><div>㇑ (2)</div><div>8</div></div>
  </div></td>
  <td class=ws2017_chart_source_cell>UK-30001</td>
  <td><div class=ws2017_chart_table_discussion><div><b>IRGN2932WS2024v5.0Unified&amp;Withdrawn</b><br>Not unified to U+26953, IRG 64. Unified to 00499, IRG 65.</div></div></td>
</tr>
<tr class="sheet-0">
  <td><div class=ws2017_chart_sn><a href="index.php?id=00501">00501</a></div></td>
  <td><div class=ws2017_chart_attributes>
    <div>口 30.5.1</div>
    <div style="white-space:nowrap"><div><span>⿰</span><span>口</span><img src="part.png"></div></div>
    <div style="grid-template-columns:1fr 1fr"><div>㇑ (2)</div><div>8</div></div>
  </div></td>
  <td class=ws2017_chart_source_cell>UK-30002</td>
  <td><div class=ws2017_chart_table_discussion><div></div></div></td>
</tr>`
  const rows = parseWs2024ChartHtml(html)
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ serial: '00500', status: 'unified', unifiedTo: 'WS2024-00499' })
})

test('lookupWs finds exact, rearranged, loose, and 3-part matches even when one query part is absent from the index', () => {
  const entries = parseWs2024ChartHtml(SAMPLE_HTML)
  const data = { described: new Map<string, string>() }
  const index = buildWsIndex(entries, data)

  const exact = lookupWs(index, '⿰㐅丂', data)
  expect(exact).toHaveLength(1)
  expect(exact[0]).toMatchObject({ tier: 'same', entry: { code: 'WS2024-00003', status: 'active' } })

  const rearranged = lookupWs(index, '⿱㐅丂', data)
  expect(rearranged).toHaveLength(1)
  expect(rearranged[0]).toMatchObject({ tier: 'similar', entry: { code: 'WS2024-00003' } })

  const loose = lookupWs(index, '亻路', data)
  expect(loose).toHaveLength(1)
  expect(loose[0]).toMatchObject({ tier: 'similar', entry: { code: 'WS2024-00169', status: 'unified', unifiedTo: 'WS2024-00168' } })

  const withExtraAbsent = lookupWs(index, '⿲㐅丂龜', data)
  expect(withExtraAbsent.some(hit => hit.entry.code === 'WS2024-00003')).toBe(true)
})

test('static/irg-ws2024.tsv parses cleanly with complete radical and stroke coverage', () => {
  const tsv = readFileSync(new URL('../../static/irg-ws2024.tsv', import.meta.url), 'utf8')
  const entries = parseWs2024Tsv(tsv)
  expect(entries.length).toBeGreaterThan(4000)
  expect(entries.every(e => e.radical !== null && e.strokes !== null && e.sources.length > 0)).toBe(true)
  const data = { described: new Map<string, string>() }
  const index = buildWsIndex(entries, data)
  const hits = lookupWs(index, '⿰㐅丂', data)
  expect(hits[0]?.entry.code).toBe('WS2024-00003')
})

test('parseWsChartHtml and static/irg-ws-archive.tsv cover WS2017/WS2021 unified, withdrawn, and pending entries without serial collisions', () => {
  const ws2021Rows = parseWsChartHtml(SAMPLE_HTML, 'ws2021')
  expect(ws2021Rows[2]).toMatchObject({
    ws: 'ws2021',
    code: 'WS2021-00169',
    status: 'unified',
    unifiedTo: 'WS2021-00168',
    href: 'https://hc.jsecs.org/irg/ws2021/app/index.php?id=00169',
  })
  const archived = ws2021Rows.filter(r => r.status !== 'active')
  expect(parseWsArchiveTsv(serializeWsArchiveTsv(archived, '2026-11-30'))).toEqual(archived)

  // Same serial in two working sets stays distinct in lookupWs.
  const combined = [...parseWs2024ChartHtml(SAMPLE_HTML), ...archived]
  const data = { described: new Map<string, string>() }
  const index = buildWsIndex(combined, data)
  const hits = lookupWs(index, '⿰亻路', data)
  expect(hits.map(h => h.entry.code).sort()).toEqual(['WS2021-00169', 'WS2024-00169'])

  const archiveTsv = readFileSync(new URL('../../static/irg-ws-archive.tsv', import.meta.url), 'utf8')
  const archiveEntries = parseWsArchiveTsv(archiveTsv)
  expect(archiveEntries.length).toBeGreaterThan(1000)
  expect(archiveEntries.every(e => (e.ws === 'ws2017' || e.ws === 'ws2021') && e.status !== 'active')).toBe(true)
})

test('parseWsChartHtml preserves explicit cross-WS unifiedTo targets and parseWsArchiveTsv skips invalid rows', () => {
  const html = `
<tr class="sheet-1">
  <td><div class=ws2017_chart_sn><a href="index.php?id=00200">00200</a></div></td>
  <td><div class=ws2017_chart_attributes>
    <div>口 30.5.1</div>
    <div style="white-space:nowrap"><div><span>⿰</span><span>口</span><span>古</span></div></div>
    <div style="grid-template-columns:1fr 1fr"><div>㇑ (2)</div><div>8</div></div>
  </div></td>
  <td class=ws2017_chart_source_cell>UK-40001</td>
  <td><div class=ws2017_chart_table_discussion><div>Unified to WS2024-00168, IRG 63.</div></div></td>
</tr>`
  const rows = parseWsChartHtml(html, 'ws2021')
  expect(rows[0]).toMatchObject({ ws: 'ws2021', code: 'WS2021-00200', status: 'unified', unifiedTo: 'WS2024-00168' })

  const parsed = parseWsArchiveTsv([
    'ws2021\t00001\t⿰口古\t30\t8\tUK-1\tunified\tU+53E4',
    'ws2024\t00002\t⿰口古\t30\t8\tUK-2\tunified\tU+53E4',
    'ws2021\t00003\t⿰口古\t30\t8\tUK-3\tactive\t',
    'ws2015\t00004\t⿰口古\t30\t8\tUK-4\twithdrawn\t',
    'ws2017\t00005\t⿰口古\t30\t8\tUK-5\tbogus\t',
  ].join('\n'))
  expect(parsed.map(r => r.code)).toEqual(['WS2021-00001'])
})

test('rankWsHits keeps live WS2024 hits ahead of archive hits when capping per tier', () => {
  const archive = [1, 2, 3, 4].map(n => ({
    tier: 'same' as const,
    score: 1,
    entry: parseWsArchiveTsv(`ws2017\t0000${n}\t⿰㐅丂\t1\t4\tUK-${n}\tunified\tU+4E00`)[0],
  }))
  const live = {
    tier: 'same' as const,
    score: 1,
    entry: parseWs2024Tsv('99999\t⿰㐅丂\t1\t4\tGZ-1\tactive\t')[0],
  }
  const ranked = rankWsHits([...archive, live])
  expect(ranked).toHaveLength(4)
  expect(ranked[0]?.entry.code).toBe('WS2024-99999')
})

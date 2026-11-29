import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { buildWsIndex, lookupWs, parseWs2024ChartHtml, parseWs2024Tsv, serializeWs2024Tsv } from './irg-ws-candidates'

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

  const roundTripped = parseWs2024Tsv(serializeWs2024Tsv(rows))
  expect(roundTripped).toEqual(rows)
})

test('lookupWs finds exact, rearranged, and loose WS2024 matches', () => {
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
})

test('static/irg-ws2024.tsv parses cleanly with complete radical and stroke coverage', () => {
  const tsv = readFileSync('static/irg-ws2024.tsv', 'utf8')
  const entries = parseWs2024Tsv(tsv)
  expect(entries.length).toBeGreaterThan(4000)
  expect(entries.every(e => e.radical !== null && e.strokes !== null && e.sources.length > 0)).toBe(true)
  const data = { described: new Map<string, string>() }
  const index = buildWsIndex(entries, data)
  const hits = lookupWs(index, '⿰㐅丂', data)
  expect(hits[0]?.entry.code).toBe('WS2024-00003')
})

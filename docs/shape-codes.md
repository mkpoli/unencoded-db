# IDS-derived shape codes

Codes inferred from IDS are editorial search keys. The fixed evaluation selects every fifth CHISE target (19,634 targets), removes all target labels and 83 same-IDS aliases from training dictionaries and learners, and counts unavailable predictions as errors. Agreement with pinned dictionaries is measured across all eligible targets, including regional-form differences and unsupported IDS operators; these results use a stricter protocol than the earlier percentages without a recorded denominator.

| Method | Targets | Before exact | After exact | After coverage |
|---|---:|---:|---:|---:|
| `cj5` | 14,174 | 66.57% | 82.97% | 97.60% |
| `wb86` | 13,355 | 59.15% | 82.24% | 99.21% |
| `4c` | 6,835 | 81.84% | 85.21% | 94.89% |
| `ashide` | 4,022 | 76.65% | 87.00% | 95.33% |
| `stroke` | 19,564 | 58.80% | 72.44% | 98.64% |

Four-Corner ≥3/4 agreement: 89.29% → 92.96%; Wubi three-key prefix agreement: 63.26% → 86.07%.

The compact table is 696,144 UTF-8 bytes; [raw counts and source checksums](shape-code-benchmark.json) identify the exact corpus.

```sh
bun scripts/build-shape-tables.ts
bun scripts/verify-shape-isolation.ts
bun scripts/benchmark-shape-codes.ts --baseline 4783146d
bun scripts/benchmark-shape-codes.ts
bun test src/lib/shape-codes.test.ts src/lib/server/shape-codes.server.test.ts
bun test 'src/routes/[locale]/input/input.test.ts'
bun run check
```

`HAN_INPUT_CACHE` or a positional cache directory selects the pinned inputs; `--train --errors` restricts diagnostics to training targets. The baseline command rebuilds the original algorithms with the same label exclusions; removing 100,974 held-out source rows produces byte-identical current tables. Dictionary-backed component references and bounded, label-free component IDS expansion supply coverage without whole-target code lookup.

| Area | Behavior |
|---|---|
| Wubi 86 | Explicit roots distinguish mnemonic fragments from complete characters; context-specific suffixes preserve root/discriminator boundaries, with enclosed final strokes and structure classification. [1] |
| Cangjie 5 | Learned head/body forms and retained enclosure boundaries support nested split-body selection. [2] |
| Four-Corner | Separate interior/exterior corner channels and positional forms handle enclosure corners. [3] |
| Ashide | Two/three-key positional budgets, lower-enclosure order, five-key maximum, and all eight disambiguation suffixes follow v5 rules. [4] |
| Five-Stroke | Positional sequences and delayed closing strokes handle 囗/匚/凵; overlaps and unsupported transformations abstain. [5] |
| D1 | Both existing indexes remain sufficient; code-row caps precede deduplication, with bounded ranking and query-plan regression checks. |
| Input UI | Clearing, picking, editing, switching methods, and destruction invalidate pending requests. |
| Backfill | Revision snapshots guard insertions and deletions against concurrent edits. |

| Source | Attribution and date |
|---|---|
| [CHISE IDS](https://github.com/chise/ids) | CHISE contributors; pinned cache, accessed 2026-12-22; first accepted decomposition only. |
| [1: Wubi dictionary](https://github.com/rime/rime-wubi/blob/master/wubi86.dict.yaml) | Rime contributors, Wozy original table; pinned cache, accessed 2026-12-22. |
| [1: Identification rules](https://www.dazima.cn/jiaocheng/20110410271.html) | 打字吗, date uncertain; accessed 2026-12-22; secondary tutorial. |
| [1: Root inventory](https://zh.wikipedia.org/wiki/五筆字型輸入法) | Wikipedia contributors, date uncertain; accessed 2026-12-22; secondary reference, checked against training dictionary examples. |
| [2: Cangjie 5 dictionary](https://github.com/rime/rime-cangjie) | Rime contributors; pinned base and extended tables, accessed 2026-12-22. |
| [2: Split-body rules](https://www.hkcards.com/cj/article-partitionable-character.html) | hkcards, date uncertain; accessed 2026-12-22; third-generation tutorial for shared split-body rules. |
| [2: Enclosure rules](https://cangjieking.com/learn/rules) | 倉頡王, date uncertain; accessed 2026-12-22; secondary tutorial. |
| [3: Four-Corner table](https://github.com/chinese-opendesktop/cin-tables/blob/master/4corner.cin) | chinese-opendesktop contributors; pinned cache, accessed 2026-12-22. |
| [4: Ashide decomposition rules](https://ashide.otodo.net/setumei/bunkai.html) | Haruakira Nakayama, v5 (2021-12-10); accessed 2026-12-22; primary specification. |
| [4: Ashide component forms](https://ashide.otodo.net/setumei/henboubusyu.html) | Haruakira Nakayama, date uncertain; accessed 2026-12-22; primary reference. |
| [5: Stroke dictionary](https://github.com/rime/rime-stroke/blob/master/stroke.dict.yaml) | Rime contributors; pinned cache, accessed 2026-12-22; variant forms can differ from CHISE. |

# IDS-derived shape codes

Codes inferred from IDS are editorial search keys. The [ids2xingma](https://github.com/mkpoli/ids2xingma#accuracy) package derives them and documents its accuracy, evaluation and training.

| Area | Behavior |
|---|---|
| Wubi 86 | Explicit roots distinguish mnemonic fragments from complete characters; context-specific suffixes preserve root/discriminator boundaries, with enclosed final strokes and structure classification. [1] |
| Cangjie 5 | Learned head/body forms and retained enclosure boundaries support nested split-body selection. [2] |
| Four-Corner | Separate interior/exterior corner channels and positional forms handle enclosure corners. [3] |
| Ashide | Two/three-key positional budgets, lower-enclosure order, five-key maximum, and all eight disambiguation suffixes follow v5 rules. [4] |
| Five-Stroke | Positional sequences and delayed closing strokes handle 囗/匚/凵; overlaps join their parts in order, and unsupported transformations abstain. [5] |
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

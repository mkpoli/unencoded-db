# 珍字集覽 · Rare Character Compendium

A Glyph Atlas evidence wiki for rare characters: ones Unicode lacks, variants, misprints and uncertain forms, each recorded with where it was seen. The evidence can be used freely, for example as supporting evidence for IRG proposals. Records can be created and edited anonymously; each change is attributed to a browser identity.

What goes in and how records are written is set out in [docs/principles.md](docs/principles.md).

When two records are the same character, and how to merge them, is set out in [docs/unification.md](docs/unification.md).

## Local development

Install [Bun](https://bun.sh/) and the ICU command-line tools (`icu-devtools` on Ubuntu), then run:

```sh
bun install
bun run db:local
bun run build
bunx wrangler dev --local --infer-origin-from-routes=false
```

The local database and object store are separate from Cloudflare resources. The tests also require Python 3. To run checks:

```sh
bun run test
bun run check
bun run build
```

## Glyph Atlas sign-in

Sign-in requires a confidential client registered with the Glyph Atlas issuer for the `openid` and `profile` scopes. Register the exact callback URL for the site; the local preview at `http://127.0.0.1:8798` uses `http://127.0.0.1:8798/auth/callback`. Set `ATLAS_ISSUER` (`https://glyphatlas.org/api/auth`), `ATLAS_CLIENT_ID` and `ATLAS_CLIENT_SECRET` in a local `.dev.vars` file or as Cloudflare secrets.

Without client credentials, the site offers anonymous contributions. Signing in links the browser's anonymous contributions to the account; signing out ends the local session.

## Evidence attribution

A new record needs a picture or a link. A link to the start page or a composition page of an IDS site (zi.tools, ids.mkpo.li) counts only beside the quoted words of a named person.

A contributor can open a prefilled record form, review the citation and submit it under their own identity. Archive copies carry the same contributor or delegated agent as the citation that triggered them. Background jobs do not create records or import evidence.

## IRG Working Set citation sync

Bibliographic citations and IRG discussion records from [hc.jsecs.org](https://hc.jsecs.org/irg/ws2024/app/) (WS2015–WS2024) can be imported onto records carrying an `irg-ws` serial or an encoded Extension G/H/J Unicode claim:

```sh
bun scripts/sync-irg-evidence.ts --local --dry-run
bun scripts/sync-irg-evidence.ts --local --entry 1 --commander "$PERSON_ID" --agent "$HARNESS" --model "$MODEL"
MCP_TOKEN="$(cat "$TOKEN_FILE")" bun scripts/sync-irg-evidence.ts --remote https://rare.glyphatlas.org --dry-run
```

Remote imports require a moderator’s personal `MCP_TOKEN`. Supply `--agent` and `--model` for writes. Each imported sighting cites the original work, places the ORT entry in `via`, links the ORT evidence scans in `note` without mirroring copyrighted scans into `MEDIA`, and stays omitted if a contributor later removes it.

## Community PUA table mapping

Community character tables that rely on Private Use Area (PUA) code points can be matched against encoded Unicode characters before importing remaining rare characters:

```sh
bun scripts/map-pua-table.ts --table <table.tsv> --pua-font <pua.ttf> --ref-font <cjk.ttf> \
  --out-table <mapped.tsv> --out-map <map.tsv> --out-unencoded <unencoded.json>
```

Each PUA code point is compared by normalized vector outline, rasterized glyph shape (from a companion PUA font or PNG crops via `--image-column`), and optional IDS descriptions (`--ids-column` against BabelStone’s IDS table). Confirmed matches rewrite the table to their assigned Unicode code points; ambiguous matches are flagged for review; unmatched entries are exported for submission.

## Evidence dates

Report dates, original dates and dates in a citation chain keep the contributor's transcription. Chinese and Japanese era dates use the [HuTime Calendar Conversion API](https://ap.hutime.org/cal/). Each HuTime conversion records its query, precision and inclusive Western-calendar bounds. For example, 明萬曆34年 runs from 1606-02-07 through 1607-01-27. The chronology files it under 1606. Dates already in the Western calendar use the same 1582 Julian/Gregorian cutover. A year before the common era is read from 前168年, 西元前168年, 168 BCE, BC 168, 168 TCN, 기원전 168년 or -168, all the same year; a minus sign counts years as BCE does, with no year 0, and the record and source pages show the year beside it. A zero-padded signed year (-0168) stays unread, since it is how ISO 8601 writes one, and ISO 8601 counts it one year apart. The bounds and `first_year` in the exports and the API follow ISO 8601: 168 BCE is -0167 and -167. `first_year_closeness` in the whole-dataset index gives the closeness of the evidence the year comes from: for a secondary or memory value the year is that of the report, and the form can be older. An ambiguous or unreadable expression stays available as entered. A dynasty name or the prefix 日本 can identify the intended calendar.

The local setup and production release run the date sweep after applying migrations. Saving a sighting retries its unresolved dates. To retry all unresolved dates locally, run `bun scripts/sweep-dates.ts --local`. Add `--recheck` to verify existing readings again. A failed lookup preserves the previous reading. The sweep also rebuilds source years, earliest sightings and decade counts. The paged JSON export includes a `date_readings` dictionary keyed by the original wording. The paged CSV export carries the same readings for each sighting in the `date_readings` column; the whole-dataset files keep the transcribed dates in each sighting.

## Source names

On a source page, open **Alternate names** to add a spelling or abbreviation for that citation. The Sources page and the title fields for direct and intermediate citations accept the start of a title or alternate name. Picking an edition fills its citation details. A new title can be entered freely. URL-only sources also match their hostname. The Sources page also accepts the start of an author, of one of several authors separated by `、` or `;`, of what the source appeared in, of its link, and the account or number in brackets after a name, as in `甲（@account）` or `甲（1234567）`. The release runs `scripts/sweep-source-names.ts` to normalize existing names.

Local setup and each release run `bun scripts/sweep-title-readings.ts` with `--local` or `--remote` to index every public source title. For example, both `Dai Nam nhat thong chi` and `Da Nan Yi Tong Zhi` find 大南一統志. The picker shows the recorded title and citation evidence. Only curated title variants appear with a variant label. A newly cited title is searchable as entered immediately and gains its generated spellings at the next sweep.

## Publishers

A citation can name what the source appeared in: the journal and issue of an article, the site of a page, or the group of a chat message. A chat message, a forum post or a personal communication is cited as itself, with its author as they sign, its own date and the words quoted; the group or channel is its container, the service its publisher, and it has no title. A private message, a letter or a conversation has no container and is marked a personal communication. Choosing a suggested container fills the publisher and leaves the author and date to the message. A go-between also holds up to four pictures of itself, such as a screenshot of the message. They stay apart from the pictures of the character: they are never the cover of a record or a source.

The Sources page filters direct and intermediate citations by publisher. A contributor can choose a suggested publisher or enter a new name. The directory groups verified spellings such as 江蘇教育出版社 and 江苏教育出版社. Citations, exports and revision history retain the submitted name. Only publishers cited by a visible record appear in suggestions. The release runs `scripts/sweep-publishers.ts` to reconcile legacy lookup keys. The local setup runs the same sweep.

## Agents

`https://rare.glyphatlas.org/mcp` is a [Model Context Protocol](https://modelcontextprotocol.io/) endpoint over Streamable HTTP, open without sign-in. Opening `/mcp` in a browser redirects to `/[locale]/mcp`, which carries the setup commands, install links and tool list; `/llms.txt` lists the endpoint and public sections for agents, `/mcp/server-card` serves the experimental SEP-2127 server card, and `/.well-known/ai-catalog.json` serves the AI Catalog v0.9 discovery document pointing to it. In Claude Code:

```sh
claude mcp add --scope user --transport http rare https://rare.glyphatlas.org/mcp
```

| Tool | Does |
|---|---|
| `find_similar_records` | Lists the records that may show the same form as a description sequence |
| `search_records` | Searches the records by description, character or word |
| `get_record` | Reads a record with its claims, sightings, comments and picture addresses |
| `list_tags` | Lists the typed tag taxonomy, groups, aliases and implications |
| `get_history` | Reads a record's revision history, merged duplicates and removed evidence |
| `add_record` | Adds a character with up to five sightings |
| `add_sighting` | Adds evidence to a record |
| `edit_record` | Changes a record's fields |
| `edit_sighting` | Changes one piece of evidence on a record |
| `link_sightings` | Links a sighting to an older work or earlier witness (`quotes`, `edition`, or `derived`) |
| `remove_record` | Retires a record's number with a reason (reversible); takes a signed-in account with more than 100 saved changes |
| `remove_sighting` | Removes an erroneous sighting from a record (reversible) |
| `move_sighting` | Moves a sighting to another record |
| `split_sighting` | Moves a sighting to a new record made for its form |
| `merge_records` | Merges two duplicate records of the same form |
| `unmerge_record` | Undoes a record merge |
| `add_comment` | Posts a comment on a record or sighting |
| `edit_source_alias` | Adds or removes an alternate name on a cited source |
| `restore_revision` | Restores an earlier revision or puts back a retired number or removed evidence |

A write passes the same checks and rate limits as the forms, and an edit is made against the revision `get_record` answered. A picture is given by its address and fetched by the site, up to ten from other sites in one call, and stands as its own thumbnail. The writes of one connection carry one anonymous name, kept by the `Mcp-Session-Id` the endpoint hands out; that id is no browser session and cannot be signed in. The tools are defined in `src/routes/mcp/_tools.server.ts`.

What an agent sends is also read against its evidence, in `src/lib/server/entry-check.ts`. A box on blank paper, and the same picture with the same box twice on one record, are refused. A box that cuts through strokes or is much larger than the character, a description missing from its own quotation, and a reading with a letter its work uses nowhere else are saved, and the answer carries a warning. The answer also shows each place the call marked, cut from its picture with the box in red, for the agent to compare with the description. The forms on the site's pages do not run these checks. For an import written as SQL, run it on a local copy and read the new sightings with `bun scripts/check-entries.ts --copy copy.sqlite --after "$LAST_SIGHTING_ID"`.

An agent can sign in, and then writes under a person's name. The site is the OAuth 2.1 authorization server for its own endpoint: a client finds it at `/.well-known/oauth-protected-resource`, registers itself at `/oauth/register`, and opens `/oauth/authorize` in the person's browser, where they sign in through Glyph Atlas and allow it. The token it then gets from `/oauth/token` lasts a year and can be handed back at `/oauth/revoke`. In Claude Code, `/mcp` → `rare` → Authenticate starts it. The flow is in `src/lib/server/agents.ts`.

A maintainer can issue a one-year token to an existing signed-in contributor with `bun scripts/issue-agent-token.ts --remote --person "$PERSON_ID" --out "$TOKEN_FILE"`. The file is readable only by its owner. Use `--moderator` to grant moderator access.

`server.json` holds the [MCP Registry](https://registry.modelcontextprotocol.io/) manifest under the `org.glyphatlas` DNS namespace. Publishing is manual: verify `glyphatlas.org` ownership with `mcp-publisher login dns`, bump `version` for each release (published versions are immutable), and run `mcp-publisher publish`.

When an agent presents a bearer token belonging to an unbanned moderator, `tools/list` additionally exposes six moderator-only tools (`import_irg_evidence`, `set_hidden`, `list_reports`, `resolve_report`, `set_comment_hidden`, `redact_revision`), and `get_record` and `get_history` accept `include_hidden: true` to inspect hidden records, sightings and comments. Non-moderators do not see those tools in `tools/list` and receive a permission refusal if they call them.

## Data model

| Table | Holds |
|---|---|
| `entries` | One character: script, status, description, radical, strokes, and the summary a gallery tile draws |
| `claims` | What a record states more than once: description sequences, composition, readings, meanings, codes, related characters, IVD, categories, collections, tags, creators |
| `sightings` | One place the character was seen: where, page, date, contexts, style, source types, closeness to the original |
| `sources` | A citation, stored once however many sightings give it. A sighting cites the work the character appears in and can name the sources it was found through |
| `sighting_via_media` | The pictures of a go-between itself, by its place in the chain |
| `sighting_cites` | Directed provenance links from a sighting to an older work it quotes, re-sets as a later edition, or derives from |
| `source_aliases`, `source_alias_changes`, `source_search_names` | Alternate names for individual citations, their contributor history, and the lookup index for visible sources |
| `source_archives`, `source_archive_changes` | Archived copies of a citation's link and their contributor history |
| `source_keys` | The authors, containers, links and account numbers the Sources page finds a source by, marked where the author gives them for the author field |
| `date_readings`, `evidence_dates` | Calendar readings and the view of transcribed dates in sources, sightings and revision history |
| `date_index_state` | Generation used to retry writes when their date readings change |
| `publishers`, `publisher_aliases` | Publisher identities and reviewed alternative spellings for the source filter |
| `sighting_media` | A sighting's pictures, each with its mark and thumbnail |
| `revisions` | The journal: every state of an entry or a sighting, with its author |
| `categories`, `category_changes` | The categories, each with a fixed name, a label, a parent and a place among its siblings, and the log of their changes |
| `entry_tags`, `tag_counts` | The index behind lists, filters, radicals and search |
| `reports`, `people`, `sessions` | Moderation and identity |
| `agent_clients`, `agent_codes`, `agent_tokens` | Agent sign-in: the registered clients, the codes a person granted and the tokens traded for them, both kept as hashes |

A claim is a row of `kind`, `value` and JSON `data`; the kinds and their form fields are in `src/lib/claims.ts`, and a new kind needs no migration. Categories are rows of `categories`, arranged on `/categories` and changed through `POST /api/categories`; collections are listed in `src/lib/genres.ts`. The character sets, dictionaries and glyph registries a record can state a code in are listed in `src/lib/registries.ts`; a record with a Unicode code for an ideograph also counts as registered in zi.tools, yedict and GlyphWiki. Unicode, zi.tools, yedict, GlyphWiki, MJ and IRG WS carry a mark, and the list narrows to the records in a marked work with `?in=<id>` or to the ones not in it with `?out=<id>`, each repeatable. `entries.marks` repeats the marked works a record is in, for the short tags on a gallery tile, and the JSON export gives it as an array.

Each claim also carries three links, all inside its own record:

| Column | Holds |
|---|---|
| `key` | Eight lowercase letters and digits that name the claim within its record. It is made once, with the claim, and stays through every edit; forms, other claims and past versions refer to the claim by it |
| `sightings` | A JSON array of the ids of the sightings that support the claim: none, one or several, each a sighting of the same record, at most 20 |
| `under` | A JSON array of the keys of the claims under which this one holds |

Only a meaning or a reading can be a scope. A reading may hold under meanings, and a related character under meanings, readings or both; a meaning and every other kind (descriptions, composition, codes, IVD, categories, collections, tags, creators) state a fact of the whole record and have no scope. A reference to a key that names no claim, or a claim that cannot be a scope, is refused, and removing a meaning or a reading removes it from every scope in the same save. A revision's snapshot repeats the claims with their keys and links, so a restored version brings its links back, without the sightings the record no longer has.

The CSV export has one column for each kind of claim, and a claim names its links after its value: `東 (usage) [under: east | cmn:dōng] [evidence: #3 #7]`, where the numbers are values of `sighting_id`. The JSON export carries `key`, `sightings` and `under` as stored.

## Open data

`/[locale]/data` downloads the whole public dataset: every visible record with its claims, evidence and sources.

| File | Holds |
|---|---|
| `/api/export?format=json` | One JSON object: the licence, counts and generation time in `dataset`, every live record in `entries`, and retired-to-canonical redirects in `merged` |
| `/api/export?format=index` | Compact edge-cached JSON of every live record, its claims, and `merged` redirects without evidence rows |
| `/api/export?format=csv` | One row for each piece of evidence, and one for a record without any |
| `/api/export?format=media` | One row for each visible picture, with its record, source and direct address |
| `/api/export?format=merged` | One row for each retired record code and the canonical record it redirects to |

Exports contain the transcribed citation fields. Alternate names and their edit history are available on the source page.

The JSON file carries the record's public code, the name it is credited to, and its `claims` and `evidence`. A claim's `sightings` are as stored, so an id there may name a hidden sighting that is not in `evidence`. Images stay under the rights of their sources; the image list names each source and does not redistribute the files. Records and descriptions are under CC BY-SA 4.0. `GET /api/entries` remains the page-at-a-time cursor, with a `Link` header to the next page. The `dataset` object names the journal revision the download started from; a write during the download fails it, so a mixed file is not delivered.

A download is generated in one Worker request, so D1's query budget per invocation bounds how large it can grow; a dataset beyond that budget is read through the paged API.

## PUA fonts

The **Fonts** page previews each glyph style, lets readers type or insert characters from the gallery, and links each glyph to its record. **Download fonts (TTF + OTF)** downloads a ZIP built from the public records and composer versions current when the download starts. Each glyph style has its own font family. Install either format for each family.

The archive includes component licences and a `mapping.json` that pairs each record code with its copyable character and private-use code point. Assignments start at U+E000 for record 1 and continue through the supplementary private-use areas. Hidden and merged records leave gaps. Each style uses the record’s primary drawing and layout. Where a drawing is unavailable, the font uses a monochrome tracing of the marked character in the cover image or, if that too is unavailable, a hollow square. Descriptions with Shuishu components use a placeholder because the chart font has no stated redistribution terms. The mapping identifies the source for each record and style and links to the sighting for a marked cover.

## Record codes

A record's id is stored as an integer and shown in hexadecimal as `R+A1C2`, beside the same digits spelled with the first sixteen characters of the 千字文 (天 = 0 … 張 = F): 盈地辰玄. The 千字文 digits were proposed by NGWU YOH (chat message, 2026-11-14, unpublished).

A code typed whole into search, in either spelling, opens its record.

A Unicode code (`U+54E6`) in search finds the records that state it and those linked to its character as a homograph
or an uncertain match.

## Radicals

A record is filed under a radical read from its first description. The head of a description is the part that holds its radical, and `src/lib/radicals.ts` chooses it by how often each part, in each place of a description, holds the radical of an encoded ideograph. The path runs from a Kangxi radical through each character down to the head: ⿺克卡 is filed `儿兄克`. A radical the record states stands in place of the one read, unless the description leads further down the same path. A stated character with no Kangxi radical, such as ㄏ, is a radical outside the Kangxi set.

A record holds a `b:` tag for its path and for each path above it, so `?radical=儿` lists the records under 克 as well, and a `b!` tag for the path its stated radical names. A path longer than a Kangxi radical stands as a radical of its own once a record states it, or once ten records stay in it after the branches standing under it are taken out; until then its records show under the path above. Stating 男 on one record therefore gathers every record read as `田男` under 男. `/radicals` lists the radicals that stand, the ones outside the Kangxi set last.

Radicals beyond the 214 of the Kangxi dictionary, adding one whenever a character needs it, and the threshold of ten records were proposed by NGWU YOH (chat messages, 2026-11-06 to 2026-11-15, unpublished).

A record is filed when it is written. `bun scripts/file-radicals.ts --local` (or `--remote`) files every listed record again, for records written before radicals were indexed and after the tables are rebuilt. Pause writes (`WRITES_PAUSED`) for the run: a record written during it keeps its earlier path until it is written again.

## Search index

Each entry indexes at most 400 distinct terms, drawn from its fields, its claims and its visible sightings. Terms beyond that limit are not searchable; changing this limit requires reindexing existing entries.

## Character drawings

The gallery draws each record's IDS with [han-compose](https://github.com/mkpoli/han-compose), from the composer export at `https://composer.glyphatlas.org/`. The export's files and the drawn paths stay in the `MEDIA` bucket under `composer/` and `glyphs/`. A missing drawing is composed in the background, and `/api/glyph?ids=…&v=…` answers one the page did not have. Only descriptions on visible records are drawn. A description the composer cannot draw answers 404 with `{"undrawable": true}`, kept at the edge for ten minutes and never stored; a failed read or write of storage answers 503 and is never cached. Run by hand, the `Warm glyphs` workflow asks for the addresses no completed run has settled; `gh cache delete --all` makes the next run ask for every address again. A record's page draws one set of styles for each form its descriptions name; descriptions that normalize or spell the same form share the drawing.
In the character form, the drawing shows one glyph style large and the other four small; click a small one to make it the large one. Open **Adjust layout** to move or resize the large style's parts. Each of the five styles saves its own placement.

A description can carry a layout. The keys are component paths such as `1.0`, the first part of the second part, and the values are six-number SVG affine matrices. The character form adjusts the first description, and the gallery uses the saved layout for each drawing.

Records returned by `/api/entries` may carry a plain map of placements shared by every style, or an object with a `faces` map keyed by glyph style and an optional legacy `shared` map. A missing face uses `shared` when present. An empty face map restores the composer's layout for that face. For `/api/glyph?ids=…&v=…&layout=…`, pass only the matrix map for the requested style.

## Third-party materials

The list of Japanese era names used to disambiguate HuTime responses is adapted from the [DILA Time Authority Database](https://github.com/DILA-edu/Authority-Databases/tree/b4cf4b4/authority_time), licensed under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).

The IDS editor uses separately licensed data and fonts. See the [third-party notices](static/third-party/ids-input/NOTICE.md); redistribution rights for some materials remain unverified.

`static/unihan/` holds the radical, total stroke count, definition, readings, variants and IRG source references of each ideograph, taken from `kRSUnicode`, `kTotalStrokes`, `kDefinition`, `kMandarin`, `kCantonese`, `kJapanese`, `kHangul`, `kVietnamese`, the variant fields and the `kIRG_*Source` fields of [Unihan 18.0.0](https://www.unicode.org/Public/18.0.0/ucd/Unihan.zip) (Copyright Unicode, Inc., [Unicode License v3](https://www.unicode.org/license.txt)). `bun scripts/build-unihan.ts <Unihan.zip>` rebuilds it.

`static/irg-ws2024.tsv` holds a dated snapshot of the serial number, IDS, radical, total strokes, source references and review status of each IRG Working Set 2024 character from `hc.jsecs.org/irg/ws2024/app/chart.php` (metadata and links only, no evidence images) for client-side duplicate and status checking when adding or editing a record. `bun scripts/build-irg-ws2024.ts` rebuilds it with the fetch date recorded in its header, and `bun scripts/audit-irg-ws2024.ts` audits live exported records against it without writing to any database. `static/irg-ws-archive.tsv` holds the unified, withdrawn, and pending entries from IRG Working Sets 2017 and 2021 (rebuilt by `bun scripts/build-irg-ws-archive.ts`) so previously rejected or unified submissions are flagged alongside WS2024.

Ext. K (planned) lists records with no status that hold a WS2024 serial marked active in that snapshot; postponed, unified and withdrawn serials stay out. `src/lib/data/ws2024-active.json` holds those serials, and `bun scripts/build-ws2024-active.ts --migration <name>` rebuilds it and writes a migration that relists stored records. Each release reruns that relisting with `bun scripts/sweep-ext-k.ts --remote` after the Worker switch. The name is provisional: WS2024 v6.0 is in preparation with its block listed as TBD, and Extension K has no code points on the Plane 3 roadmap or in the Pipeline. Sources, accessed 2026-12-13:

- Ken Lunde (IRG Convenor), [Ideographic Research Group](https://www.unicode.org/irg/) — working-set table (WS2024: "Version 6.0 in preparation", block TBD; WS2015/WS2017/WS2021 → Extensions G/H/J).
- IRG, [IRG N2946 / WG 2 N5370: IRG Meeting #67 Recommendations and Action Items](https://www.unicode.org/irg/docs/n2946-Recommendations.pdf), 2026-10-15 — Recommendation M67.05 sets the WS2024 v6.0 schedule (release 2026-12-25, responses due 2027-03-12).
- Unicode, [Roadmap to the TIP](https://www.unicode.org/roadmaps/tip/) and [Proposed New Characters: The Pipeline](https://www.unicode.org/alloc/Pipeline.html) — neither lists an Extension K allocation.

`src/lib/radical-tables.ts` holds what files a description under a radical: the radical of each ideograph and the forms of each radical from `kRSUnicode`, the radicals' stroke counts from `kTotalStrokes` (both Unihan 18.0.0), the ideograph each radical and stroke character stands for from [EquivalentUnifiedIdeograph 18.0.0](https://www.unicode.org/Public/18.0.0/ucd/EquivalentUnifiedIdeograph.txt) (Copyright Unicode, Inc., [Unicode License v3](https://www.unicode.org/license.txt)), and counts over BabelStone's IDS table of how often each part of a description holds the radical. `bun scripts/build-radicals.ts <Unihan.zip> <EquivalentUnifiedIdeograph.txt>` rebuilds it.

`src/lib/unicode-age.ts` holds the version of Unicode that first assigned each code point of the ideograph blocks, taken from [DerivedAge 18.0.0](https://www.unicode.org/Public/18.0.0/ucd/DerivedAge.txt) (Copyright Unicode, Inc., [Unicode License v3](https://www.unicode.org/license.txt)). `bun scripts/build-unicode-age.ts <DerivedAge.txt>` rebuilds it.

## Cloudflare bindings

The Worker uses a D1 database (`DB`), an R2 bucket (`MEDIA`), and rate limit bindings (`ADDS` and `EDITS`). `IP_SALT` is an optional secret for hashing contributor IP addresses, and `WRITES_PAUSED=1` disables writes.

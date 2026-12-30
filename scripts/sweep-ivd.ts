import { importD1 } from './d1'

// List each record that states its place in the Ideographic Variation Database: `r:ivd` with a sequence, `x:ivd` when
// it states there is none. The release runs it after the Worker switch, so an edit the previous Worker saved cannot
// leave a record unlisted. Rows that stand are not written.
const [where] = process.argv.slice(2)
if (where !== '--local' && where !== '--remote') throw new Error('usage: bun scripts/sweep-ivd.ts --local|--remote')
const stated = `SELECT CASE WHEN c.value = 'none' THEN 'x:ivd' ELSE 'r:ivd' END AS tag, e.id AS entry_id, e.sightings, CAST(e.first_year AS INTEGER) AS year
  FROM claims c JOIN entries e ON e.id = c.entry_id WHERE c.kind = 'ivd' AND e.hidden_at IS NULL AND e.merged_into IS NULL`
importD1(where, `DELETE FROM entry_tags WHERE tag IN ('r:ivd', 'x:ivd') AND (tag, entry_id) NOT IN (SELECT tag, entry_id FROM (${stated}));
INSERT OR IGNORE INTO entry_tags(tag, entry_id, sightings, year) ${stated};
INSERT INTO tag_counts(tag, n) SELECT v.tag, (SELECT count(*) FROM entry_tags t WHERE t.tag = v.tag) FROM (SELECT 'r:ivd' AS tag UNION ALL SELECT 'x:ivd') v WHERE true
  ON CONFLICT(tag) DO UPDATE SET n = excluded.n WHERE n <> excluded.n;`)
console.log('Relisted the records that state their place in the IVD.')

// The tables ids-input looks parts up in come with its tools. Until they do, a field's editor asks an
// adapter that waits for them, so that nothing it asks is answered from an empty table and remembered.
// Positional form suggestions load their tiny TSV independently so every IDS line offers them before
// the builder tools are opened.
import { readPositionalForms, type PositionalForm } from 'ids-input'
import type { IdsAdapter } from 'ids-input/svelte'
import positional from 'ids-input/data/positional-forms.tsv?url'
import { describedTable } from './encoded'

let hand!: (adapter: IdsAdapter) => void
const tables = new Promise<IdsAdapter>(resolve => { hand = resolve })

let positionalForms: Promise<Map<string, PositionalForm>> | null = null
const readPositional = () => positionalForms ??= fetch(positional)
  .then(res => { if (!res.ok) throw new Error(String(res.status)); return res.text() })
  .then(readPositionalForms)
  .catch(error => { positionalForms = null; throw error })

/** The tools have loaded: every question a field has asked so far is answered from `adapter`. */
export const provideTables = (adapter: IdsAdapter) => hand(adapter)
export const awaitedTables: IdsAdapter = {
  structure: char => tables.then(adapter => adapter.structure(char)),
  positionalForms: readPositional,
  encoded: async sequence => {
    const char = (await describedTable()).encoded.get(sequence)
    return char ? [char] : []
  },
}

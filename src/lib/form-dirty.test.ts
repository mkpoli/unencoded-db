import { expect, test } from 'bun:test'
import { isFormDirty, serializeFormData } from './form-dirty'

test('detects text edits and clears dirty state when reverted to baseline', () => {
  const initial = new FormData()
  initial.append('ids', '⿰亻⿱七木')
  initial.append('description', 'note')
  const baseline = serializeFormData(initial)

  expect(isFormDirty(baseline, initial)).toBe(false)

  const edited = new FormData()
  edited.append('ids', '⿰亻⿱七木')
  edited.append('description', 'note updated')
  expect(isFormDirty(baseline, edited)).toBe(true)

  const reverted = new FormData()
  reverted.append('ids', '⿰亻⿱七木')
  reverted.append('description', 'note')
  expect(isFormDirty(baseline, reverted)).toBe(false)
})

test('treats repeated-field additions, removals, and reordering as dirty', () => {
  const initial = new FormData()
  initial.append('ids', '⿰亻⿱七木')
  initial.append('ids', '⿰亻𣐳')
  const baseline = serializeFormData(initial)

  const reordered = new FormData()
  reordered.append('ids', '⿰亻𣐳')
  reordered.append('ids', '⿰亻⿱七木')
  expect(isFormDirty(baseline, reordered)).toBe(true)

  const added = new FormData()
  added.append('ids', '⿰亻⿱七木')
  added.append('ids', '⿰亻𣐳')
  added.append('tag', 'han')
  expect(isFormDirty(baseline, added)).toBe(true)
})

test('ignores empty file inputs and detects attached files', () => {
  const initial = new FormData()
  initial.append('photo', new File([], ''))
  const baseline = serializeFormData(initial)

  const stillEmpty = new FormData()
  expect(isFormDirty(baseline, stillEmpty)).toBe(false)

  const withFile = new FormData()
  withFile.append('photo', new File(['abc'], 'evidence.png', { lastModified: 1700000000000 }))
  expect(isFormDirty(baseline, withFile)).toBe(true)
})

test('returns false when baseline is null', () => {
  const current = new FormData()
  current.append('description', 'x')
  expect(isFormDirty(null, current)).toBe(false)
})

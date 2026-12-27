// Deterministic snapshot of a form's submitted values, used to tell whether the reader has unsaved changes.
type FileLike = { name?: string; size?: number; lastModified?: number }

export function serializeFormData(data: FormData): string {
  const entries: [string, string][] = []
  for (const [name, raw] of data.entries()) {
    const value: unknown = raw
    if (typeof value === 'string') {
      entries.push([name, `s:${value}`])
      continue
    }
    const file = value as FileLike
    const fileName = typeof file.name === 'string' ? file.name : ''
    const size = typeof file.size === 'number' ? file.size : 0
    if (size === 0 && fileName === '') continue
    const lastModified = typeof file.lastModified === 'number' ? file.lastModified : 0
    entries.push([name, `f:${fileName}:${size}:${lastModified}`])
  }
  return JSON.stringify(entries)
}

export function isFormDirty(baseline: string | null, current: FormData): boolean {
  return baseline !== null && serializeFormData(current) !== baseline
}

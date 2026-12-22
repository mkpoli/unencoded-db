// Root boundaries survive composition; letters within a root are not separate roots.
// Rules and provenance: README.md#sources.
export function encodeZhengma(roots: readonly string[]): string | null {
  if (!roots.length || roots.some(root => !/^[a-z]{1,3}$/.test(root))) return null
  const first = roots[0], last = roots.at(-1)!
  if (roots.length === 1) return first.length === 1 ? first + 'a' : first
  if (roots.length === 2) {
    const code = first + last.slice(0, 4 - first.length)
    return code.length === 2 ? code + 'vv' : code
  }
  if (first.length === 3) return first + last[0]
  if (roots.length === 3) return first + roots[1][0] + last.slice(0, 3 - first.length)
  return first + (first.length === 1 ? roots[1][0] : '') + roots.at(-2)![0] + last[0]
}

/** These four positions suffice for composition at every parent boundary. */
export function compactZhengmaRoots(roots: string[]): string[] {
  return roots.length <= 4 ? roots : [roots[0], roots[1], roots.at(-2)!, roots.at(-1)!]
}

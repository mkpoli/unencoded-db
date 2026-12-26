// Wrangler hands a `.wasm` import over compiled. A test runner hands over the file's path.
export async function compiled(imported: unknown): Promise<WebAssembly.Module> {
  if (imported instanceof WebAssembly.Module) return imported
  const { readFile } = await import('node:fs/promises')
  return WebAssembly.compile(await readFile(String(imported)))
}

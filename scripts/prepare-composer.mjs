// ids-input imports the drawing engine as `@han-compose/composer`, so that name links to the installed
// `han-compose` and the page holds one engine. Sharded variant blocks from `han-variants` are staged
// into `static/variants/` so Vite and Cloudflare Workers ASSETS serve them alongside `static/unihan/`.
import { cpSync, existsSync, mkdirSync, rmSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'

const modules = join(process.cwd(), 'node_modules')
const alias = join(modules, '@han-compose', 'composer')

mkdirSync(join(modules, '@han-compose'), { recursive: true })
rmSync(alias, { recursive: true, force: true })
symlinkSync(join(modules, 'han-compose'), alias, 'junction')

const variantBlocks = join(modules, 'han-variants', 'data', 'blocks')
const staticVariants = join(process.cwd(), 'static', 'variants')
if (existsSync(variantBlocks)) {
  rmSync(staticVariants, { recursive: true, force: true })
  cpSync(variantBlocks, staticVariants, { recursive: true })
}
const variantIdsBlocks = join(modules, 'han-variants', 'data', 'ids')
const staticVariantsIds = join(process.cwd(), 'static', 'variants-ids')
if (existsSync(variantIdsBlocks)) {
  rmSync(staticVariantsIds, { recursive: true, force: true })
  cpSync(variantIdsBlocks, staticVariantsIds, { recursive: true })
}
const variantDataDir = join(modules, 'han-variants', 'data')
const staticVariantsMeta = join(process.cwd(), 'static', 'variants-meta')
if (existsSync(join(variantDataDir, 'components.tsv')) && existsSync(join(variantDataDir, 'layouts.tsv'))) {
  rmSync(staticVariantsMeta, { recursive: true, force: true })
  mkdirSync(staticVariantsMeta, { recursive: true })
  cpSync(join(variantDataDir, 'components.tsv'), join(staticVariantsMeta, 'components.tsv'))
  cpSync(join(variantDataDir, 'layouts.tsv'), join(staticVariantsMeta, 'layouts.tsv'))
}

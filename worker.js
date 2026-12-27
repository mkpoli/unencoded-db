import site from './.svelte-kit/cloudflare/_worker.js'
import { uncachedWhenMissing } from './src/lib/server/build-files.ts'

export default {
  fetch: async (request, env, ctx) => uncachedWhenMissing(request, await site.fetch(request, env, ctx)),
}

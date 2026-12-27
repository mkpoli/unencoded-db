<script lang="ts">
  import { FONT_BUNDLE_FILENAME, type FontBundle } from '$lib/font-preview'
  import { t } from '$lib/t'
  let { bundle = null }: { bundle?: FontBundle | null } = $props()
  let busy = $state(false), status = $state('')
  async function download() {
    busy = true
    status = t('about.fontPreparing')
    try {
      const { exportFonts } = await import('$lib/font-export')
      const blob = await exportFonts((done, total) => { status = done + ' / ' + total })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = FONT_BUNDLE_FILENAME
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 60000)
      status = ''
    } catch {
      status = t('about.fontError')
    } finally {
      busy = false
    }
  }
</script>

<div class="row">
  {#if bundle}
    <a class="button primary" href={bundle.url} download={FONT_BUNDLE_FILENAME}>{t('fonts.download')}</a>
  {:else}
    <button type="button" class="button primary" disabled={busy} onclick={download}>{t('fonts.download')}</button>
    <span role="status">{status}</span>
  {/if}
</div>

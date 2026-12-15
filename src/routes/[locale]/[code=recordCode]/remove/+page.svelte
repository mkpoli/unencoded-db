<script lang="ts">
  import Seo from '$lib/components/Seo.svelte'
  import { recordCode, recordName } from '$lib/code'
  import { href, media, t } from '$lib/t'
  let { data, form } = $props()
  const code = $derived(recordCode(data.id))
  const title = $derived(t('entry.removeTitle', { id: code }))
</script>

<Seo {title} />
<div class="page narrow stack">
  <a class="text-link back" href={href(`/${code}`)}>← {t('history.back')}</a>
  <h1>{title}</h1>
  {#if form?.error}<p class="notice bad" role="alert">{t(`error.${form.error}`)}</p>{/if}
  <div class="card">
    {#if data.cover}<img src={media(data.cover)} alt="" width="64" height="64" />{/if}
    <div class="meta">
      <div class="name"><span class="code">{code}</span> <span lang="zh-Hant">{recordName(data.id)}</span>{#if data.ids}{' · '}<span class="ids">{data.ids}</span>{/if}</div>
      <div class="muted small">{t('entry.sightings')}: {data.sightings}</div>
    </div>
  </div>
  <form class="stack" method="POST">
    <input type="hidden" name="rev" value={data.rev} />
    <input type="hidden" name="mark" value={data.mark} />
    <div class="field"><label for="summary">{t('entry.removeReason')}</label><input id="summary" class="input" name="summary" maxlength="500" value={form?.summary ?? ''} /></div>
    <div class="row">
      <button class="button danger" type="submit" disabled={form?.error === 'conflict'}>{t('entry.remove')}</button>
      <a class="button" href={href(`/${code}`)}>{t('form.cancel')}</a>
    </div>
  </form>
</div>

<style>
  .back { align-self: start; color: var(--muted) }
  .card { display: flex; align-items: center; gap: 16px; padding: 16px 20px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface) }
  .card img { width: 64px; height: 64px; object-fit: contain; border-radius: 6px; background: var(--surface-sunken); flex: 0 0 auto }
  .meta { display: flex; flex-direction: column; gap: 4px; min-width: 0 }
  .name { font-size: 16px; font-weight: 600; overflow-wrap: anywhere }
  .code { font-family: var(--mono); font-size: 14px; color: var(--muted) }
  .ids { font-weight: 400 }
</style>

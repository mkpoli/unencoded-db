<script lang="ts">
  import RadioPill from '$lib/components/RadioPill.svelte'
  import RetireGate from '$lib/components/RetireGate.svelte'
  import Seo from '$lib/components/Seo.svelte'
  import { recordCode, recordName } from '$lib/code'
  import { RETIRE_REASONS, retireReason, type RetireReason } from '$lib/retire'
  import { href, media, t } from '$lib/t'
  let { data, form } = $props()
  // svelte-ignore state_referenced_locally
  let reason = $state<RetireReason | null>(retireReason(form?.reason))
  const code = $derived(recordCode(data.id))
  const title = $derived(t(data.standing.may ? 'entry.removeTitle' : 'entry.proposeRemoveTitle', { id: code }))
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
  <!-- Whoever may not retire the number sends the same reason to the moderators. -->
  <form class="stack" method="POST" action={data.standing.may ? undefined : href(`/${code}/report`)}>
    {#if data.standing.may}
      <input type="hidden" name="rev" value={data.rev} />
      <input type="hidden" name="mark" value={data.mark} />
    {/if}
    <fieldset class="reasons">
      <legend>{t('entry.removeReason')}</legend>
      {#each RETIRE_REASONS as value (value)}<RadioPill name={data.standing.may ? 'reason' : 'removal'} {value} label={t(`retired.reason.${value}`)} required checked={reason === value} onchange={() => reason = value} />{/each}
    </fieldset>
    <div class="field"><label class:required={reason === 'other'} for="note">{t('retired.note')}</label><input id="note" class="input" name={data.standing.may ? 'summary' : 'reason'} maxlength="500" required={reason === 'other'} value={form?.summary ?? ''} /></div>
    <div class="row">
      {#if data.standing.may}<button class="button danger" type="submit" disabled={form?.error === 'conflict'}>{t('entry.remove')}</button>
      {:else}<button class="button primary" type="submit">{t('entry.proposeRemove')}</button><RetireGate label={t('entry.remove')} changes={data.standing.changes} signedIn={data.standing.signedIn} />{/if}
      <a class="button" href={href(`/${code}`)}>{t('form.cancel')}</a>
    </div>
  </form>
</div>

<style>
  .reasons { display: flex; flex-wrap: wrap; gap: 8px; min-width: 0; margin: 0; padding: 0; border: 0 }
  .reasons legend { margin-bottom: 6px; padding: 0; font-weight: 500 }
  .back { align-self: start; color: var(--muted) }
  .card { display: flex; align-items: center; gap: 16px; padding: 16px 20px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface) }
  .card img { width: 64px; height: 64px; object-fit: contain; border-radius: 6px; background: var(--surface-sunken); flex: 0 0 auto }
  .meta { display: flex; flex-direction: column; gap: 4px; min-width: 0 }
  .name { font-size: 16px; font-weight: 600; overflow-wrap: anywhere }
  .code { font-family: var(--mono); font-size: 14px; color: var(--muted) }
  .ids { font-weight: 400 }
</style>

<script lang="ts">
  import Seo from '$lib/components/Seo.svelte'
  import RecordPicker from '$lib/components/RecordPicker.svelte'
  import { recordCode } from '$lib/code'
  import { href, t } from '$lib/t'
  let { data, form } = $props()
</script>

<Seo title={t('report.title')} />
<div class="page narrow stack">
  <a class="text-link back" href={href(`/${recordCode(data.target.entry)}`)}>← {t('history.back')}</a>
  <h1>{form?.removal ? t('entry.proposeRemoveTitle', { id: recordCode(data.target.entry) }) : t(form?.mergeWith ? 'duplicate.propose' : 'report.title')}</h1>
  {#if form?.sent}
    <p role="status">{t('report.sent')}</p>
  {:else}
    {#if !form?.removal && !form?.mergeWith}<h2>{t('duplicate.title')}</h2>
    <form method="GET" action={href(`/${recordCode(data.target.entry)}/duplicate`)} class="row find">
      <RecordPicker id="of" name="of" exclude={data.target.entry} label={t('duplicate.of')} placeholder={t('duplicate.of')} />
      <button class="button primary" type="submit">{t('duplicate.compare')}</button>
    </form>
    <p class="muted">{t('report.hint')}</p>{/if}
    {#if form?.error}<p class="notice bad" role="alert">{t(`error.${form.error}`)}</p>{/if}
    <form method="POST" class="stack">
      {#if form?.removal}<input type="hidden" name="removal" value={form.removal} />{/if}
      {#if form?.mergeWith}<input type="hidden" name="merge_with" value={form.mergeWith} />{/if}
      <div class="field">
        <label for="reason">{t('error.reason')}</label>
        <textarea class="input" id="reason" name="reason" rows="5" maxlength="2000" required={form?.removal ? form.removal === 'other' : !form?.mergeWith}>{form?.reason ?? ''}</textarea>
      </div>
      <div><button class="button primary" type="submit">{t(form?.removal ? 'entry.proposeRemove' : form?.mergeWith ? 'duplicate.propose' : 'report.send')}</button></div>
    </form>
  {/if}
</div>
<style>
  .back { align-self: start; color: var(--muted) }
  h2 { font-size: 16px; font-weight: 600 }
</style>

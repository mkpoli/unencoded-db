<script lang="ts">
  // Why a record that waits is not shown: its number is retired with the reason.
  import RadioPill from '$lib/components/RadioPill.svelte'
  import { RETIRE_REASONS, retireReason, type RetireReason } from '$lib/retire'
  import { t } from '$lib/t'
  let { action, entry, version, failed = null }: { action: string; entry: number; version: number; failed?: { reason: string | null; summary: string } | null } = $props()
  // svelte-ignore state_referenced_locally
  let reason = $state<RetireReason | null>(retireReason(failed?.reason))
</script>

<form method="POST" {action}>
  <input type="hidden" name="entry" value={entry} />
  <input type="hidden" name="version" value={version} />
  {#if failed}<p class="notice bad" role="alert">{t('error.reason')}</p>{/if}
  <fieldset>
    <legend>{t('entry.removeReason')}</legend>
    {#each RETIRE_REASONS as value (value)}<RadioPill name="reason" {value} label={t(`retired.reason.${value}`)} required checked={reason === value} onchange={() => reason = value} />{/each}
  </fieldset>
  <div class="field"><label class:required={reason === 'other'} for="refuse-{entry}">{t('retired.note')}</label><input id="refuse-{entry}" class="input" name="summary" maxlength="500" required={reason === 'other'} value={failed?.summary ?? ''} /></div>
  <div><button class="button danger" type="submit">{t('check.refuse')}</button></div>
</form>

<style>
  form { display: grid; gap: 12px }
  fieldset { display: flex; flex-wrap: wrap; gap: 8px; min-width: 0; margin: 0; padding: 0; border: 0 }
  legend { margin-bottom: 6px; padding: 0; font-weight: 500 }
  p { margin: 0 }
</style>

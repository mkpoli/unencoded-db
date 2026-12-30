<script lang="ts">
  // An action on a record's number that this person may not take yet, shown inactive. Pressing it, or resting
  // on it, says why: the changes it takes and the ones they have saved, or that they are not signed in.
  import { RETIRE_OVER } from '$lib/retire'
  import { page } from '$app/state'
  import { t } from '$lib/t'

  let { label, changes, signedIn, link = false }: { label: string; changes: number; signedIn: boolean; link?: boolean } = $props()
  const id = $props.id()
  const reason = $derived(page.data.hold ? t('hold.gate') : changes > RETIRE_OVER && !signedIn ? t('nav.signIn') : t('retired.needs', { n: RETIRE_OVER, changes }))
</script>

<button type="button" class={link ? 'gate link' : 'gate button'} style="anchor-name: --{id}-gate" aria-label="{label} · {reason}" title={reason} popovertarget="{id}-gate"><span>{label}</span></button>
<span class="reason" id="{id}-gate" popover="auto" style="position-anchor: --{id}-gate" role="status">{reason}</span>

<style>
  .gate span { opacity: .5 }
  .gate.button:hover { border-color: var(--line) }
  .link { padding: 0; border: 0; background: none; color: inherit; font: inherit }
  .reason {
    max-inline-size: min(320px, calc(100vw - 32px)); padding: 8px 10px;
    border: 1px solid var(--line); border-radius: 8px; background: var(--surface); color: inherit;
    font-size: 13px; line-height: 1.5; box-shadow: 0 6px 20px rgb(0 0 0 / 14%);
  }
  @supports (position-area: bottom) {
    .reason { inset: auto; margin: 6px 12px; position-area: bottom span-all; justify-self: anchor-center; position-try-fallbacks: flip-block }
  }
</style>

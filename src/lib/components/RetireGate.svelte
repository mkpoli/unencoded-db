<script lang="ts">
  // An action on a record's number that this person may not take yet, shown inactive. Its tooltip counts the
  // changes they have saved, or asks an account that is not signed in to sign in.
  import { RETIRE_OVER } from '$lib/retire'
  import { t } from '$lib/t'

  let { label, changes, signedIn, link = false }: { label: string; changes: number; signedIn: boolean; link?: boolean } = $props()
  const state = $derived(changes > RETIRE_OVER && !signedIn ? t('nav.signIn') : `${changes} / ${RETIRE_OVER}`)
</script>

<button type="button" class={link ? 'gate link' : 'gate button'} aria-disabled="true" aria-label="{label} · {state}" title={state}>{label}</button>

<style>
  .gate { opacity: .5; cursor: not-allowed }
  .gate.button:hover { border-color: var(--line) }
  .link { padding: 0; border: 0; background: none; color: inherit }
</style>

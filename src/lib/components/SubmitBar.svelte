<script lang="ts">
  // The buttons that end a form. With `sticky`, they stay at the foot of the window while the form is longer
  // than it, and the terms stand above them. While `busy`, a picture is still being prepared: the button
  // says so and holds the form back.
  import { page } from '$app/state'
  import { isFormDirty, serializeFormData } from '$lib/form-dirty'
  import { t } from '$lib/t'

  let {
    busy = false,
    disabled = false,
    label,
    cancel,
    oncancel,
    sticky = false,
    trackDirty = sticky,
    initialDirty = false,
    resetKey = '',
  }: {
    busy?: boolean
    disabled?: boolean
    label?: string
    cancel?: string
    oncancel?: (event: MouseEvent) => void
    sticky?: boolean
    trackDirty?: boolean
    initialDirty?: boolean
    resetKey?: string
  } = $props()
  const name = $derived((page.data as { person?: { name: string } | null }).person?.name)

  // A form is sent once: a second press while the first is on its way would save the same thing twice.
  let button = $state<HTMLButtonElement>()
  let sent = $state(false)
  let dirty = $state(false)
  const RESEND_AFTER = 10_000
  $effect(() => {
    const form = button?.form
    if (!form) return
    // Added after the form's own handlers, so one of them may already have held the form back.
    let wait: ReturnType<typeof setTimeout> | undefined
    // A page brought back by the browser's back button is a form to fill in again, and so is one that was
    // changed, or whose sending the reader stopped: the page stays, and nothing else says it never arrived.
    // The browser can report a change while the page is still being updated, when a field in use is replaced;
    // state cannot be set there, so nothing is done unless the form was sent, and then only after the update.
    const again = () => {
      if (wait === undefined) return
      clearTimeout(wait)
      wait = undefined
      queueMicrotask(() => { sent = false })
    }
    const once = (event: SubmitEvent) => {
      if (event.defaultPrevented) return
      if (disabled || busy || sent) return event.preventDefault()
      sent = true
      wait = setTimeout(again, RESEND_AFTER)
    }
    form.addEventListener('submit', once)
    form.addEventListener('input', again)
    form.addEventListener('change', again)
    window.addEventListener('pageshow', again)
    return () => { clearTimeout(wait); form.removeEventListener('submit', once); form.removeEventListener('input', again); form.removeEventListener('change', again); window.removeEventListener('pageshow', again) }
  })

  $effect(() => {
    void resetKey
    const form = button?.form
    if (!form || !trackDirty) { dirty = false; return }
    let baseline: string | null = null
    let captureFrame = 0
    let checkFrame = 0
    dirty = initialDirty
    const capture = () => {
      captureFrame = 0
      if (initialDirty) return
      baseline = serializeFormData(new FormData(form))
      dirty = false
    }
    const check = () => {
      checkFrame = 0
      if (baseline === null) {
        if (initialDirty) dirty = true
        return
      }
      dirty = isFormDirty(baseline, new FormData(form))
    }
    const scheduleCheck = () => {
      cancelAnimationFrame(checkFrame)
      checkFrame = requestAnimationFrame(check)
    }
    const onReset = () => {
      cancelAnimationFrame(captureFrame)
      cancelAnimationFrame(checkFrame)
      captureFrame = requestAnimationFrame(() => {
        captureFrame = 0
        baseline = serializeFormData(new FormData(form))
        dirty = false
      })
    }
    if (!initialDirty) captureFrame = requestAnimationFrame(capture)
    form.addEventListener('input', scheduleCheck)
    form.addEventListener('change', scheduleCheck)
    form.addEventListener('click', scheduleCheck)
    form.addEventListener('reset', onReset)
    const observer = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(scheduleCheck)
      : null
    observer?.observe(form, { subtree: true, childList: true, attributes: true, attributeFilter: ['value', 'checked', 'selected'] })
    return () => {
      cancelAnimationFrame(captureFrame)
      cancelAnimationFrame(checkFrame)
      observer?.disconnect()
      form.removeEventListener('input', scheduleCheck)
      form.removeEventListener('change', scheduleCheck)
      form.removeEventListener('click', scheduleCheck)
      form.removeEventListener('reset', onReset)
    }
  })

  const showDirty = $derived(trackDirty && dirty && !disabled && !sent)
</script>

{#snippet terms()}<p class="hint">{#if name}{t('form.as', { name })}{' '}{/if}{t('form.terms')}</p>{/snippet}

{#if sticky}{@render terms()}{/if}
<div class:sticky-wrap={sticky}>
  <div class="bar" class:sticky data-submit-bar={sticky ? '' : undefined}>
    <button
      type="submit"
      class="button primary"
      bind:this={button}
      {disabled}
      aria-disabled={disabled || busy || sent ? 'true' : undefined}
      onclick={event => { if (disabled || busy || sent) event.preventDefault() }}
    >{busy ? t('field.imageWorking') : label ?? t('form.save')}</button>
    {#if cancel}<a class="button" href={cancel} onclick={oncancel}>{t('form.cancel')}</a>{/if}
    {#if trackDirty}<span class="dirty" class:sr-only={!showDirty} role="status">{#if showDirty}<span class="dot" aria-hidden="true"></span>{t('form.unsaved')}{/if}</span>{/if}
    {#if !sticky}{@render terms()}{/if}
  </div>
</div>

<style>
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 12px }
  .bar p { flex: 1 1 260px; min-width: 0 }
  .button[aria-disabled="true"] { opacity: .5; cursor: default }
  .dirty { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--accent); font-weight: 500 }
  .dot { inline-size: 7px; block-size: 7px; border-radius: 50%; background: currentColor; flex: none }
  /* Nothing scrolled into view comes to rest under the bar. */
  :global(html):has(.sticky-wrap) { scroll-padding-block-end: calc(84px + env(safe-area-inset-bottom, 0px)) }
  /* Wide enough to cover the focus rings of what scrolls under it. */
  .sticky-wrap {
    position: sticky;
    inset-block-end: 0;
    z-index: 3;
    margin-inline: calc(var(--submit-bar-bleed-x, 6px) * -1);
    margin-block-end: calc(var(--submit-bar-bleed-bottom, 0px) * -1);
    container-type: scroll-state;
    container-name: submit-bar;
  }
  .sticky {
    padding: 12px var(--submit-bar-bleed-x, 6px) calc(12px + env(safe-area-inset-bottom, 0px));
    border-top: 1px solid var(--line);
    border-end-start-radius: var(--submit-bar-radius, 0px);
    border-end-end-radius: var(--submit-bar-radius, 0px);
    background: var(--submit-bar-bg, var(--paper));
    transition: box-shadow .18s ease, border-color .18s ease;
  }
</style>

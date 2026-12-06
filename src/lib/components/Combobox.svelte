<script lang="ts" module>
  export type ComboOption = { key?: string; more?: boolean; label: string; hint?: string; terms?: string; group?: number; groupLabel?: string }
</script>

<script lang="ts">
  import type { Snippet } from 'svelte'
  import { nameKey as fold } from '../name-key'

  // A text field with a list to choose from: the list narrows to what is typed, and whatever is typed is kept
  // when nothing in it fits. It is a plain input until scripts run. The pattern is the ARIA editable combobox
  // with list autocomplete: arrow keys move through the list, Enter takes an option, Escape folds the list.
  // `onchange` hears the value once it is settled: an option taken, or the field left.
  // `takeFirst` lets Enter take the first option when the list is open and none is chosen, for a list that
  // answers a search rather than offering values to type. `empty` is shown in the open list when it has no options.
  let { id, name, value = $bindable(''), options, labelledby, maxlength, placeholder, required = false, takeFirst = false, empty, filter = true, onopen, onquery, onchange, onselect, onmore, optionContent }: {
    optionContent?: Snippet<[ComboOption]>; id: string; name: string; value?: string; options: readonly ComboOption[]; labelledby?: string; maxlength?: number; placeholder?: string; required?: boolean; takeFirst?: boolean; empty?: string; filter?: boolean; onopen?: () => void; onquery?: (text: string) => void; onchange?: (value: string) => void; onselect?: (option: ComboOption) => void; onmore?: () => void
  } = $props()

  let open = $state(false)
  let activeKey = $state<string | null>(null)
  let list = $state<HTMLUListElement>()

  // A value that is already an option shows the whole list, so the other options are there to change to.
  const shown = $derived.by(() => {
    const typed = fold(value)
    if (!filter || !typed || options.some(option => fold(option.label) === typed)) return options
    return options.filter(option => option.more || fold(`${option.label} ${option.hint ?? ''} ${option.terms ?? ''}`).includes(typed))
  })
  // Remote suggestions can reorder while an arrow-key selection is active.
  const active = $derived(activeKey === null ? -1 : shown.findIndex(option => (option.key ?? option.label) === activeKey))
  const expanded = $derived(open && shown.length > 0)
  const listed = $derived(expanded || (open && !!empty))
  const optionId = (index: number) => `${id}-option-${index}`
  const startsGroup = (index: number) => index === 0 || shown[index].group !== shown[index - 1].group

  function show() {
    if (!open) onopen?.()
    open = true
  }
  function take(option: ComboOption) {
    if (option.more) {
      const last = shown.at(-2)
      activeKey = last?.key ?? last?.label ?? null
      onmore?.()
      return
    }
    value = option.label
    open = false
    activeKey = null
    onchange?.(value)
    onselect?.(option)
  }
  function move(step: number) {
    show()
    if (!shown.length) return
    const next = active < 0 ? (step > 0 ? 0 : shown.length - 1) : (active + step + shown.length) % shown.length
    activeKey = shown[next].key ?? shown[next].label
    queueMicrotask(() => list?.querySelector(`#${CSS.escape(optionId(active))}`)?.scrollIntoView({ block: 'nearest' }))
  }
  function keydown(event: KeyboardEvent) {
    if (event.isComposing) return
    if (event.key === 'ArrowDown') { event.preventDefault(); if (event.altKey) show(); else move(1) }
    else if (event.key === 'ArrowUp') { event.preventDefault(); if (event.altKey) { open = false; activeKey = null } else move(-1) }
    else if (event.key === 'Enter' && expanded && (active >= 0 || takeFirst)) { const option = shown[Math.max(active, 0)]; if (option) { event.preventDefault(); take(option) } }
    else if (event.key === 'Escape' && open) { event.preventDefault(); open = false; activeKey = null }
  }
</script>

<div class="combo">
  <input
    {id} {name} {maxlength} {placeholder} {required} class="input" type="text" role="combobox" autocomplete="off" spellcheck="false"
    aria-autocomplete="list" aria-expanded={listed} aria-controls="{id}-list" aria-labelledby={labelledby}
    aria-activedescendant={expanded && shown[active] ? optionId(active) : undefined}
    bind:value onclick={show} onkeydown={keydown} oninput={event => { show(); activeKey = null; onquery?.(event.currentTarget.value) }} onblur={() => { open = false; activeKey = null; onchange?.(value) }}
  />
  <span class="chevron" aria-hidden="true">⌄</span>
  <ul bind:this={list} id="{id}-list" role="listbox" aria-labelledby={labelledby} hidden={!listed}>
    {#each shown as option, index (index)}
      {#if startsGroup(index) && option.groupLabel}<li class="group" role="presentation" aria-hidden="true">{option.groupLabel}</li>{/if}
      <!-- The input takes the keys for the list and names the active option, as the combobox pattern has it. -->
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <li
        id={optionId(index)} role="option" aria-selected={index === active} class:active={index === active}
        class:chosen={!option.key && fold(option.label) === fold(value)} class:break={!option.groupLabel && index > 0 && option.group !== shown[index - 1].group}
        aria-label={option.groupLabel ? `${option.groupLabel}: ${option.label}` : undefined}
        onpointerdown={event => event.preventDefault()} onclick={() => take(option)}
      >
        {#if optionContent && !option.more}{@render optionContent(option)}
        {:else}<span>{option.label}</span>{#if option.hint}<span class="hint">{option.hint}</span>{/if}{/if}
      </li>
    {:else}
      <li class="empty" role="option" aria-selected="false" aria-disabled="true">{empty}</li>
    {/each}
  </ul>
</div>

<style>
  .combo { position: relative }
  .combo .input { padding-inline-end: 36px }
  .chevron { position: absolute; inset-inline-end: 13px; top: 50%; translate: 0 -60%; color: var(--muted); pointer-events: none }
  ul { position: absolute; inset-inline: 0; top: calc(100% + 4px); z-index: 20; max-height: min(320px, 50dvh); margin: 0; padding: 4px; overflow-y: auto; overscroll-behavior: contain; scrollbar-color: var(--line-strong) transparent; list-style: none; border: 1px solid var(--line-strong); border-radius: 7px; background: var(--surface); box-shadow: 0 8px 24px rgb(0 0 0 / 14%) }
  ul[hidden] { display: none }
  li { display: flex; align-items: baseline; gap: 8px; min-height: 38px; padding: 8px 10px; border-radius: 5px; cursor: pointer }
  li:hover, li.active { background: var(--surface-selected) }
  li.chosen { color: var(--accent); font-weight: 500 }
  li.break { margin-top: 5px; position: relative }
  li.break::before { content: ''; position: absolute; inset-inline: 6px; top: -3px; border-top: 1px solid var(--line) }
  li.group { position: sticky; top: 0; z-index: 1; min-height: 0; margin: 0 -4px; padding: 7px 14px 4px; color: var(--muted); font-size: 11px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; background: var(--surface); cursor: default }
  li.group:hover { background: var(--surface) }
  li.empty { color: var(--muted); cursor: default }
  li.empty:hover { background: none }
  .hint { color: var(--muted); font-size: 12.5px; font-weight: 400 }
</style>

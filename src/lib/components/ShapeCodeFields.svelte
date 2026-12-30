<script lang="ts">
  // Manual shape-code overrides (Cangjie 5, Wubi 86, Four-Corner, Ashide, Five-Stroke)
  // that supersede IDS-derived codes for their method on this record.
  import { untrack } from 'svelte'
  import { CLAIM_LIMITS } from '$lib/claims'
  import { SHAPE_METHODS, SHAPE_METHOD_INFO, type DerivedShapeCode, type ShapeMethod } from '$lib/shape-codes'
  import { t } from '$lib/t'

  type Row = { method: ShapeMethod; code: string }
  let { values = [], stated = $bindable([]) }: { values?: DerivedShapeCode[]; stated?: string[] } = $props()

  const uid = $props.id()
  let rows = $state<Row[]>(untrack(() => values.length ? values.map(v => ({ method: v.method, code: v.code })) : [{ method: 'cj5', code: '' }]))

  $effect.pre(() => {
    stated = rows.filter(item => item.code.trim()).map(item => `${t(`input.method.${item.method}`)} ${item.code.trim()}`)
  })
</script>

<div class="group" role="group" aria-label={t('field.shapeCodes')}>
  <input type="hidden" name="shape_codes_present" value="1" />
  {#if rows.length}<div class="head" aria-hidden="true"><span>{t('input.scheme')}</span><span>{t('input.codeLabel')}</span><span></span></div>{/if}
  {#each rows as item, index}
    <div class="row">
      <select id="{uid}-method-{index}" class="input" name="shape_code_method" bind:value={item.method} aria-label="{t('input.scheme')} {index + 1}">
        {#each SHAPE_METHODS as method (method)}<option value={method}>{t(`input.method.${method}`)}</option>{/each}
      </select>
      <input
        id="{uid}-code-{index}"
        class="input mono"
        name="shape_code_value"
        maxlength={CLAIM_LIMITS.shape_code.length}
        bind:value={item.code}
        placeholder={SHAPE_METHOD_INFO[item.method].keys}
        aria-label="{t('input.codeLabel')} {index + 1}"
        autocomplete="off"
        autocorrect="off"
        autocapitalize="none"
        spellcheck="false"
      />
      {#if rows.length > 1 || item.code}
        <button class="remove" type="button" aria-label="{t('field.encodingRemove')} {index + 1}" title={t('field.encodingRemove')} onclick={() => rows.splice(index, 1)}><span aria-hidden="true">×</span></button>
      {/if}
    </div>
  {/each}
  {#if rows.length < CLAIM_LIMITS.shape_code.max}
    <button class="text-button" type="button" onclick={() => rows.push({ method: 'cj5', code: '' })}>+ {t('field.shapeCodeAdd')}</button>
  {/if}
</div>

<style>
  .group { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; min-width: 0 }
  .head, .row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 28px; align-items: start; gap: 8px; width: 100% }
  .head { font-weight: 500 }
  .remove { width: 28px; height: 42px; padding: 0; border: 0; background: none; color: var(--muted); font-size: 18px; line-height: 1; cursor: pointer }
  .remove:hover { color: var(--wrong) }
</style>

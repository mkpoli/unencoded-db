<script lang="ts">
  import { untrack } from 'svelte'
  import Seo from '$lib/components/Seo.svelte'
  import PictureList from '$lib/components/PictureList.svelte'
  import StoredPicture from '$lib/components/StoredPicture.svelte'
  import SightingFields from '$lib/components/SightingFields.svelte'
  import SubmitBar from '$lib/components/SubmitBar.svelte'
  import { MEDIA_MAX } from '$lib/limits'
  import { overweight } from '$lib/weigh'
  import { tick } from 'svelte'
  import { href, t } from '$lib/t'
  import { recordCode } from '$lib/code'
  let { data, form } = $props()
  let adding = $state(false), found = $state(false)
  let marking = $state<Record<number, boolean>>({})
  const busy = $derived(adding || found || Object.values(marking).some(Boolean))
  let pictures = $state<PictureList>()
  const title = $derived(t('sighting.editTitle', { id: recordCode(data.id) }))
  let removed = $state<string[]>(untrack(() => form?.removeMedia ?? []))
  const drawn = $derived(form?.marks?.length === data.sighting.media.length ? form.marks : null)
  const room = $derived(MEDIA_MAX - data.sighting.media.length + removed.length)
  // A form heavier than the server takes is stopped here, where what was typed is still on the page.
  let heavy = $state(false)
  let notice = $state<HTMLElement>()
  async function weigh(event: SubmitEvent) {
    heavy = overweight(event.currentTarget as HTMLFormElement)
    if (!heavy) return
    event.preventDefault()
    await tick()
    notice?.scrollIntoView({ block: 'center' })
  }
</script>

<Seo {title} />
<div class="page narrow stack">
  <h1>{title}</h1>
  {#if heavy || form?.error}<p class="notice bad" role="alert" bind:this={notice}>{heavy ? t('error.tooLarge') : t(`error.${form?.error}`, { most: MEDIA_MAX })}</p>{/if}
  <form class="stack" method="POST" enctype="multipart/form-data" onsubmit={weigh}>
    <input type="hidden" name="rev" value={data.sighting.rev} />
    <section class="panel stack">
      {#if data.sighting.media.length}
        <div class="current">
          {#each data.sighting.media as picture, position (`${position}:${picture.image_key}`)}
            <StoredPicture {picture} {position} drawn={drawn?.[position] ?? null} bind:removed onready={(working) => marking[position] = working} />
          {/each}
        </div>
      {/if}
      <PictureList bind:this={pictures} max={room} onready={(working) => adding = working} />
      <SightingFields values={form?.values ?? data.sighting} siblings={data.siblings} onphotos={files => pictures?.offer(files)} onready={working => found = working} />
      <div class="field"><label for="summary">{t('form.summary')}</label><input id="summary" class="input" name="summary" maxlength="500" value={form?.summary ?? ''} /></div>
    </section>
    {#if data.linked.items.length}
      <fieldset class="panel stack sync">
        <legend>{t('sighting.syncTitle')}</legend>
        <label class="sync-check">
          <input type="checkbox" name="sync_linked" value="1" checked={form?.syncLinked ?? false} />
          <span>{t(data.linked.more ? 'sighting.syncMore' : 'sighting.syncLabel', { n: data.linked.items.length })}</span>
        </label>
        <div class="row linked-list">
          {#each data.linked.items as item (item.id)}
            <a class="badge linked" href={href(`/${recordCode(item.entry_id)}#sighting-${item.id}`)} target="_blank" rel="noopener">{recordCode(item.entry_id)} #{item.id}{#if item.ids}{' · '}{item.ids}{/if}</a>
          {/each}
        </div>
      </fieldset>
    {/if}
    <SubmitBar {busy} disabled={form?.error === 'conflict'} initialDirty={Boolean(form?.error)} resetKey={`${data.sighting.id}:${data.sighting.rev}:${Boolean(form?.error)}`} cancel={href(`/${recordCode(data.id)}`)} sticky />
  </form>
  <div class="row elsewhere"><a class="text-link" href={href(`/${recordCode(data.id)}/sighting/${data.sighting.id}/move`)}>{t('sighting.moveLink')}</a><a class="text-link remove" href={href(`/${recordCode(data.id)}/sighting/${data.sighting.id}/remove`)}>{t('sighting.removeLink')}</a></div>
</div>
<style>
  .elsewhere { gap:8px 20px } .remove { color:var(--wrong) }
  .panel { padding:20px; border:1px solid var(--line); border-radius:10px; background:var(--surface); margin:0 }
  .current { display:flex; flex-direction:column; gap:16px }
  .sync legend { padding:0 6px; font-weight:600 }
  .sync-check { display:flex; align-items:flex-start; gap:10px; cursor:pointer }
  .sync-check input { flex:none; margin:3px 0 0; accent-color:var(--accent) }
  .linked-list { gap:6px; flex-wrap:wrap }
  .linked { text-decoration:none }
  @media(max-width:700px) { .panel { padding:16px } }
</style>

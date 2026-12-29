<script lang="ts">
  import AgentBadge from '$lib/components/AgentBadge.svelte'
  import HistoryList from '$lib/components/HistoryList.svelte'
  import CheckList from '$lib/components/CheckList.svelte'
  import HoldList from '$lib/components/HoldList.svelte'
  import WarningList from '$lib/components/WarningList.svelte'
  import { WARNING_NOTE_MAX } from '$lib/warning'
  import Seo from '$lib/components/Seo.svelte'
  import { day, href, t } from '$lib/t'
  let { data, form } = $props()
</script>

<Seo title={t('person.title', { name: data.person.name })} />
<div class="page narrow stack">
  <div class="stack intro">
    <h1>{t('person.title', { name: data.person.name })}</h1>
    <p class="muted small">{t('person.since', { date: day(data.person.created_at) })}</p>
    {#if data.agents.length}
      <div class="agents">
        <span class="muted small">{t('person.agents')}</span>
        <ul class="agent-list">
          {#each data.agents as agent (`${agent.name}\u0000${agent.model ?? ''}`)}<li><AgentBadge name={agent.name} model={agent.model} labeled={false} /></li>{/each}
        </ul>
      </div>
    {/if}
  </div>
  {#if data.mergeable}
    <form class="merge" method="POST" action="?/merge">
      <div class="field">
        <label for="merge-into">{t('person.mergeInto')}</label>
        <input id="merge-into" class="input" name="into" required autocomplete="off" value={form?.into ?? ''} />
      </div>
      <div class="grid-2">
        <div class="field">
          <label for="merge-agent">{t('person.mergeAgent')}</label>
          <input id="merge-agent" class="input" name="agent" maxlength="80" autocomplete="off" placeholder={t('person.mergeAgentPlaceholder')} value={form?.agent ?? ''} />
        </div>
        <div class="field">
          <label for="merge-model">{t('person.mergeModel')}</label>
          <input id="merge-model" class="input" name="model" maxlength="80" autocomplete="off" placeholder={t('person.mergeModelPlaceholder')} value={form?.model ?? ''} />
        </div>
      </div>
      <div class="row">
        {#if form && 'target' in form && form.target}
          <input type="hidden" name="confirm" value={form.target.id} />
          <input type="hidden" name="confirm_agent" value={form.agent ?? ''} />
          <input type="hidden" name="confirm_model" value={form.model ?? ''} />
          <button class="button danger">{t('person.mergeConfirm', { name: form.target.name })}</button>
        {:else}
          <button class="button">{t('person.merge')}</button>
        {/if}
      </div>
      {#if form && 'target' in form && form.target}
        <p class="small muted preview">
          <span><a class="text-link" href={href(`/u/${form.target.id}`)}>{form.target.name}</a> · {t(form.target.changes === 1 ? 'people.change' : 'people.changes', { n: form.target.changes })}</span>
          {#if form.agent}<AgentBadge name={form.agent} model={form.model || null} />{/if}
        </p>
      {/if}
      {#if form && 'merge' in form && form.merge}<p class="notice bad" role="alert">{t(({ missing: 'person.mergeMissing', self: 'person.mergeSelf', banned: 'person.mergeBanned', stopped: 'person.mergeStopped', agent: 'person.mergeAgentInvalid', model: 'person.mergeModelInvalid' } as const)[form.merge])}</p>{/if}
    </form>
  {/if}
  {#if data.warnings}
    <section class="warned">
      <h2>{t('warning.list')}</h2>
      <WarningList warnings={data.warnings} />
      <details open={Boolean(form && 'warn' in form)}>
        <summary>{t('warning.send')}</summary>
        <form class="merge" method="POST" action="?/warn">
          <div class="field"><label for="warn-records">{t('nav.browse')}</label><input id="warn-records" class="input" name="records" required autocomplete="off" placeholder="R+0006, R+0007" value={form && 'warn' in form ? form.records : ''} /></div>
          <div class="field"><label for="warn-note">{t('warning.note')}</label><textarea id="warn-note" class="input" name="note" rows="3" maxlength={WARNING_NOTE_MAX}>{form && 'warn' in form ? form.note : ''}</textarea></div>
          {#if form && 'warn' in form}<p class="notice bad" role="alert">{t('warning.unknown')}</p>{/if}
          <div><button class="button">{t('warning.send')}</button></div>
        </form>
      </details>
    </section>
  {/if}
  {#if data.checks}
    <section class="warned">
      <h2>{t('check.title')}</h2>
      <CheckList checks={data.checks} />
      {#if data.checks.every(check => check.ended_at)}<details open={Boolean(form && 'check' in form)}>
        <summary>{t('check.give')}</summary>
        <form class="merge" method="POST" action="?/check">
          <div class="field"><label for="check-note">{t('hold.reason')}</label><textarea id="check-note" class="input" name="note" rows="3" required maxlength={WARNING_NOTE_MAX}>{form && 'check' in form ? form.note : ''}</textarea></div>
          {#if form && 'check' in form && form.check}<p class="notice bad" role="alert">{t(({ note: 'hold.noReason', moderator: 'check.moderator', checked: 'check.already', missing: 'error.notFound' } as const)[form.check])}</p>{/if}
          <div><button class="button">{t('check.start')}</button></div>
        </form>
      </details>{/if}
    </section>
  {/if}
  {#if data.holds}
    <section class="warned">
      <h2>{t('hold.list')}</h2>
      <HoldList holds={data.holds} admin={data.admin} />
      <details open={Boolean(form && 'hold' in form)}>
        <summary>{t('hold.give')}</summary>
        <form class="merge" method="POST" action="?/hold">
          <div class="field"><label for="hold-records">{t('nav.browse')}</label><input id="hold-records" class="input" name="records" autocomplete="off" placeholder="R+0006, R+0007" value={form && 'hold' in form ? form.records : ''} /></div>
          <div class="field"><label for="hold-note">{t('hold.reason')}</label><textarea id="hold-note" class="input" name="note" rows="3" required maxlength={WARNING_NOTE_MAX}>{form && 'hold' in form ? form.note : ''}</textarea></div>
          {#if form && 'hold' in form && form.hold}<p class="notice bad" role="alert">{t(({ records: 'warning.unknown', note: 'hold.noReason', moderator: 'hold.moderator', warning: 'hold.warnFirst', held: 'hold.already', missing: 'error.notFound' } as const)[form.hold])}</p>{/if}
          <div class="row"><button class="button" name="kind" value="pause">{t('hold.pause')}</button>{#if data.admin}<button class="button danger" name="kind" value="stop">{t('hold.stop')}</button>{/if}</div>
        </form>
      </details>
    </section>
  {/if}
  <nav class="by"><a class="chip" class:on={data.flat} aria-current={data.flat ? 'true' : undefined} href={data.flat ? '?' : '?flat=1'}>{t('history.every')}</a></nav>
  <HistoryList query={data.flat ? 'flat=1&' : ''} dates={data.dates} items={data.items} newer={data.newer} paged={data.paged} tags={data.tags} showEntry showActor={false} empty={t('person.empty')} next={data.older} />
</div>

<style>
  .by { display: flex; justify-content: flex-end }
  .intro { gap: 4px }
  .agents { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin-top: 4px }
  .agent-list { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; list-style: none }
  .merge { display: grid; gap: 10px; max-width: 560px }
  .merge .row { display: flex; gap: 8px }
  .warned { display: grid; gap: 10px }
  .warned h2 { margin: 0; font-size: 18px }
  .warned summary { cursor: pointer }
  .warned details[open] summary { margin-block-end: 10px }
  .preview { display: flex; flex-wrap: wrap; align-items: center; gap: 6px }
</style>

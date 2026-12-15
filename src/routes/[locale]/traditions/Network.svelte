<script lang="ts">
  type Point = { x: number; y: number; title: string; label: string; url: string; active: boolean; endpoint?: boolean }
  let { nodes, edges, proposed = false }: {
    nodes: Record<string, Point>
    edges: { a: string; b: string; active: boolean; weight?: number; url?: string }[]
    proposed?: boolean
  } = $props()
</script>

<div class="network" class:proposed>
  <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
    {#each edges as edge}
      {@const a = nodes[edge.a]}
      {@const b = nodes[edge.b]}
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} class:active={edge.active}
        vector-effect="non-scaling-stroke" stroke-width={Math.min(4, (edge.active ? 2 : 1) + Math.sqrt(edge.weight ?? 1) / 2)} />
    {/each}
  </svg>
  {#each edges as edge}
    {#if edge.url}
      {@const a = nodes[edge.a]}
      {@const b = nodes[edge.b]}
      {@const fraction = a.x + b.x === 100 && a.y + b.y === 100 ? 0.35 : 0.5}
      <a class="count" class:active={edge.active} href={edge.url} data-sveltekit-noscroll
        aria-label={a.title + ' · ' + b.title + ' · ' + edge.weight}
        style:left="{a.x + (b.x - a.x) * fraction}%" style:top="{a.y + (b.y - a.y) * fraction}%">{edge.weight}</a>
    {/if}
  {/each}
  {#each Object.entries(nodes) as [key, node] (key)}
    <a class="node" class:endpoint={node.endpoint} href={node.url} aria-current={node.active ? 'true' : undefined}
      style:left="{node.x}%" style:top="{node.y}%" data-sveltekit-noscroll>
      <strong>{node.title}</strong>
      {#if node.title !== node.label}<span>{node.label}</span>{/if}
    </a>
  {/each}
</div>

<style>
  .network { container-type: inline-size; position: relative; min-width: 0; height: clamp(360px, 36vw, 448px); background: radial-gradient(var(--line) .8px, transparent 1px) center / 16px 16px }
  svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none }
  line { stroke: var(--line-strong) }
  line.active { stroke: var(--accent) }
  .proposed line { stroke-dasharray: 5 5 }
  .count { position: absolute; transform: translate(-50%, -50%); padding: 0 5px; min-width: 26px; height: 26px; line-height: 24px; text-align: center; font-size: 12px; font-weight: 600; border: 1px solid var(--line-strong); border-radius: 16px; background: var(--surface) }
  .count.active, .count:hover { background: var(--accent-solid); border-color: var(--accent-solid); color: var(--on-color) }
  .node { display: flex; position: absolute; transform: translate(-50%, -50%); flex-direction: column; justify-content: center; text-align: center; width: min(29%, 146px); min-height: 66px; padding: 7px 3px; line-height: 1.3; gap: 4px; border: 1px solid var(--line-strong); border-radius: 8px; background: var(--surface); box-shadow: 0 2px 4px var(--shadow-soft) }
  .node strong { font-weight: 600 }
  .node span { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums }
  .node[aria-current], .node.endpoint, .node:hover { border-color: var(--accent); color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent) }
  .node[aria-current], .node.endpoint { background: linear-gradient(var(--accent-light),var(--accent-light)), var(--surface) }
  @container (max-width: 560px) {
    .count { display: none }
    .node { font-size: 12px; width: 27% }
    .node span { font-size: 11px }
  }
</style>

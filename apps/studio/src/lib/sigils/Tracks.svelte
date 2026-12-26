<script lang="ts">
  import { Button } from '@score/ui'
  import { rowsOf } from '@score/studio'
  import type { SoundingBar, Spot, Switch } from '@score/studio'
  import StepPicture from '../glyphs/StepPicture.svelte'
  import TrackRow from '../glyphs/TrackRow.svelte'

  type Props = {
    bar: SoundingBar
    /** The beat that is heard, counted from 0. */
    beat: number
    /** The beats that each track hits now, by its id. */
    lit: ReadonlyMap<string, ReadonlyArray<number>>
    /** The beats that notes of the bar before go on, by the id of their track. */
    held?: ReadonlyMap<string, number> | undefined
    switches?: Readonly<Record<Switch, ReadonlySet<string>>>
    onflip: (action: Switch, track: string) => void
    onpick: (spot: Spot) => void
  }

  const { bar, beat, lit, held, switches, onflip, onpick }: Props = $props()

  const hint = $props.id()
  let grid = $state<HTMLElement | null>(null)
  /** The track whose lane has the Tab key. */
  let chosen = $state<string>()

  /** A song names all its kicks together, and only the screen counts them. */
  const wordFor = (name: string): string => name.replace(/ \d+$/, '')

  const rows = $derived(rowsOf(bar.score, held))
  const lines = $derived(rows.map(row => ({ row, word: wordFor(row.track.name) })))
  const beats = $derived(bar.score.beats)
  const ids = $derived(rows.filter(({ cells }) => cells.length > 0).map(({ track }) => track.id))
  const withTab = $derived(chosen !== undefined && ids.includes(chosen) ? chosen : ids[0])

  const leave = (from: string, by: number): void => {
    const to = ids.indexOf(from) + by
    chosen = ids[to] ?? from
    grid?.querySelectorAll<HTMLElement>('[data-lane]')[to]?.focus()
  }
</script>

<!-- Without anything in it to press, the list needs to be reached by itself to scroll it with the keyboard. -->
<section
  aria-label="Tracks"
  {...(ids.length === 0 && switches === undefined ? { tabindex: 0 } : {})}
  class="min-h-0 overflow-y-auto contain-strict px-4 py-2 -outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
>
<p id={hint} hidden>The arrow keys go from note to note and from track to track. Enter goes to the note in the code.</p>
<svelte:boundary>
  <div
    bind:this={grid}
    class="grid h-full content-start grid-cols-[clamp(4.75rem,20%,9rem)_minmax(0,1fr)_auto] gap-x-3"
    style:grid-template-rows="auto repeat({rows.length}, minmax(2.25rem, 7rem))"
  >
    <div class="col-start-2 row-start-1 flex pb-1 text-xs text-muted-foreground tabular-nums low:hidden" aria-hidden="true">
      {#each { length: beats }, i}
        <span data-now={i === beat} class="min-w-0 flex-1 overflow-hidden data-[now=true]:text-foreground">{i + 1}</span>
      {/each}
    </div>
    <div class="relative col-start-2 overflow-hidden" style:grid-row="2 / span {rows.length}" aria-hidden="true">
      <StepPicture {bar} {rows} {lit} />
    </div>
    <ul role="list" class="col-span-full row-start-2 grid grid-cols-subgrid grid-rows-subgrid" style:grid-row="2 / span {rows.length}">
      {#each lines as { row, word } (row.track.id)}
        <TrackRow
          {row}
          {beats}
          switches={switches && { mute: switches.mute.has(word), solo: switches.solo.has(word) }}
          {hint}
          hasTab={row.track.id === withTab}
          onflip={(action: Switch) => { onflip(action, word) }}
          {onpick}
          onleave={(by: number) => { leave(row.track.id, by) }}
        />
      {/each}
    </ul>
  </div>

  {#snippet failed(_, reset)}
    <p class="py-2 text-sm text-muted-foreground">The tracks cannot be shown.</p>
    <Button size="sm" variant="outline" onclick={reset}>Show them again</Button>
  {/snippet}
</svelte:boundary>
</section>

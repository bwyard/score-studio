<script lang="ts">
  import { VOLUME } from '@score/edits'
  import type { Place } from '@score/edits'
  import { Button } from '@score/ui'
  import { rowsOf } from '@score/studio'
  import type { SoundingBar, Spot, Switch } from '@score/studio'
  import type { Hands } from '../../hands.svelte.js'
  import StepPicture from '../glyphs/StepPicture.svelte'
  import TrackRow from '../glyphs/TrackRow.svelte'
  import AddTrack from './AddTrack.svelte'
  import Knobs from './Knobs.svelte'

  type Props = {
    bar: SoundingBar
    /** The beat that is heard, counted from 0. Absent when nothing plays. */
    beat?: number
    /** The beats that each track hits now, by its id. */
    lit: ReadonlyMap<string, ReadonlyArray<number>>
    /** The beats that notes of the bar before go on, by the id of their track. */
    held?: ReadonlyMap<string, number> | undefined
    switches?: Readonly<Record<Switch, ReadonlySet<string>>>
    hands: Hands
    /** Whether a track can be added by a click. */
    canAdd: boolean
    /** Whether there is room for the knobs. */
    hasKnobs?: boolean
    onpick: (spot: Spot) => void
    /** Go to a place of the text as it is now. */
    ongo: (place: Place) => void
  }

  const { bar, beat, lit, held, switches, hands, canAdd, hasKnobs = true, onpick, ongo }: Props = $props()

  const hint = $props.id()
  let grid = $state<HTMLElement | null>(null)
  /** The track whose lane has the Tab key. */
  let tabbed = $state<string>()
  /** The track whose knobs are shown. */
  let chosen = $state<string>()

  /** A song names all its kicks together, and only the screen counts them. */
  const wordFor = (name: string): string => name.replace(/ \d+$/, '')

  const rows = $derived(rowsOf(bar.score, held).map(hands.asClicked))
  const lines = $derived(rows.map(row => ({ row, word: wordFor(row.track.name), volume: hands.volume(row.track), isSwitchable: hands.canSwitch(row) })))
  const beats = $derived(bar.score.beats)
  const ids = $derived(lines.filter(({ row, isSwitchable }) => row.cells.length > 0 || isSwitchable).map(({ row }) => row.track.id))
  const withTab = $derived(tabbed !== undefined && ids.includes(tabbed) ? tabbed : ids[0])
  const shown = $derived((rows.find(({ track }) => track.id === chosen) ?? rows[0])?.track)
  const knobs = $derived(shown === undefined ? undefined : hands.controls(shown))

  const leave = (from: string, by: number): void => {
    const to = ids.indexOf(from) + by
    tabbed = ids[to] ?? from
    grid?.querySelectorAll<HTMLElement>('[data-lane]')[to]?.focus()
  }
</script>

<!-- In a low window the knobs scroll along with the tracks, so that they take no room from them. -->
<div class="@container/tracks flex min-h-0 flex-1 flex-col low:block low:overflow-y-auto">
<section aria-label="Tracks" class="min-h-0 flex-1 overflow-y-auto contain-strict px-4 py-2 low:overflow-visible low:contain-none">
<p id={hint} hidden>The arrow keys go from step to step and from track to track. Space puts a hit in or takes it out, where that can be done. Enter goes to the code.</p>
<svelte:boundary>
  <div
    bind:this={grid}
    class="grid h-full content-start [--tallest:4.5rem] low:[--tallest:2.25rem] grid-cols-[clamp(4.75rem,20%,9rem)_minmax(0,1fr)_auto] gap-x-3"
    style:grid-template-rows="auto {rows.length === 0 ? '' : `repeat(${String(rows.length)}, minmax(2.25rem, var(--tallest)))`} auto"
  >
    <div class="col-start-2 row-start-1 flex pb-1 text-xs text-muted-foreground tabular-nums low:hidden" aria-hidden="true">
      {#each { length: beats }, i}
        <span data-now={i === beat} class="min-w-0 flex-1 overflow-hidden data-[now=true]:text-foreground">{i + 1}</span>
      {/each}
    </div>
    {#if rows.length > 0}
      <div class="relative col-start-2 overflow-hidden" style:grid-row="2 / span {rows.length}" aria-hidden="true">
        <StepPicture {bar} {rows} {lit} isPlaying={beat !== undefined} />
      </div>
      <ul role="list" class="col-span-full row-start-2 grid grid-cols-subgrid grid-rows-subgrid" style:grid-row="2 / span {rows.length}">
        {#each lines as { row, word, volume, isSwitchable } (row.track.id)}
          <TrackRow
            {row}
            {beats}
            {volume}
            {isSwitchable}
            switches={switches && { mute: switches.mute.has(word), solo: switches.solo.has(word) }}
            {hint}
            isChosen={row.track.id === shown?.id}
            hasTab={row.track.id === withTab}
            onchoose={() => { chosen = row.track.id }}
            onflip={(action: Switch) => { hands.flip(action, word) }}
            onturn={(value: number) => { hands.turn(row.track, VOLUME, value) }}
            onrest={hands.rest}
            onswitch={(step: number) => { hands.switchStep(row, step) }}
            {onpick}
            onleave={(by: number) => { leave(row.track.id, by) }}
          />
        {/each}
      </ul>
    {/if}
    {#if canAdd}<div class="col-span-full"><AddTrack onadd={hands.add} /></div>{/if}
  </div>

  {#snippet failed(_, reset)}
    <p class="py-2 text-sm text-muted-foreground">The tracks cannot be shown.</p>
    <Button size="sm" variant="outline" onclick={reset}>Show them again</Button>
  {/snippet}
</svelte:boundary>
</section>
{#if hasKnobs && shown !== undefined}
  <!-- A knob that is held must not go on with another track. -->
  {#key shown.id}
    <Knobs track={shown} controls={knobs} isGone={hands.isGone(shown)} onturn={(command: string, value: number) => { hands.turn(shown, command, value) }} onrest={hands.rest} {ongo} />
  {/key}
{/if}
</div>

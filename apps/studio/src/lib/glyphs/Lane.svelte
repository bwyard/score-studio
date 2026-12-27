<script lang="ts">
  import { HIT, spotAt, STEPS_PER_BEAT } from '@score/studio'
  import type { Cell, Row, Spot } from '@score/studio'

  type Props = {
    row: Row
    beats: number
    /** One lane of all has the Tab key, and the arrow keys go to the others. */
    hasTab: boolean
    /** The id of what tells a screen reader about the keys. */
    hint: string
    /** Whether a click puts a hit in, or takes it out. Otherwise it goes to the note in the code. */
    isSwitchable: boolean
    onswitch: (step: number) => void
    onpick: (spot: Spot) => void
    /** To the row above or below. */
    onleave: (by: number) => void
  }

  /** Where the arrow keys stop. */
  type Stop = { readonly step: number; readonly beat: number; readonly span: number; readonly cell?: Cell }

  const { row, beats, hasTab, hint, isSwitchable, onswitch, onpick, onleave }: Props = $props()

  const id = $props.id()
  let wanted = $state(0)
  /** The step under the mouse. */
  let pointed = $state<number>()

  const everyStep = $derived(Array.from({ length: beats * STEPS_PER_BEAT }, (_, step): Stop => {
    const cell = row.cells.find(one => one.step === step)
    return { step, beat: step / STEPS_PER_BEAT, span: 1 / STEPS_PER_BEAT, ...(cell === undefined ? {} : { cell }) }
  }))
  const stops = $derived<ReadonlyArray<Stop>>(isSwitchable ? everyStep : row.cells.map(cell => ({ step: cell.step, beat: cell.beat, span: Math.max(cell.span, HIT), cell })))

  const at = $derived(Math.min(wanted, stops.length - 1))
  const stop = $derived(stops[at])
  const words = $derived.by(() => {
    const beat = `Beat ${String(Number(((stop?.beat ?? 0) + 1).toFixed(2)))}`
    if (!isSwitchable) return beat
    return `${beat}, ${stop?.cell === undefined ? 'off' : 'on'}`
  })

  const keys: Readonly<Record<string, () => void>> = {
    ArrowRight: () => { wanted = Math.min(at + 1, stops.length - 1) },
    ArrowLeft: () => { wanted = Math.max(at - 1, 0) },
    Home: () => { wanted = 0 },
    End: () => { wanted = stops.length - 1 },
    ArrowUp: () => { onleave(-1) },
    ArrowDown: () => { onleave(1) },
    ' ': () => { if (isSwitchable && stop !== undefined) onswitch(stop.step) },
    Enter: () => { if (stop !== undefined) onpick({ row, step: stop.step, ...(stop.cell === undefined ? {} : { cell: stop.cell }) }) },
  }

  const onkeydown = (event: KeyboardEvent): void => {
    const act = keys[event.key]
    if (act === undefined || event.ctrlKey || event.metaKey || event.altKey) return
    event.preventDefault()
    act()
  }

  type Mouse = MouseEvent & { readonly currentTarget: HTMLElement }

  const beatUnder = ({ currentTarget, clientX }: Mouse): number => {
    const { left, width } = currentTarget.getBoundingClientRect()
    return Math.min(beats - 0.001, Math.max(0, (clientX - left) / width * beats))
  }

  const onclick = (event: Mouse): void => {
    const beat = beatUnder(event)
    if (!isSwitchable) {
      onpick(spotAt(row, beat))
      return
    }
    wanted = Math.floor(beat * STEPS_PER_BEAT)
    onswitch(wanted)
  }

  const percent = (part: number): string => `${String(part / beats * 100)}%`
</script>

<!-- The picture is under it. Only the step that the arrow keys are at is here as well. -->
<div
  data-lane
  data-switchable={isSwitchable}
  role="listbox"
  tabindex={hasTab ? 0 : -1}
  aria-label="{isSwitchable ? 'Steps' : 'Notes'} of {row.track.name}"
  aria-describedby={hint}
  aria-activedescendant={stop === undefined ? undefined : id}
  title={isSwitchable ? 'Click to put a hit in or take it out' : 'Click a note to find it in the code'}
  class="group/lane relative cursor-pointer rounded-sm -outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
  {onclick}
  {onkeydown}
  onpointermove={(event: Mouse) => { pointed = isSwitchable ? Math.floor(beatUnder(event) * STEPS_PER_BEAT) : undefined }}
  onpointerleave={() => { pointed = undefined }}
>
  {#if pointed !== undefined}
    <span
      data-pointed
      style:left={percent(pointed / STEPS_PER_BEAT)}
      style:width={percent(1 / STEPS_PER_BEAT)}
      class="pointer-events-none absolute inset-y-1 rounded-sm border border-foreground/70"
      aria-hidden="true"
    ></span>
  {/if}
  {#if stop !== undefined}
    <div
      {id}
      role="option"
      aria-selected="true"
      aria-posinset={at + 1}
      aria-setsize={stops.length}
      style:left={percent(stop.beat)}
      style:width={percent(stop.span)}
      class="absolute inset-y-0 min-w-2 rounded-sm outline-offset-1 group-focus-visible/lane:outline-2 group-focus-visible/lane:outline-foreground"
    >
      <span class="sr-only">{words}</span>
    </div>
  {/if}
</div>

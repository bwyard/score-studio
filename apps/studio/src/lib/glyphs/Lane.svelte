<script lang="ts">
  import { spotAt } from '@score/studio'
  import type { Row, Spot } from '@score/studio'

  type Props = {
    row: Row
    beats: number
    /** One lane of all has the Tab key, and the arrow keys go to the others. */
    hasTab: boolean
    /** The id of what tells a screen reader about the keys. */
    hint: string
    onpick: (spot: Spot) => void
    /** To the row above or below. */
    onleave: (by: number) => void
  }

  const { row, beats, hasTab, hint, onpick, onleave }: Props = $props()

  const id = $props.id()
  let wanted = $state(0)

  const at = $derived(Math.min(wanted, row.cells.length - 1))
  const cell = $derived(row.cells[at])

  const keys: Readonly<Record<string, () => void>> = {
    ArrowRight: () => { wanted = Math.min(at + 1, row.cells.length - 1) },
    ArrowLeft: () => { wanted = Math.max(at - 1, 0) },
    Home: () => { wanted = 0 },
    End: () => { wanted = row.cells.length - 1 },
    ArrowUp: () => { onleave(-1) },
    ArrowDown: () => { onleave(1) },
    Enter: () => { if (cell !== undefined) onpick({ row, step: cell.step, cell }) },
  }

  const onkeydown = (event: KeyboardEvent): void => {
    const act = keys[event.key]
    if (act === undefined || event.ctrlKey || event.metaKey || event.altKey) return
    event.preventDefault()
    act()
  }

  const onclick = ({ currentTarget, clientX }: MouseEvent & { readonly currentTarget: HTMLElement }): void => {
    const { left, width } = currentTarget.getBoundingClientRect()
    onpick(spotAt(row, (clientX - left) / width * beats))
  }
</script>

<!-- The picture is under it. Only the note that the arrow keys are at is here as well. -->
<div
  data-lane
  role="listbox"
  tabindex={hasTab ? 0 : -1}
  aria-label="Notes of {row.track.name}"
  aria-describedby={hint}
  aria-activedescendant={cell === undefined ? undefined : id}
  title="Click a note to find it in the code"
  class="group/lane relative cursor-pointer rounded-sm -outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
  {onclick}
  {onkeydown}
>
  {#if cell !== undefined}
    <div
      {id}
      role="option"
      aria-selected="true"
      aria-posinset={at + 1}
      aria-setsize={row.cells.length}
      style:left="{cell.beat / beats * 100}%"
      style:width="{cell.span / beats * 100}%"
      class="absolute inset-y-0 min-w-2 rounded-sm outline-offset-1 group-focus-visible/lane:outline-2 group-focus-visible/lane:outline-foreground"
    >
      <span class="sr-only">Beat {Number((cell.beat + 1).toFixed(2))}</span>
    </div>
  {/if}
</div>

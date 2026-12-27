<script lang="ts">
  import { stepFrom, valueAt } from '@score/edits'
  import type { Control } from '@score/edits'
  import type { Row, Spot, Switch } from '@score/studio'
  import { Fader, Toggle, Tooltip, TooltipContent, TooltipTrigger } from '@score/ui'
  import { amountOf, turnedTo, valueNow } from '../../amount.js'
  import Lane from './Lane.svelte'

  type Props = {
    row: Row
    beats: number
    /** Whether each switch is on. Absent when the song has no such words. */
    switches?: Readonly<Record<Switch, boolean>>
    /** Absent when a control cannot write it. */
    volume?: Control
    /** Whether its knobs are shown. */
    isChosen: boolean
    isSwitchable: boolean
    hasTab: boolean
    hint: string
    onchoose: () => void
    onflip: (action: Switch) => void
    onturn: (value: number) => void
    onrest: (keep: boolean) => void
    onswitch: (step: number) => void
    onpick: (spot: Spot) => void
    onleave: (by: number) => void
  }

  const { row, beats, switches, volume, isChosen, isSwitchable, hasTab, hint, onchoose, onflip, onturn, onrest, onswitch, onpick, onleave }: Props = $props()

  /** What a switch does is told beside both of them, so the ones in the other rows can still be seen. */
  let buttons = $state<HTMLElement | null>(null)

  const track = $derived(row.track)
  const words = $derived(track.silent ? 'silent' : `${String(track.notes.length)} ${track.notes.length === 1 ? 'note' : 'notes'}`)
  const about = [['mute', 'M', 'Mute', 'Silence this track'], ['solo', 'S', 'Solo', 'Hear only this track']] as const
</script>

<li style:--sound="var(--color-sound-{track.family})" data-silent={track.silent} class="group col-span-full grid grid-cols-subgrid items-stretch">
  <!-- The name grows with its row. -->
  <button
    type="button"
    aria-pressed={isChosen}
    title="Show the knobs of {track.name}"
    onclick={onchoose}
    class={['@container-size flex min-w-0 cursor-pointer items-center gap-2 rounded-md text-left',
      'hover:bg-muted aria-pressed:bg-muted -outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring']}
  >
    <span data-sound class="h-3/5 w-1.5 shrink-0 rounded-full bg-(--sound) group-data-[silent=true]:bg-hushed" aria-hidden="true"></span>
    <span data-name class="truncate text-[clamp(0.875rem,min(30cqh,20cqw),1.375rem)] group-data-[silent=true]:text-muted-foreground">{track.name}</span><span class="sr-only">, {words}</span>
  </button>
  {#if row.cells.length > 0 || isSwitchable}<Lane {row} {beats} {hasTab} {hint} {isSwitchable} {onswitch} {onpick} {onleave} />{:else}<span></span>{/if}
  <span class="flex items-center gap-1">
    {#if volume !== undefined && volume.reading.is !== 'code'}
      <span class="mr-1 hidden w-14 @sm/tracks:block @xl/tracks:mr-2 @xl/tracks:w-24">
        <Fader
          label="Volume of {track.name}"
          title="Volume {amountOf(volume)}"
          share={turnedTo(volume)}
          value={amountOf(volume)}
          isUsual={volume.reading.is === 'usual'}
          onturn={(share: number) => { onturn(valueAt(volume, share)) }}
          onstep={(by: number) => { onturn(stepFrom(volume, valueNow(volume), by)); onrest(true) }}
          {onrest}
        />
      </span>
    {/if}
    {#if switches !== undefined}
      <span bind:this={buttons} class="flex items-center gap-1">
      {#each about as [action, letter, word, what] (action)}
        <Tooltip>
          <TooltipTrigger>
            {#snippet child({ props })}
              <Toggle {...props} pressed={switches[action]} aria-label="{word} {track.name}" onclick={() => { onflip(action) }}>{letter}</Toggle>
            {/snippet}
          </TooltipTrigger>
          <TooltipContent inline strategy="fixed" side="left" customAnchor={buttons}>{word}: {what}</TooltipContent>
        </Tooltip>
      {/each}
      </span>
    {/if}
  </span>
</li>

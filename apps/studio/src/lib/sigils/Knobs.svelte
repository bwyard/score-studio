<script lang="ts">
  import { stepFrom, valueAt } from '@score/edits'
  import type { Control, Place } from '@score/edits'
  import type { ScoreTrack } from '@score/studio'
  import { Knob } from '@score/ui'
  import { amountOf, turnedTo, valueNow } from '../../amount.js'

  type Props = {
    track: ScoreTrack
    /** Absent when the track is made in a way that a knob cannot write. */
    controls?: ReadonlyArray<Control>
    /** Whether its code was taken out or replaced, and it is only still heard. */
    isGone: boolean
    onturn: (command: string, value: number) => void
    onrest: (keep: boolean) => void
    /** Go to where the code sets it. */
    ongo: (place: Place) => void
  }

  const { track, controls, isGone, onturn, onrest, ongo }: Props = $props()

  /** One that goes both ways lights up from its middle. */
  const originOf = ({ least }: Control): number => least < 0 ? 0.5 : 0
</script>

<section
  aria-label="Knobs of {track.name}"
  style:--sound="var(--color-sound-{track.family})"
  class="max-h-[45%] low:max-h-none shrink-0 overflow-y-auto border-t border-border bg-popover px-3 py-2"
>
  <h2 class="flex items-center gap-2 px-1 pb-1 text-sm">
    <span class="size-2.5 rounded-full bg-(--sound)" aria-hidden="true"></span>
    {track.name}
  </h2>
  {#if isGone}
    <p class="px-1 text-sm text-muted-foreground">The code of this track was taken out or replaced. Run the song to go on from the new code.</p>
  {:else if controls === undefined}
    <p class="px-1 text-sm text-muted-foreground">This track is made in a way that knobs cannot change. Change it in the code.</p>
  {:else}
    <div class="flex flex-wrap gap-x-1">
      {#each controls.map(control => ({ control, ...control })) as { control, command, about, reading } (command)}
        {#if reading.is === 'code'}
          <button
            type="button"
            title="{about} The code moves this one. Click to go there."
            aria-label="{command} of {track.name}, set in the code. Go there."
            onclick={() => { ongo(reading.at) }}
            class="flex w-18 flex-col items-center justify-end gap-1 rounded-md border border-dashed border-border px-1 py-1.5 text-xs text-muted-foreground hover:bg-muted -outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
          >
            <span>in code</span>
            <span class="w-full truncate">{command}</span>
          </button>
        {:else}
          <Knob
            name={command}
            label="{command} of {track.name}"
            title={about}
            share={turnedTo(control)}
            origin={originOf(control)}
            value={amountOf(control)}
            isUsual={reading.is === 'usual'}
            onturn={(share: number) => { onturn(command, valueAt(control, share)) }}
            onstep={(by: number) => { onturn(command, stepFrom(control, valueNow(control), by)); onrest(true) }}
            {onrest}
          />
        {/if}
      {/each}
    </div>
  {/if}
</section>

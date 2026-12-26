<script lang="ts">
  import type { ScoreTrack, SoundingBar, Switch } from '@score/studio'
  import { Toggle, Tooltip, TooltipContent, TooltipTrigger } from '@score/ui'
  import { prefersReducedMotion } from 'svelte/motion'
  import type { Attachment } from 'svelte/attachments'

  type Props = {
    track: ScoreTrack
    bar: SoundingBar
    /** The beats of the steps that are hit now. */
    lit?: ReadonlyArray<number>
    /** Whether each switch is on. Absent when the song has no such words. */
    switches?: Readonly<Record<Switch, boolean>>
    onflip: (action: Switch) => void
  }

  const { track, bar, lit = [], switches, onflip }: Props = $props()

  /** What a switch does is told beside both of them, so the ones in the other rows can still be seen. */
  let buttons = $state<HTMLElement | null>(null)

  const beats = $derived(bar.score.beats)
  const drawn = (at: ReadonlyArray<number>): string => [...new Set(at)].map(beat => `M${beat.toFixed(4)} 0V1`).join('')
  const steps = $derived(drawn(track.notes.map(({ beat }) => beat)))
  const lines = $derived(Array.from({ length: beats - 1 }, (_, beat) => `M${String(beat + 1)} 0V1`).join(''))
  const words = $derived(track.silent ? 'silent' : `${String(track.notes.length)} ${track.notes.length === 1 ? 'note' : 'notes'}`)
  const about = [['mute', 'M', 'Mute', 'Silence this track'], ['solo', 'S', 'Solo', 'Hear only this track']] as const

  /** The browser moves it on its own, so it stays smooth while the page is busy. */
  const goes = ({ score, since }: SoundingBar): Attachment<HTMLElement> => element => {
    if (prefersReducedMotion.current) return
    const run = element.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(100%)' }], { duration: score.beats * 60_000 / score.bpm, fill: 'both' })
    run.currentTime = performance.now() - since
    return () => { run.cancel() }
  }
</script>

<li style:--sound="var(--color-sound-{track.family})" data-silent={track.silent} class="group flex items-center gap-3 py-1">
  <span data-sound class="-mr-1 h-6 w-1 shrink-0 rounded-full bg-(--sound) group-data-[silent=true]:bg-muted-foreground/60" aria-hidden="true"></span>
  <span data-name class="w-20 truncate text-sm group-data-[silent=true]:text-muted-foreground lg:w-28" title={track.name}>{track.name}</span>
  <span class="sr-only">{words}</span>
  <span class="relative h-6 min-w-0 flex-1 overflow-hidden rounded-sm bg-muted/50" aria-hidden="true">
    <svg class="absolute inset-0 size-full translate-x-0.5 overflow-visible" viewBox="0 0 {beats} 1" preserveAspectRatio="none">
      <path d={lines} class="stroke-border" stroke-width="1" vector-effect="non-scaling-stroke" />
      <path
        data-steps
        d={steps}
        class="stroke-(--sound) group-data-[silent=true]:stroke-muted-foreground/60 forced-colors:stroke-[CanvasText] forced-colors:group-data-[silent=true]:stroke-[GrayText]"
        stroke-width="4"
        vector-effect="non-scaling-stroke"
      />
      {#if lit.length > 0}
        <path data-lit d={drawn(lit)} class="stroke-foreground forced-colors:stroke-[Highlight]" stroke-width="8" vector-effect="non-scaling-stroke" />
      {/if}
    </svg>
    {#if !prefersReducedMotion.current}
      <span class="absolute inset-0 border-l border-foreground" {@attach goes(bar)}></span>
    {/if}
  </span>
  {#if switches !== undefined}
    <span bind:this={buttons} class="flex gap-1">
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
</li>

<script lang="ts">
  import type { Row, Spot, Switch } from '@score/studio'
  import { Toggle, Tooltip, TooltipContent, TooltipTrigger } from '@score/ui'
  import Lane from './Lane.svelte'

  type Props = {
    row: Row
    beats: number
    /** Whether each switch is on. Absent when the song has no such words. */
    switches?: Readonly<Record<Switch, boolean>>
    hasTab: boolean
    hint: string
    onflip: (action: Switch) => void
    onpick: (spot: Spot) => void
    onleave: (by: number) => void
  }

  const { row, beats, switches, hasTab, hint, onflip, onpick, onleave }: Props = $props()

  /** What a switch does is told beside both of them, so the ones in the other rows can still be seen. */
  let buttons = $state<HTMLElement | null>(null)

  const track = $derived(row.track)
  const words = $derived(track.silent ? 'silent' : `${String(track.notes.length)} ${track.notes.length === 1 ? 'note' : 'notes'}`)
  const about = [['mute', 'M', 'Mute', 'Silence this track'], ['solo', 'S', 'Solo', 'Hear only this track']] as const
</script>

<li style:--sound="var(--color-sound-{track.family})" data-silent={track.silent} class="group col-span-full grid grid-cols-subgrid items-stretch">
  <!-- The name grows with its row. -->
  <span class="@container-size flex min-w-0 items-center gap-2">
    <span data-sound class="h-3/5 w-1.5 shrink-0 rounded-full bg-(--sound) group-data-[silent=true]:bg-hushed" aria-hidden="true"></span>
    <span data-name class="truncate text-[clamp(0.875rem,min(30cqh,20cqw),1.375rem)] group-data-[silent=true]:text-muted-foreground" title={track.name}>{track.name}</span>
  </span>
  <span class="sr-only">{words}</span>
  {#if row.cells.length > 0}<Lane {row} {beats} {hasTab} {hint} {onpick} {onleave} />{:else}<span></span>{/if}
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
</li>

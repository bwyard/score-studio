<script lang="ts">
  import type { Action, SoundingBar, Status } from '@score/studio'
  import { Button, Play, Square, Tooltip, TooltipContent, TooltipTrigger } from '@score/ui'
  import BeatLights from '../glyphs/BeatLights.svelte'
  import Tempo from '../glyphs/Tempo.svelte'

  type Props = {
    status: Status
    hasEdits: boolean
    bar?: SoundingBar
    beat: number
    tempo?: number
    canSetTempo: boolean
    ontempo: (bpm: number) => void
    onact: (action: Action) => void
  }

  const { status, hasEdits, bar, beat, tempo, canSetTempo, onact, ontempo }: Props = $props()

  const isStopped = $derived(status.is === 'stopped')
</script>

{#snippet ends(action: 'stop' | 'panic', word: string, about: string)}
  <Tooltip>
    <TooltipTrigger>
      {#snippet child({ props })}
        <Button {...props} size="lg" class="px-4" variant="outline" disabled={isStopped} onclick={() => { onact(action) }}>
          {#if action === 'stop'}<Square class="fill-current" aria-hidden="true" />{/if} {word}
        </Button>
      {/snippet}
    </TooltipTrigger>
    <TooltipContent inline strategy="fixed">{about}</TooltipContent>
  </Tooltip>
{/snippet}

<div class="flex flex-wrap items-center gap-x-6 gap-y-2 px-3">
  <div class="flex gap-2">
    <Button size="lg" class="w-28" variant={isStopped || hasEdits ? 'default' : 'outline'} onclick={() => { onact('run') }}>
      {#if isStopped}<Play class="fill-current" aria-hidden="true" /> Play{:else}Run{/if}
    </Button>
    {@render ends('stop', 'Stop', 'Fades out.')}
    {@render ends('panic', 'Silence', 'Cuts the sound off at once, for when it is too loud.')}
  </div>
  <BeatLights bar={bar && bar.score.bar + 1} beat={beat + 1} beats={bar?.score.beats ?? 4} />
  <Tempo bpm={tempo} canSet={canSetTempo} onset={ontempo} />
  <p data-status={status.is} class="text-sm text-muted-foreground data-[status=waiting]:text-primary">{status.text}</p>
  {#if status.is === 'playing' && hasEdits}
    <p class="text-sm text-muted-foreground">Run plays your changes from the next bar.</p>
  {/if}
</div>

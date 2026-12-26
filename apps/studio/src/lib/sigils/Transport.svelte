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
    onact: (action: Action) => void
    ontempo: (bpm: number) => void
  }

  const { status, hasEdits, bar, beat, tempo, canSetTempo, onact, ontempo }: Props = $props()

  const isStopped = $derived(status.is === 'stopped')
  const about = $derived(isStopped ? 'Plays the song.' : 'Plays your changes from the next bar.')
  const size = 'h-11 px-4 text-base narrow:h-9 low:h-9 low:px-2.5 low:text-sm'
</script>

{#snippet button(action: 'run' | 'stop' | 'panic', word: string, tells: string)}
  <Tooltip>
    <TooltipTrigger>
      {#snippet child({ props })}
        <Button
          {...props}
          class={[size, action === 'run' && 'w-28 low:w-18'].filter(Boolean).join(' ')}
          variant={action === 'run' && (isStopped || hasEdits) ? 'default' : 'outline'}
          disabled={action !== 'run' && isStopped}
          onclick={() => { onact(action) }}
        >
          {#if action === 'stop'}<Square class="fill-current" aria-hidden="true" />{/if}
          {#if action === 'run' && isStopped}<Play class="fill-current" aria-hidden="true" />{/if}
          {word}
        </Button>
      {/snippet}
    </TooltipTrigger>
    <TooltipContent inline strategy="fixed">{tells}</TooltipContent>
  </Tooltip>
{/snippet}

<!-- It is beside the name of the song in a narrow window, and behind everything else in a wide one, where it moves nothing. -->
<p
  data-status={status.is}
  class={['order-1 text-sm text-muted-foreground data-[status=waiting]:text-primary low:w-24 low:shrink-0 low:text-xs low:leading-tight text-balance',
    'narrow:order-none narrow:min-w-0 narrow:flex-1 narrow:pr-3 narrow:text-right narrow:text-xs narrow:leading-tight']}
>{status.text}</p>
<div class="flex gap-2 narrow:basis-full narrow:px-3 low:gap-1">
  {@render button('run', isStopped ? 'Play' : 'Run', about)}
  {@render button('stop', 'Stop', 'Fades out.')}
  {@render button('panic', 'Silence', 'Cuts the sound off at once, for when it is too loud.')}
</div>
<div class="flex items-center gap-x-6 narrow:basis-full narrow:justify-between narrow:px-3 low:gap-x-2">
  <BeatLights bar={bar && bar.score.bar + 1} beat={beat + 1} beats={bar?.score.beats ?? 4} />
  <Tempo bpm={tempo} canSet={canSetTempo} onset={ontempo} />
</div>

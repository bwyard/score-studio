<script lang="ts">
  import type { Action, SoundingBar, Status } from '@score/studio'
  import { Button, Play, Square } from '@score/ui'
  import Position from '../glyphs/Position.svelte'

  type Props = {
    status: Status
    hasEdits: boolean
    bar?: SoundingBar
    beat: number
    onact: (action: Action) => void
  }

  const { status, hasEdits, bar, beat, onact }: Props = $props()

  const isStopped = $derived(status.is === 'stopped')
</script>

<div class="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
  <div class="flex gap-2">
    <Button size="lg" class="w-28" variant={isStopped || hasEdits ? 'default' : 'outline'} onclick={() => { onact('run') }}>
      {#if isStopped}<Play class="fill-current" aria-hidden="true" /> Play{:else}Run{/if}
    </Button>
    <Button size="lg" variant="outline" disabled={isStopped} onclick={() => { onact('stop') }}>
      <Square class="fill-current" aria-hidden="true" /> Stop
    </Button>
    <Button size="lg" class="px-3" variant="ghost" onclick={() => { onact('panic') }}>Silence</Button>
  </div>
  {#if bar !== undefined}
    <Position bpm={bar.score.bpm} bar={bar.score.bar + 1} beat={beat + 1} />
  {/if}
  <p data-status={status.is} class="text-sm text-muted-foreground data-[status=waiting]:text-primary">{status.text}</p>
  {#if status.is === 'playing'}
    <p class="text-sm text-muted-foreground">Run plays your changes from the next bar.</p>
  {/if}
</div>

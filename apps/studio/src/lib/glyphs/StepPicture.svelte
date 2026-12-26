<script lang="ts">
  import type { Row, SoundingBar } from '@score/studio'
  import { drawing } from '@score/ui'
  import type { Attachment } from 'svelte/attachments'
  import { prefersReducedMotion } from 'svelte/motion'
  import { paintLit, paintSteps } from '../../paint-steps.js'

  type Props = {
    bar: SoundingBar
    rows: ReadonlyArray<Row>
    lit: ReadonlyMap<string, ReadonlyArray<number>>
    /** A line goes over it while it plays. */
    isPlaying: boolean
  }

  const { bar, rows, lit, isPlaying }: Props = $props()

  const beats = $derived(bar.score.beats)

  /** The browser moves it on its own, so it stays smooth while the page is busy. */
  const goes = ({ score, since }: SoundingBar): Attachment<HTMLElement> => element => {
    const run = element.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(100%)' }], { duration: score.beats * 60_000 / score.bpm, fill: 'both' })
    run.currentTime = performance.now() - since
    return () => { run.cancel() }
  }
</script>

<!-- What sounds is on a canvas of its own, because it changes many times in a bar. -->
<canvas class="absolute inset-0 size-full" {@attach drawing(pen => { paintSteps({ pen, rows, beats }) })}></canvas>
<canvas data-lit={[...lit.keys()].join(' ')} class="absolute inset-0 size-full" {@attach drawing(pen => { paintLit({ pen, rows, beats }, lit) })}></canvas>
{#if isPlaying && !prefersReducedMotion.current}
  <span class="absolute inset-0 border-l-2 border-foreground" {@attach goes(bar)}></span>
{/if}

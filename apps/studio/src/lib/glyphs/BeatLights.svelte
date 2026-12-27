<script lang="ts">
  type Props = {
    /** The bar that is heard, counted from 1. Absent when nothing plays. */
    bar?: number
    /** Counted from 1. */
    beat: number
    beats: number
  }

  const { bar, beat, beats }: Props = $props()

  /** More would not be seen at a glance. Longer bars go around in fours. */
  const MOST = 8
  const count = $derived(beats > MOST ? 4 : beats)
  const lit = $derived(bar === undefined ? undefined : (beat - 1) % count)
  const isDownbeat = $derived(bar !== undefined && beat === 1)
  const numbers = $derived([['Bar', bar ?? '–'], ['Beat', bar === undefined ? '–' : beat]] as const)
</script>

<div class="flex items-center gap-4 low:gap-2">
  <span class="flex h-6 items-center gap-1.5" aria-hidden="true" data-beats>
    {#each { length: count }, i}
      <!-- The first beat of the bar is the large one. -->
      <span
        data-lit={lit === i}
        data-down={isDownbeat && i === 0}
        class={['rounded-full border border-input data-[lit=true]:border-foreground data-[lit=true]:bg-foreground forced-colors:data-[lit=true]:bg-[Highlight]',
          'data-[down=true]:border-primary data-[down=true]:bg-primary data-[down=true]:ring-3 data-[down=true]:ring-primary/30',
          i === 0 ? 'size-5' : 'size-3']}
      ></span>
    {/each}
  </span>
  <dl class="flex items-baseline gap-4 tabular-nums low:sr-only">
    {#each numbers as [name, value] (name)}
      <div class="flex items-baseline gap-1.5">
        <dt class="text-xs text-muted-foreground">{name}</dt>
        <dd class="min-w-[2ch] text-xl leading-none font-medium">{value}</dd>
      </div>
    {/each}
  </dl>
</div>

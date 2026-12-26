<script lang="ts">
  type Props = {
    bpm: number
    /** Counted from 1, as are the beats. */
    bar: number
    beat: number
  }

  const { bpm, bar, beat }: Props = $props()

  const parts = $derived([['Bar', bar], ['Beat', beat], ['BPM', Number(bpm.toFixed(1))]] as const)
</script>

<dl class="flex items-baseline gap-4 tabular-nums">
  {#each parts as [name, value] (name)}
    <div class="flex items-baseline gap-1.5">
      <dt class="text-xs text-muted-foreground">{name}</dt>
      <dd class="min-w-[2ch] text-base">{value}</dd>
    </div>
  {/each}
</dl>

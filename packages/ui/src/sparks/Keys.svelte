<script lang="ts">
  type Props = {
    /** Keys that are pressed together. */
    keys: ReadonlyArray<string>
  }

  const { keys }: Props = $props()
</script>

<span data-slot="keys" class="inline-flex shrink-0 gap-1">
  {#each keys as key (key)}
    <kbd class="rounded-sm border border-border px-1.5 text-xs leading-5 text-muted-foreground">{key}</kbd>
  {/each}
</span>

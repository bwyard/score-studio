<script lang="ts">
  type Props = { lines: ReadonlyArray<string> }

  const { lines }: Props = $props()

  const words = $derived(lines.length === 1 ? 'One thing in this song is not heard' : `${String(lines.length)} things in this song are not heard`)
</script>

<details class="text-sm">
  <summary class="w-fit rounded-sm text-muted-foreground outline-2 outline-offset-2 outline-transparent hover:text-foreground focus-visible:outline-ring">{words}</summary>
  <ul class="mt-2 max-h-40 list-disc space-y-1 overflow-y-auto pl-6">
    {#each lines as line, i (i)}
      <li class="break-words">{line}</li>
    {/each}
  </ul>
</details>

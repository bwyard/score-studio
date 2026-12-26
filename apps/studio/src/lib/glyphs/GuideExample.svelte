<script lang="ts">
  import { Button } from '@score/ui'

  type Props = {
    code: string
    /** Absent when the song would not know its words. */
    oninsert?: () => void
  }

  const { code, oninsert }: Props = $props()
</script>

<li class="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 rounded-md bg-muted/50 py-2 pr-2 pl-3">
  <pre class="min-w-0 flex-1 basis-48 text-sm break-words whitespace-pre-wrap">{code}</pre>
  {#if oninsert !== undefined}
    <Button size="sm" variant="outline" aria-label="Insert {code}" onclick={oninsert}>Insert</Button>
  {/if}
</li>

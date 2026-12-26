<script lang="ts">
  import type { Explained } from '@score/studio'
  import { Alert, Button } from '@score/ui'

  type Props = { problem: Explained; ongo: () => void }

  const { problem, ongo }: Props = $props()
</script>

<Alert variant="destructive" label="Problem">
  <div class="min-w-0 flex-1 basis-64">
    <p class="font-medium">{problem.title}</p>
    <p class="break-words text-foreground">{problem.message}</p>
    <p class="mt-1 text-muted-foreground">{problem.next}</p>
  </div>
  {#if problem.line !== undefined}
    <Button size="sm" variant="outline" onclick={ongo}>Go to line {problem.line}</Button>
  {/if}
</Alert>

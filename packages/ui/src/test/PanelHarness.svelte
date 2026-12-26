<script lang="ts">
  import { Button, DialogFooter, Panel } from '../index.js'

  type Props = { onclose: () => void }

  const { onclose }: Props = $props()
  let isOpen = $state(false)
  const close = (): void => {
    isOpen = false
    onclose()
  }
</script>

<Button onclick={() => { isOpen = true }}>Examples</Button>
{#if isOpen}
  <Panel title="Examples" description="Songs to look at" onclose={close}>
    <DialogFooter><Button variant="outline" onclick={close}>Cancel</Button></DialogFooter>
  </Panel>
{/if}

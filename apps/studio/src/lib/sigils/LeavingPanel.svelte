<script lang="ts">
  import { Button, DialogFooter, Panel } from '@score/ui'

  type Props = { name: string; onleave: (how: 'save' | 'discard') => void; onclose: () => void }

  const { name, onleave, onclose }: Props = $props()
</script>

<Panel title="Save your changes to {name}?" description="They are not in a file yet. Without saving, they are gone." {onclose}>
  <DialogFooter>
    <Button variant="ghost" onclick={onclose}>Cancel</Button>
    <Button variant="outline" onclick={() => { onleave('discard') }}>Don't save</Button>
    <Button onclick={() => { onleave('save') }}>Save</Button>
  </DialogFooter>
</Panel>

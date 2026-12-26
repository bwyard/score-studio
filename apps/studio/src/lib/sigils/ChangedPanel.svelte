<script lang="ts">
  import { Button, DialogFooter, Panel } from '@score/ui'

  type Props = { name: string; onsettle: (how: 'over' | 'another') => void; onclose: () => void }

  const { name, onsettle, onclose }: Props = $props()
</script>

<Panel title="Another program changed {name}" description="Your song is not saved yet. If you replace the file, the other version is gone. Save as another file to keep both." {onclose}>
  <DialogFooter>
    <Button variant="ghost" onclick={onclose}>Cancel</Button>
    <Button variant="outline" onclick={() => { onsettle('over') }}>Replace the file</Button>
    <Button onclick={() => { onsettle('another') }}>Save as…</Button>
  </DialogFooter>
</Panel>

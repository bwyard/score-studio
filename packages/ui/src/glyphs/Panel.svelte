<script lang="ts">
  import type { Snippet } from 'svelte'
  import Dialog from '../sparks/Dialog.svelte'
  import DialogContent from '../sparks/DialogContent.svelte'
  import DialogDescription from '../sparks/DialogDescription.svelte'
  import DialogTitle from '../sparks/DialogTitle.svelte'

  type Props = {
    title: string
    description: string
    onclose: () => void
    children?: Snippet
  }

  const { title, description, onclose, children }: Props = $props()
</script>

<Dialog open onOpenChange={open => { if (!open) onclose() }}>
  <DialogContent>
    <div class="flex flex-col gap-2">
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription>{description}</DialogDescription>
    </div>
    {@render children?.()}
  </DialogContent>
</Dialog>

<script lang="ts">
  import type { Snippet } from 'svelte'
  import Button from '../sparks/Button.svelte'
  import Dialog from '../sparks/Dialog.svelte'
  import DialogContent from '../sparks/DialogContent.svelte'
  import DialogDescription from '../sparks/DialogDescription.svelte'
  import DialogTitle from '../sparks/DialogTitle.svelte'
  import { X } from './icons.js'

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
    <div class="flex flex-col gap-2 pr-10">
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription>{description}</DialogDescription>
    </div>
    {@render children?.()}
    <Button variant="ghost" size="icon" class="absolute top-3 right-3" aria-label="Close" onclick={onclose}><X aria-hidden="true" /></Button>
  </DialogContent>
</Dialog>

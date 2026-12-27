<script lang="ts">
  import { Dialog as DialogPrimitive } from 'bits-ui'
  import type { DialogContentProps } from 'bits-ui'
  import { tv } from 'tailwind-variants'
  import DialogOverlay from './DialogOverlay.svelte'

  type Props = Omit<DialogContentProps, 'class' | 'child'> & { class?: string }

  let { ref = $bindable(null), class: className, children, ...restProps }: Props = $props()

  const content = tv({
    base: [
      'fixed top-1/2 left-1/2 z-50 -translate-x-1/2 -translate-y-1/2',
      'flex max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] flex-col gap-5 overflow-y-auto p-6 sm:max-w-lg',
      'rounded-lg border border-border bg-popover text-sm text-popover-foreground outline-none',
    ],
  })
</script>

<DialogPrimitive.Portal>
  <DialogOverlay />
  <DialogPrimitive.Content bind:ref data-slot="dialog-content" class={content({ class: className })} {...restProps}>
    {@render children?.()}
  </DialogPrimitive.Content>
</DialogPrimitive.Portal>

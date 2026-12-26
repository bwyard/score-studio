<script lang="ts">
  import { Tooltip as TooltipPrimitive } from 'bits-ui'
  import type { TooltipContentProps } from 'bits-ui'
  import { tv } from 'tailwind-variants'

  type Props = Omit<TooltipContentProps, 'class' | 'child'> & {
    class?: string
    /** Keep the words beside their button in the page, instead of at the end of it. */
    inline?: boolean
  }

  let { ref = $bindable(null), class: className, sideOffset = 6, side = 'top', inline = false, children, ...restProps }: Props = $props()

  const content = tv({
    base: 'z-50 w-fit max-w-xs rounded-md border border-border bg-popover px-3 py-1.5 text-xs text-popover-foreground',
  })
</script>

<TooltipPrimitive.Portal disabled={inline}>
  <TooltipPrimitive.Content bind:ref data-slot="tooltip-content" {sideOffset} {side} class={content({ class: className })} {...restProps}>
    {@render children?.()}
  </TooltipPrimitive.Content>
</TooltipPrimitive.Portal>

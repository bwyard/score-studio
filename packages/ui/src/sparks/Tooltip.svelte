<script lang="ts">
  import { Tooltip as TooltipPrimitive } from 'bits-ui'
  import type { TooltipRootProps } from 'bits-ui'
  import type { Snippet } from 'svelte'

  type Props = Pick<TooltipRootProps, 'open' | 'onOpenChange' | 'disabled'> & { children?: Snippet }

  let { open = $bindable(false), children, ...restProps }: Props = $props()
</script>

<TooltipPrimitive.Root bind:open {...restProps}>
  {@render children?.()}
</TooltipPrimitive.Root>

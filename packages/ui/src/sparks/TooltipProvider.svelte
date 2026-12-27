<script lang="ts">
  import { Tooltip as TooltipPrimitive } from 'bits-ui'
  import type { TooltipProviderProps } from 'bits-ui'

  const { delayDuration = 500, children, ...restProps }: TooltipProviderProps = $props()
</script>

<TooltipPrimitive.Provider {delayDuration} {...restProps}>
  {@render children?.()}
</TooltipPrimitive.Provider>

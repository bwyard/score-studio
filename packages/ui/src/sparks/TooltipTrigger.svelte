<script lang="ts">
  import { Tooltip as TooltipPrimitive } from 'bits-ui'
  import type { TooltipTriggerProps } from 'bits-ui'

  let { ref = $bindable(null), ...restProps }: TooltipTriggerProps = $props()
</script>

<TooltipPrimitive.Trigger bind:ref data-slot="tooltip-trigger" {...restProps} />

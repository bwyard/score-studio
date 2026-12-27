<script lang="ts">
  import { DropdownMenu as DropdownMenuPrimitive } from 'bits-ui'
  import type { DropdownMenuTriggerProps } from 'bits-ui'

  type Props = Omit<DropdownMenuTriggerProps, 'class' | 'child'> & { class?: string }

  let { ref = $bindable(null), children, ...restProps }: Props = $props()
</script>

<DropdownMenuPrimitive.Trigger bind:ref data-slot="dropdown-menu-trigger" {...restProps}>
  {@render children?.()}
</DropdownMenuPrimitive.Trigger>

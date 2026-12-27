<script lang="ts">
  import { DropdownMenu as DropdownMenuPrimitive } from 'bits-ui'
  import type { DropdownMenuItemProps } from 'bits-ui'
  import { tv } from 'tailwind-variants'

  type Props = Omit<DropdownMenuItemProps, 'class' | 'child'> & { class?: string }

  let { ref = $bindable(null), class: className, children, ...restProps }: Props = $props()

  const item = tv({
    base: [
      'flex min-h-10 w-full cursor-default items-center gap-6 rounded-md border border-transparent px-3 py-1.5 outline-none select-none',
      'data-highlighted:border-input data-highlighted:bg-muted forced-colors:data-highlighted:border-[Highlight]',
      'data-disabled:pointer-events-none data-disabled:opacity-50',
    ],
  })
</script>

<DropdownMenuPrimitive.Item bind:ref data-slot="dropdown-menu-item" class={item({ class: className })} {...restProps}>
  {@render children?.()}
</DropdownMenuPrimitive.Item>

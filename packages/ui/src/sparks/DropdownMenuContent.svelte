<script lang="ts">
  import { DropdownMenu as DropdownMenuPrimitive } from 'bits-ui'
  import type { DropdownMenuContentProps } from 'bits-ui'
  import { tv } from 'tailwind-variants'

  type Props = Omit<DropdownMenuContentProps, 'class' | 'child'> & {
    class?: string
    /** Keep the menu beside its button in the page, instead of at the end of it. */
    inline?: boolean
  }

  let { ref = $bindable(null), class: className, sideOffset = 6, align = 'start', inline = false, children, ...restProps }: Props = $props()

  const content = tv({
    base: [
      'z-50 min-w-64 rounded-lg border border-border bg-popover p-1.5 text-sm text-popover-foreground outline-none',
      'max-h-(--bits-dropdown-menu-content-available-height) max-w-[calc(100vw-1rem)] overflow-y-auto',
    ],
  })
</script>

<DropdownMenuPrimitive.Portal disabled={inline}>
  <DropdownMenuPrimitive.Content
    bind:ref
    data-slot="dropdown-menu-content"
    {sideOffset}
    {align}
    class={content({ class: className })}
    {...restProps}
  >
    {@render children?.()}
  </DropdownMenuPrimitive.Content>
</DropdownMenuPrimitive.Portal>

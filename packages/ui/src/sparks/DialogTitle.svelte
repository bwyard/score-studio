<script lang="ts">
  import { Dialog as DialogPrimitive } from 'bits-ui'
  import type { DialogTitleProps } from 'bits-ui'
  import { tv } from 'tailwind-variants'

  type Props = Omit<DialogTitleProps, 'class' | 'child'> & { class?: string }

  let { ref = $bindable(null), class: className, children, ...restProps }: Props = $props()

  const title = tv({ base: 'text-lg leading-snug font-medium' })
</script>

<DialogPrimitive.Title bind:ref data-slot="dialog-title" class={title({ class: className })} {...restProps}>
  {@render children?.()}
</DialogPrimitive.Title>

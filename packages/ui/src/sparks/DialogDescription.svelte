<script lang="ts">
  import { Dialog as DialogPrimitive } from 'bits-ui'
  import type { DialogDescriptionProps } from 'bits-ui'
  import { tv } from 'tailwind-variants'

  type Props = Omit<DialogDescriptionProps, 'class' | 'child'> & { class?: string }

  let { ref = $bindable(null), class: className, children, ...restProps }: Props = $props()

  const description = tv({ base: 'text-sm text-muted-foreground' })
</script>

<DialogPrimitive.Description bind:ref data-slot="dialog-description" class={description({ class: className })} {...restProps}>
  {@render children?.()}
</DialogPrimitive.Description>

<script lang="ts" module>
  import { tv, type VariantProps } from 'tailwind-variants'
  import { STATUS_TEXT } from './status-tint.js'

  export const alertVariants = tv({
    base: 'flex w-full flex-wrap items-start gap-x-4 gap-y-1 rounded-md border px-4 py-3 text-sm',
    variants: {
      variant: {
        default: 'border-border bg-popover text-popover-foreground',
        destructive: `border-destructive/60 bg-destructive/10 ${STATUS_TEXT.destructive}`,
      },
    },
    defaultVariants: { variant: 'default' },
  })

  export type AlertVariant = VariantProps<typeof alertVariants>['variant']
</script>

<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { HTMLAttributes } from 'svelte/elements'

  type Props = {
    variant?: AlertVariant
    /** The name of the message. It is only read out when somebody comes here: a LiveRegion tells it at once. */
    label: string
    class?: string
    children?: Snippet
  } & Omit<HTMLAttributes<HTMLElement>, 'class' | 'aria-label'>

  const { variant, label, class: className, children, ...restProps }: Props = $props()
</script>

<section data-slot="alert" aria-label={label} class={alertVariants({ variant, class: className })} {...restProps}>
  {@render children?.()}
</section>

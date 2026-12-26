<script lang="ts" module>
  import { tv, type VariantProps } from 'tailwind-variants'

  export const buttonVariants = tv({
    base: [
      'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md border border-transparent',
      'text-sm font-medium select-none',
      'outline-2 outline-offset-2 outline-transparent focus-visible:outline-ring',
      'disabled:pointer-events-none disabled:opacity-50',
      '[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*=size-])]:size-4',
    ],
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/90',
        outline: 'border-input bg-background text-foreground hover:bg-muted',
        ghost: 'text-foreground hover:bg-muted',
      },
      size: {
        sm: 'h-7 min-w-7 px-2 text-xs',
        md: 'h-9 px-3',
        lg: 'h-11 px-5 text-base',
        icon: 'size-9',
      },
    },
    defaultVariants: { variant: 'default', size: 'md' },
  })

  export type ButtonVariant = VariantProps<typeof buttonVariants>['variant']
  export type ButtonSize = VariantProps<typeof buttonVariants>['size']
</script>

<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { HTMLButtonAttributes } from 'svelte/elements'

  type Props = {
    variant?: ButtonVariant
    size?: ButtonSize
    class?: string
    ref?: HTMLButtonElement | null
    children?: Snippet
  } & Omit<HTMLButtonAttributes, 'class'>

  let { variant, size, type = 'button', class: className, ref = $bindable(null), children, ...restProps }: Props = $props()
</script>

<button bind:this={ref} data-slot="button" {type} class={buttonVariants({ variant, size, class: className })} {...restProps}>
  {@render children?.()}
</button>

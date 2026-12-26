<script lang="ts" module>
  import { tv } from 'tailwind-variants'

  export const toggleVariants = tv({
    base: [
      'inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-input text-xs font-medium select-none',
      'text-muted-foreground hover:bg-muted hover:text-foreground',
      'outline-2 outline-offset-2 outline-transparent focus-visible:outline-ring',
      'aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background',
      'forced-colors:aria-pressed:bg-[Highlight] forced-colors:aria-pressed:text-[HighlightText] forced-colors:aria-pressed:forced-color-adjust-none',
    ],
  })
</script>

<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { HTMLButtonAttributes } from 'svelte/elements'

  type Props = {
    pressed: boolean
    class?: string
    ref?: HTMLButtonElement | null
    children?: Snippet
  } & Omit<HTMLButtonAttributes, 'class' | 'aria-pressed'>

  let { pressed, class: className, ref = $bindable(null), children, ...restProps }: Props = $props()
</script>

<button bind:this={ref} data-slot="toggle" type="button" aria-pressed={pressed} class={toggleVariants({ class: className })} {...restProps}>
  {@render children?.()}
</button>

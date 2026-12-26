<script lang="ts">
  import { tv } from 'tailwind-variants'
  import type { HTMLInputAttributes } from 'svelte/elements'

  const input = tv({
    base: [
      'h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground',
      'placeholder:text-muted-foreground',
      'outline-2 outline-offset-2 outline-transparent focus-visible:outline-ring',
      'disabled:opacity-50',
    ],
  })

  type Props = Omit<HTMLInputAttributes, 'class' | 'value'> & { class?: string; value?: string; ref?: HTMLInputElement | null }

  let { ref = $bindable(null), value = $bindable(), class: className, ...restProps }: Props = $props()
</script>

<input bind:this={ref} data-slot="input" class={input({ class: className })} bind:value {...restProps} />

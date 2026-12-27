<script lang="ts">
  import type { Snippet } from 'svelte'
  import { tv } from 'tailwind-variants'

  type Props = { class?: string; children?: Snippet }

  const { class: className, children }: Props = $props()

  const footer = tv({ base: 'flex flex-col-reverse gap-2 sm:flex-row sm:justify-end' })
</script>

<div data-slot="dialog-footer" class={footer({ class: className })}>
  {@render children?.()}
</div>

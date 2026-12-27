<script lang="ts">
  import { Dialog as DialogPrimitive } from 'bits-ui'
  import { tv } from 'tailwind-variants'

  type Props = { ref?: HTMLElement | null; class?: string }

  let { ref = $bindable(null), class: className }: Props = $props()

  const overlay = tv({ base: 'fixed inset-0 isolate z-50 bg-black/60' })
</script>

<DialogPrimitive.Overlay bind:ref data-slot="dialog-overlay" class={overlay({ class: className })} />

<script lang="ts">
  type Props = {
    /** What it makes wider, for a screen reader. */
    label: string
    /** The part on the left, in percent. */
    value: number
    least: number
    most: number
    /** Where a double click and Enter put it. */
    usual: number
    onmove: (value: number) => void
    /** It is let go, so the value can be kept. */
    onrest?: () => void
  }

  const { label, value, least, most, usual, onmove, onrest }: Props = $props()

  const STEP = 2

  const move = (to: number): void => { onmove(Math.round(Math.min(most, Math.max(least, to)) * 10) / 10) }

  const keys: Readonly<Record<string, () => number>> = {
    ArrowLeft: () => value - STEP,
    ArrowRight: () => value + STEP,
    Home: () => least,
    End: () => most,
    Enter: () => usual,
  }

  const onkeydown = (event: KeyboardEvent): void => {
    const to = keys[event.key]
    if (to === undefined || event.ctrlKey || event.metaKey || event.altKey) return
    event.preventDefault()
    move(to())
    onrest?.()
  }

  type Pointer = PointerEvent & { readonly currentTarget: HTMLElement }

  const onpointerdown = (event: Pointer): void => {
    if (event.button === 0) event.currentTarget.setPointerCapture(event.pointerId)
  }

  const onpointermove = ({ currentTarget, pointerId, clientX }: Pointer): void => {
    const around = currentTarget.parentElement?.getBoundingClientRect()
    if (around !== undefined && currentTarget.hasPointerCapture(pointerId)) move((clientX - around.left) / around.width * 100)
  }
</script>

<!-- A separator that can be moved is something to operate. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  data-slot="divider"
  role="separator"
  tabindex="0"
  aria-orientation="vertical"
  aria-label={label}
  aria-valuenow={Math.round(value)}
  aria-valuemin={least}
  aria-valuemax={most}
  aria-valuetext="{Math.round(value)}%"
  class={['group/divider relative flex w-6 cursor-col-resize touch-none items-center justify-center select-none',
    'before:absolute before:inset-y-0 before:left-1/2 before:w-px before:bg-border hover:before:bg-input',
    'outline-2 -outline-offset-2 outline-transparent focus-visible:outline-ring']}
  {onkeydown}
  {onpointerdown}
  {onpointermove}
  onlostpointercapture={onrest}
  ondblclick={() => { move(usual); onrest?.() }}
>
  <span class="relative h-10 w-1.5 rounded-full bg-input group-hover/divider:bg-foreground forced-colors:bg-[ButtonText]"></span>
</div>

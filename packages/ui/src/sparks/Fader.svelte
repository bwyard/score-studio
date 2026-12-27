<script lang="ts">
  import { turning } from '../turning.js'
  import type { Turned } from '../turning.js'

  type Props = Turned & {
    /** What a screen reader calls it. */
    label: string
    /** How far it is pushed, from 0 to 1. */
    share: number
    /** What it is now. */
    value: string
    /** Nobody set it. */
    isUsual?: boolean
    title?: string
  }

  const { label, share, value, isUsual = false, title, onturn, onstep, onrest }: Props = $props()

  const WHOLE = 100
  const handlers = turning('across', () => share, {
    onturn: to => { onturn(to) },
    onstep: by => { onstep(by) },
    onrest: keep => { onrest(keep) },
  })
</script>

<div
  data-slot="fader"
  data-usual={isUsual}
  role="slider"
  tabindex="0"
  aria-label={label}
  aria-valuemin={0}
  aria-valuemax={WHOLE}
  aria-valuenow={Math.round(share * WHOLE)}
  aria-valuetext={isUsual ? `${value}, as usual` : value}
  {title}
  class="group/fader relative flex h-7 w-full cursor-ew-resize touch-none items-center rounded-md outline-offset-2 select-none focus-visible:outline-2 focus-visible:outline-ring"
  {...handlers}
>
  <span class="h-1.5 w-full overflow-hidden rounded-full bg-input">
    <span style:width="{share * WHOLE}%" class="block h-full bg-(--sound,currentColor) group-data-[usual=true]/fader:bg-muted-foreground forced-colors:bg-[Highlight]"></span>
  </span>
  <span style:left="{share * WHOLE}%" class="absolute h-5 w-2 -translate-x-1/2 rounded-sm bg-foreground forced-colors:bg-[ButtonText]"></span>
</div>

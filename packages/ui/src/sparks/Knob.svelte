<script lang="ts">
  import { turning } from '../turning.js'
  import type { Turned } from '../turning.js'

  type Props = Turned & {
    /** What is written under it. */
    name: string
    /** What a screen reader calls it. */
    label: string
    /** How far it is turned, from 0 to 1. */
    share: number
    /** Where the light starts, from 0 to 1. The middle for one that goes both ways. */
    origin?: number
    /** What it is now, with its unit. */
    value: string
    /** Nobody set it. */
    isUsual?: boolean
    title?: string
  }

  const { name, label, share, origin = 0, value, isUsual = false, title, onturn, onstep, onrest }: Props = $props()

  /** Three quarters of a circle, open at the bottom. */
  const ARC = 'M 9.4 30.6 A 15 15 0 1 1 30.6 30.6'
  const WHOLE = 100

  const lit = $derived([0, Math.min(share, origin) * WHOLE, Math.abs(share - origin) * WHOLE, WHOLE].join(' '))
  const handlers = turning('up', () => share, {
    onturn: to => { onturn(to) },
    onstep: by => { onstep(by) },
    onrest: keep => { onrest(keep) },
  })
</script>

<div
  data-slot="knob"
  data-usual={isUsual}
  role="slider"
  tabindex="0"
  aria-label={label}
  aria-valuemin={0}
  aria-valuemax={WHOLE}
  aria-valuenow={Math.round(share * WHOLE)}
  aria-valuetext={isUsual ? `${value}, as usual` : value}
  {title}
  class={['group/knob flex w-18 cursor-ns-resize touch-none flex-col items-center rounded-md px-1 py-1.5 select-none',
    'hover:bg-muted -outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring']}
  {...handlers}
>
  <svg viewBox="0 0 40 40" class="size-11" aria-hidden="true">
    <path d={ARC} pathLength={WHOLE} class="fill-none stroke-input" stroke-width="3" stroke-linecap="round" />
    <path d={ARC} pathLength={WHOLE} stroke-dasharray={lit} class="fill-none stroke-(--sound,currentColor) group-data-[usual=true]/knob:stroke-muted-foreground" stroke-width="3" />
    <line x1="20" y1="13" x2="20" y2="7.5" transform="rotate({-135 + share * 270} 20 20)" class="stroke-foreground" stroke-width="2.5" stroke-linecap="round" />
  </svg>
  <span class="w-full truncate text-center text-xs text-foreground tabular-nums group-data-[usual=true]/knob:text-muted-foreground">{value}</span>
  <span class="w-full truncate text-center text-xs text-muted-foreground">{name}</span>
</div>

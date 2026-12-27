<script lang="ts">
  import { FASTEST, readTempo, SLOWEST } from '@score/studio'
  import { tick } from 'svelte'
  import { Input, Tooltip, TooltipContent, TooltipTrigger } from '@score/ui'

  type Props = {
    bpm?: number
    /** Whether the song says its tempo as a number. */
    canSet: boolean
    onset: (bpm: number) => void
  }

  type FieldEvent = Event & { readonly currentTarget: HTMLInputElement }

  const { bpm, canSet, onset }: Props = $props()

  /** What is being typed. */
  let typed = $state<string>()

  const shown = $derived(bpm === undefined ? '–' : String(Number(bpm.toFixed(2))))
  const isWrong = $derived(typed !== undefined && readTempo(typed) === undefined)
  const about = $derived(canSet ? 'Tempo: write another one in the song.' : 'The song works out its tempo. Change it in the code.')

  /** The first click selects all of it, so the browser must not put its cursor where the mouse is. */
  const onmousedown = (event: FieldEvent): void => {
    if (event.currentTarget === document.activeElement) return
    event.preventDefault()
    event.currentTarget.focus()
  }

  const settle = (): void => {
    const next = typed === undefined ? undefined : readTempo(typed)
    typed = undefined
    if (next !== undefined && String(next) !== shown) onset(next)
  }

  const step = (by: number): void => {
    const from = readTempo(typed ?? shown)
    if (from !== undefined) typed = String(Math.min(FASTEST, Math.max(SLOWEST, from + by)))
  }

  const keys: Readonly<Record<string, (field: HTMLInputElement) => void>> = {
    Enter: field => {
      if (isWrong) return
      settle()
      void tick().then(() => { field.select() })
    },
    Escape: () => { typed = undefined },
    ArrowUp: () => { step(1) },
    ArrowDown: () => { step(-1) },
  }

  const onkeydown = (event: KeyboardEvent & { readonly currentTarget: HTMLInputElement }): void => {
    const act = keys[event.key]
    if (act === undefined || event.ctrlKey || event.metaKey) return
    event.preventDefault()
    act(event.currentTarget)
  }
</script>

<div class="flex items-center gap-1.5">
  <Tooltip>
    <TooltipTrigger>
      {#snippet child({ props })}
        <Input
          {...props}
          type="text"
          inputmode="decimal"
          autocomplete="off"
          aria-label="BPM"
          aria-invalid={isWrong}
          aria-describedby={isWrong ? 'tempo-wrong' : undefined}
          readonly={!canSet}
          class="w-18 px-2 text-center text-xl font-medium tabular-nums low:w-14 low:text-base read-only:border-transparent aria-invalid:border-destructive"
          bind:value={() => typed ?? shown, text => { typed = text }}
          onfocus={({ currentTarget }: FieldEvent) => { currentTarget.select() }}
          {onmousedown}
          onblur={settle}
          {onkeydown}
        />
      {/snippet}
    </TooltipTrigger>
    <TooltipContent inline strategy="fixed">{about}</TooltipContent>
  </Tooltip>
  <span class="text-xs text-muted-foreground" aria-hidden="true">BPM</span>
  {#if isWrong}<p id="tempo-wrong" class="text-sm text-destructive">From {SLOWEST} to {FASTEST}</p>{/if}
</div>

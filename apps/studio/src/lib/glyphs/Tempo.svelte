<script lang="ts">
  import { FASTEST, readTempo, SLOWEST } from '@score/studio'
  import { Input, Tooltip, TooltipContent, TooltipTrigger } from '@score/ui'

  type Props = {
    bpm?: number
    /** Whether the song says its tempo as a number. */
    canSet: boolean
    onset: (bpm: number) => void
  }

  const { bpm, canSet, onset }: Props = $props()

  /** What is being typed. */
  let typed = $state<string>()

  const shown = $derived(bpm === undefined ? '–' : String(Number(bpm.toFixed(2))))
  const isWrong = $derived(typed !== undefined && readTempo(typed) === undefined)
  const about = $derived(canSet ? 'Tempo: write another one in the song.' : 'The song works out its tempo. Change it in the code.')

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
      field.select()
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
          class="w-18 px-2 text-center text-xl font-medium tabular-nums read-only:border-transparent aria-invalid:border-destructive"
          bind:value={() => typed ?? shown, text => { typed = text }}
          onfocus={(event: FocusEvent & { readonly currentTarget: HTMLInputElement }) => { event.currentTarget.select() }}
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

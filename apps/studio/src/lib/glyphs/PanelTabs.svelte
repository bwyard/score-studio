<script lang="ts">
  type Props = {
    /** The panels, by the id of their element. */
    tabs: ReadonlyArray<readonly [id: string, name: string]>
    shown: string
    onpick: (id: string) => void
  }

  const { tabs, shown, onpick }: Props = $props()

  const at = $derived(tabs.findIndex(([id]) => id === shown))
  const moves: Readonly<Record<string, () => number>> = {
    ArrowLeft: () => at - 1,
    ArrowRight: () => at + 1,
    Home: () => 0,
    End: () => -1,
  }

  const onkeydown = (event: KeyboardEvent & { readonly currentTarget: HTMLElement }): void => {
    const to = moves[event.key]?.()
    const next = to === undefined ? undefined : tabs.at(to % tabs.length)
    if (next === undefined) return
    event.preventDefault()
    event.currentTarget.querySelector<HTMLElement>(`[data-tab=${next[0]}]`)?.focus()
    onpick(next[0])
  }
</script>

<div role="tablist" tabindex="-1" aria-label="Panels" class="flex gap-1 border-b border-border px-3" {onkeydown}>
  {#each tabs as [id, name] (id)}
    <button
      type="button"
      role="tab"
      data-tab={id}
      aria-selected={id === shown}
      aria-controls={id === shown ? 'panel' : undefined}
      tabindex={id === shown ? 0 : -1}
      class={['h-9 border-b-2 border-transparent px-3 text-sm text-muted-foreground hover:text-foreground aria-selected:border-primary aria-selected:text-foreground',
        'outline-2 -outline-offset-2 outline-transparent focus-visible:outline-ring']}
      onclick={() => { onpick(id) }}
    >{name}</button>
  {/each}
</div>

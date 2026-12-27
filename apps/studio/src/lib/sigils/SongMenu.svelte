<script lang="ts">
  import { keysOf } from '@score/studio'
  import type { Action, DeskEvent } from '@score/studio'
  import { ChevronDown, DropdownMenu, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuTrigger } from '@score/ui'
  import MenuEntry from '../glyphs/MenuEntry.svelte'

  type Props = {
    name: string
    hasFile: boolean
    isUnsaved: boolean
    isMac: boolean
    onact: (action: Action) => void
    ontell: (event: DeskEvent) => void
  }

  const { name, hasFile, isUnsaved, isMac, onact, ontell }: Props = $props()

  const files = [['new', 'New song'], ['open', 'Open…']] as const
  const saves = [['save', 'Save'], ['saveAs', 'Save as…']] as const
</script>

{#snippet entries(list: ReadonlyArray<readonly [Action, string]>)}
  {#each list as [action, label] (action)}
    <MenuEntry {label} keys={keysOf(action, isMac)[0]} onpick={() => { onact(action) }} />
  {/each}
{/snippet}

<div class="flex min-w-0 items-baseline gap-3 low:items-center low:gap-1">
  <DropdownMenu>
    <DropdownMenuTrigger
      aria-label="Song menu, {name}"
      class="flex h-9 min-w-0 items-center gap-2 rounded-md px-3 text-base low:px-2 low:text-sm outline-offset-2 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring data-[state=open]:bg-muted"
    >
      <span class="truncate">{name}</span>
      <ChevronDown class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </DropdownMenuTrigger>
    <DropdownMenuContent inline>
      {@render entries(files)}
      <MenuEntry label="Examples…" onpick={() => { ontell({ type: 'shows', panel: 'examples' }) }} />
      <DropdownMenuSeparator />
      {@render entries(saves)}
      <DropdownMenuSeparator />
      {@render entries([['keys', 'Keys']])}
    </DropdownMenuContent>
  </DropdownMenu>
  {#if isUnsaved || !hasFile}
    <span class={['shrink-0 text-xs text-muted-foreground low:w-10 low:leading-tight', !isUnsaved && 'low:hidden']}>{isUnsaved ? 'Not saved' : 'No file yet'}</span>
  {/if}
</div>

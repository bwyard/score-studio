<script lang="ts">
  import { ADDABLE } from '@score/edits'
  import { FAMILIES } from '@score/studio'
  import type { Family } from '@score/studio'
  import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Plus } from '@score/ui'

  type Props = { onadd: (word: string) => void }

  const { onadd }: Props = $props()

  const groups = FAMILIES
    .map((family: Family) => [family, ADDABLE.filter(one => one.family === family)] as const)
    .filter(([, instruments]) => instruments.length > 0)
</script>

<DropdownMenu>
  <DropdownMenuTrigger
    class="flex h-9 w-fit cursor-pointer items-center gap-2 rounded-md px-2 text-sm text-muted-foreground outline-offset-2 hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring data-[state=open]:bg-muted"
  >
    <Plus class="size-4" aria-hidden="true" />Add a track
  </DropdownMenuTrigger>
  <DropdownMenuContent inline class="w-96">
    {#each groups as [family, instruments], i (family)}
      {#if i > 0}<DropdownMenuSeparator />{/if}
      {#each instruments as { word, about } (word)}
        <DropdownMenuItem textValue={word} onSelect={() => { onadd(word) }}>
          <span class="flex min-w-0 items-baseline gap-2">
            <span style:--sound="var(--color-sound-{family})" class="size-2 shrink-0 rounded-full bg-(--sound)" aria-hidden="true"></span>
            <span class="shrink-0">{word}</span>
            <span class="truncate text-xs text-muted-foreground">{about}</span>
          </span>
        </DropdownMenuItem>
      {/each}
    {/each}
  </DropdownMenuContent>
</DropdownMenu>

<script lang="ts">
  import { Button, Input } from '@score/ui'
  import type { Guide } from '../../guide/guide.svelte.js'
  import { titleOf } from '../../guide/words.js'

  type Props = { guide: Guide }

  const { guide }: Props = $props()

  const FEW = 12

  /** The search that somebody wanted to see everything of. */
  let wantsAll = $state('')

  const isSearch = $derived(guide.query.trim() !== '')
  const shown = $derived(wantsAll === guide.query ? guide.found : guide.found.slice(0, FEW))
  const count = $derived(guide.found.length)
  const result = $derived(count === 0 ? 'Nothing found. Try another word, such as louder or echo.' : `${String(count)} found`)

  const focused = (element: HTMLInputElement): void => { element.select() }
</script>

<div class="flex flex-col gap-3 text-sm [@media(max-height:32rem)]:gap-1">
  <Input
    type="search"
    aria-label="Search the guide"
    placeholder="kick, louder, echo…"
    autocomplete="off"
    spellcheck={false}
    bind:value={() => guide.query, (text: string) => { guide.look(text) }}
    {@attach focused}
  />
  <!-- In a low window there is more use in one more word. -->
  <p role="status" class={['text-muted-foreground', shown.length > 0 && '[@media(max-height:32rem)]:sr-only']}>{isSearch ? result : 'Used the most:'}</p>
  <ul class="-mx-2 flex flex-col">
    {#each shown as entry (entry.id)}
      <li>
        <button
          type="button"
          onclick={() => { guide.read(entry.id) }}
          class="flex w-full flex-col rounded-md px-2 py-1.5 text-left [@media(max-height:32rem)]:py-1 outline-2 -outline-offset-2 outline-transparent hover:bg-muted focus-visible:outline-ring"
        >
          <span class="text-code-call">{titleOf(entry)}</span>
          <span class="text-xs text-muted-foreground">{entry.what.replaceAll('`', '')}</span>
        </button>
      </li>
    {/each}
  </ul>
  {#if shown.length < count}
    <Button size="sm" variant="outline" class="self-start" onclick={() => { wantsAll = guide.query }}>Show all {count}</Button>
  {/if}
</div>

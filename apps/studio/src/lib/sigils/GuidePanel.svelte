<script lang="ts">
  import { Button, X } from '@score/ui'
  import type { Guide } from '../../guide/guide.svelte.js'
  import GuideEntry from './GuideEntry.svelte'
  import GuideList from './GuideList.svelte'

  type Props = {
    guide: Guide
    /** It is under a tab, which has its name and puts it away. */
    hasTab?: boolean
  }

  const { guide, hasTab = false }: Props = $props()

  const onkeydown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    guide.close()
  }
</script>

<!-- Escape works from everything in it that has the keyboard. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<aside id="guide" aria-labelledby="guide-title" class="flex min-h-0 flex-1 flex-col" {onkeydown}>
  <div class={hasTab ? 'pt-2' : 'flex items-center justify-between py-1 pr-2 pl-4'}>
    <h2 id="guide-title" class={hasTab ? 'sr-only' : 'text-sm'}>Guide</h2>
    {#if !hasTab}<Button variant="ghost" size="icon" aria-label="Close the guide" onclick={guide.close}><X aria-hidden="true" /></Button>{/if}
  </div>
  {#key guide.refusal}
    {#if guide.refusal !== undefined}<p role="alert" class="px-4 pb-2 text-sm">{guide.refusal.text}</p>{/if}
  {/key}
  <div class="min-h-0 flex-1 overflow-y-auto px-4 pt-1 pb-4">
    {#key guide.turn}
      {#if guide.entry === undefined}
        <GuideList {guide} />
      {:else}
        {#key guide.entry.id}<GuideEntry {guide} entry={guide.entry} />{/key}
      {/if}
    {/key}
  </div>
</aside>

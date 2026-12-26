<script lang="ts">
  import { entryOf } from '@score/reference'
  import type { Entry } from '@score/reference'
  import { Button, ChevronLeft } from '@score/ui'
  import type { Guide } from '../../guide/guide.svelte.js'
  import { exampleFor, wordFor } from '../../guide/insertions.js'
  import { aboutSetting, titleOf } from '../../guide/words.js'
  import GuideExample from '../glyphs/GuideExample.svelte'
  import Prose from '../glyphs/Prose.svelte'

  type Props = { guide: Guide; entry: Entry }

  const { guide, entry }: Props = $props()

  const title = $derived(titleOf(entry))
  const word = $derived(wordFor(entry, guide.song))
  const examples = $derived(entry.examples.map(code => ({ code, insertion: exampleFor(code, guide.song) })))
  const related = $derived(entry.related.map(id => entryOf(id)).filter(one => one?.songs.includes(guide.song) === true).slice(0, 6))
  const onlyOn = $derived(entry.on?.join(', '))
  const notOn = $derived(entry.isSilent === true ? 'It does nothing yet.' : entry.nothingOn === undefined ? undefined : `It does nothing on ${entry.nothingOn.join(', ')}.`)

  /** Whoever opened it hears its name first. */
  const focused = (element: HTMLElement): void => { element.focus() }
</script>

<div class="flex flex-col gap-4 text-sm">
  <Button size="sm" variant="ghost" class="-ml-2 self-start" onclick={() => { guide.read() }}><ChevronLeft aria-hidden="true" /> All words</Button>
  <div class="flex flex-wrap items-center justify-between gap-2">
    <h3 tabindex="-1" {@attach focused} class="text-base text-code-call outline-none">{title}</h3>
    {#if word !== undefined}
      <Button size="sm" onclick={() => { guide.insert(word) }}>Insert {title}</Button>
    {/if}
  </div>
  <Prose text={entry.what} />
  {#if onlyOn !== undefined}<p>Only on {onlyOn}.</p>{/if}
  {#if notOn !== undefined}<p>{notOn}</p>{/if}
  {#if entry.takes.length > 0}
    <dl class="flex flex-col gap-2">
      {#each entry.takes as setting (setting.name)}
        <div>
          <dt class="text-code-number">{setting.name}</dt>
          <dd class="text-muted-foreground"><Prose text={aboutSetting(setting)} /></dd>
        </div>
      {/each}
    </dl>
  {/if}
  {#if examples.length > 0}
    <h4>Examples</h4>
    <ul class="flex flex-col gap-2">
      {#each examples as { code, insertion } (code)}
        <GuideExample {code} oninsert={insertion && (() => { guide.insert(insertion) })} />
      {/each}
    </ul>
  {/if}
  {#if entry.more !== undefined}
    <details>
      <summary class="cursor-default rounded-sm outline-2 outline-offset-2 outline-transparent focus-visible:outline-ring">More about it</summary>
      <div class="flex flex-col gap-2 pt-2 text-muted-foreground"><Prose text={entry.more} /></div>
    </details>
  {/if}
  {#if related.length > 0}
    <div class="flex flex-wrap items-center gap-2">
      <h4 class="w-full">See also</h4>
      {#each related as other (other?.id)}
        {#if other !== undefined}
          <Button size="sm" variant="outline" onclick={() => { guide.read(other.id) }}>{titleOf(other)}</Button>
        {/if}
      {/each}
    </div>
  {/if}
</div>

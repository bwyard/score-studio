<script lang="ts">
  import { Button } from '@score/ui'
  import type { SoundingBar, Switch } from '@score/studio'
  import TrackRow from '../glyphs/TrackRow.svelte'

  type Props = {
    bar: SoundingBar
    /** The beats that each track hits now, by its id. */
    lit: ReadonlyMap<string, ReadonlyArray<number>>
    switches?: Readonly<Record<Switch, ReadonlySet<string>>>
    onflip: (action: Switch, track: string) => void
  }

  const { bar, lit, switches, onflip }: Props = $props()

  /** A song names all its kicks together, and only the screen counts them. */
  const wordFor = (name: string): string => name.replace(/ \d+$/, '')

  const rows = $derived(bar.score.tracks.map(track => ({ track, word: wordFor(track.name) })))
</script>

<!-- Without a button in it, the list needs to be reached by itself to scroll it with the keyboard. -->
<section
  aria-label="Tracks"
  {...(switches === undefined ? { tabindex: 0 } : {})}
  class="min-h-0 overflow-y-auto px-4 py-2 outline-2 -outline-offset-2 outline-transparent focus-visible:outline-ring"
>
<svelte:boundary>
  <ul class="flex flex-col">
    {#each rows as { track, word } (track.id)}
      <TrackRow
        {track}
        {bar}
        lit={lit.get(track.id)}
        switches={switches && { mute: switches.mute.has(word), solo: switches.solo.has(word) }}
        onflip={(action: Switch) => { onflip(action, word) }}
      />
    {/each}
  </ul>

  {#snippet failed(_, reset)}
    <p class="py-2 text-sm text-muted-foreground">The tracks cannot be shown.</p>
    <Button size="sm" variant="outline" onclick={reset}>Show them again</Button>
  {/snippet}
</svelte:boundary>
</section>

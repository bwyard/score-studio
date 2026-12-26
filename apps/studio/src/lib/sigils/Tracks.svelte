<script lang="ts">
  import type { SoundingBar, Switch } from '@score/studio'
  import TrackRow from '../glyphs/TrackRow.svelte'

  type Props = {
    bar: SoundingBar
    sounding: ReadonlySet<string>
    switches?: Readonly<Record<Switch, ReadonlySet<string>>>
    onflip: (action: Switch, track: string) => void
  }

  const { bar, sounding, switches, onflip }: Props = $props()

  /** A song names all its kicks together, and only the screen counts them. */
  const wordFor = (name: string): string => name.replace(/ \d+$/, '')

  const rows = $derived(bar.score.tracks.map(track => ({ track, word: wordFor(track.name) })))
</script>

<section aria-label="Tracks">
  <ul class="flex flex-col">
    {#each rows as { track, word } (track.id)}
      <TrackRow
        {track}
        {bar}
        isSounding={sounding.has(track.id)}
        switches={switches && { mute: switches.mute.has(word), solo: switches.solo.has(word) }}
        onflip={(action: Switch) => { onflip(action, word) }}
      />
    {/each}
  </ul>
</section>

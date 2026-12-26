<script lang="ts">
  import { actionFor, titleOf } from '@score/studio'
  import type { Action } from '@score/studio'
  import { Button, Divider, LiveRegion, TooltipProvider } from '@score/ui'
  import { EXAMPLES } from './examples.js'
  import { createLayout, LEAST, MOST, USUAL } from './layout.svelte.js'
  import ChangedPanel from './lib/sigils/ChangedPanel.svelte'
  import ExamplesPanel from './lib/sigils/ExamplesPanel.svelte'
  import KeysPanel from './lib/sigils/KeysPanel.svelte'
  import LeavingPanel from './lib/sigils/LeavingPanel.svelte'
  import LeftOut from './lib/sigils/LeftOut.svelte'
  import Music from './lib/sigils/Music.svelte'
  import Problem from './lib/sigils/Problem.svelte'
  import SongMenu from './lib/sigils/SongMenu.svelte'
  import Transport from './lib/sigils/Transport.svelte'
  import type { Studio } from './studio.svelte.js'

  type Props = { studio: Studio; isMac: boolean }

  const { studio, isMac }: Props = $props()

  const layout = createLayout()
  const { editor, guide, sounding } = $derived(studio)
  const { panel, notice, song, isUnsaved } = $derived(studio.desk)

  const hasMusic = $derived(layout.isSingle || layout.hasSteps || guide.isOpen)

  const close = (): void => { studio.tell({ type: 'closes' }) }

  /** The music can be stopped whatever lies over the song. */
  const isAllowed = (action: Action): boolean => panel === undefined || action === 'stop' || action === 'panic'

  /** Before the editor sees it, which has some of these keys as well. */
  const onkeydowncapture = (event: KeyboardEvent): void => {
    const action = actionFor(event, isMac)
    if (action === undefined) return
    event.preventDefault()
    event.stopPropagation()
    if (isAllowed(action) && !event.repeat) studio.act(action)
  }
</script>

<svelte:window {onkeydowncapture} onpagehide={studio.keep} />

<TooltipProvider>
<main class="grid h-dvh grid-rows-[auto_minmax(9rem,1fr)_auto] overflow-y-auto">
  <h1 class="sr-only">Score</h1>
  <header class="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-2 border-b border-border px-1 py-2 low:flex-nowrap low:gap-x-2 low:py-1">
    <SongMenu name={titleOf(song)} hasFile={song.folder !== undefined} {isUnsaved} {isMac} onact={studio.act} ontell={studio.tell} />
    <Transport
      status={studio.status}
      hasEdits={studio.hasEdits}
      bar={sounding.bar}
      beat={sounding.beat}
      tempo={studio.tempo}
      canSetTempo={studio.canSetTempo}
      onact={studio.act}
      ontempo={studio.setTempo}
    />
    {#if !layout.isSingle}
      <div class="order-2 mr-2 ml-auto flex gap-1">
        <Button variant="ghost" class="aria-pressed:bg-muted" aria-pressed={layout.hasSteps} onclick={layout.flipSteps}>Steps</Button>
        <Button
          variant="ghost"
          class="aria-expanded:bg-muted"
          aria-expanded={guide.isOpen}
          aria-controls={guide.isOpen ? 'guide' : undefined}
          onclick={() => { if (guide.isOpen) guide.close(); else guide.open() }}
        >Guide</Button>
      </div>
    {/if}
    {#if notice !== undefined}
      <p data-kind={notice.kind} class="order-3 basis-full px-3 text-sm text-muted-foreground data-[kind=problem]:text-destructive">{notice.text}</p>
    {/if}
  </header>

  <div
    style:--code="{layout.split}fr"
    style:--music="{100 - layout.split}fr"
    class={['grid min-h-0', layout.isNarrow ? 'grid-rows-[minmax(0,1fr)_auto]' : 'grid-rows-[minmax(0,1fr)]', !layout.isNarrow && hasMusic && 'grid-cols-[minmax(0,var(--code))_auto_minmax(0,var(--music))]']}
  >
    <!-- What is typed changes the size of nothing around it. -->
    <div class="min-h-0 min-w-0 contain-strict" {@attach editor.mount}></div>
    {#if hasMusic}
      {#if !layout.isNarrow}
        <Divider label="Width of the code" value={layout.split} least={LEAST} most={MOST} usual={USUAL} onmove={layout.divide} onrest={layout.keep} />
      {/if}
      <Music {studio} {layout} />
    {/if}
  </div>

  {#if studio.problem !== undefined || studio.leftOut.length > 0}
    <footer class="flex flex-col gap-3 border-t border-border px-4 py-3">
      {#if studio.problem !== undefined}<Problem problem={studio.problem} ongo={studio.goToProblem} />{/if}
      {#if studio.leftOut.length > 0}<LeftOut lines={studio.leftOut} />{/if}
    </footer>
  {/if}
</main>
</TooltipProvider>

<LiveRegion text={studio.news} />

{#if panel?.is === 'examples'}
  <ExamplesPanel examples={EXAMPLES} onpick={(name: string) => { studio.tell({ type: 'goes', to: { from: 'example', name } }) }} onclose={close} />
{:else if panel?.is === 'keys'}
  <KeysPanel {isMac} onclose={close} />
{:else if panel?.is === 'leaving'}
  <LeavingPanel name={titleOf(song)} onleave={(how: 'save' | 'discard') => { studio.tell({ type: 'leaves', how }) }} onclose={close} />
{:else if panel?.is === 'changed'}
  <ChangedPanel name={titleOf(song)} onsettle={(how: 'over' | 'another') => { studio.tell({ type: 'settles', how }) }} onclose={close} />
{/if}

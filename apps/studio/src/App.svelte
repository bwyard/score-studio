<script lang="ts">
  import { actionFor, titleOf } from '@score/studio'
  import type { Action } from '@score/studio'
  import { Button, LiveRegion, TooltipProvider } from '@score/ui'
  import { EXAMPLES } from './examples.js'
  import ChangedPanel from './lib/sigils/ChangedPanel.svelte'
  import ExamplesPanel from './lib/sigils/ExamplesPanel.svelte'
  import GuidePanel from './lib/sigils/GuidePanel.svelte'
  import KeysPanel from './lib/sigils/KeysPanel.svelte'
  import LeavingPanel from './lib/sigils/LeavingPanel.svelte'
  import LeftOut from './lib/sigils/LeftOut.svelte'
  import Problem from './lib/sigils/Problem.svelte'
  import SongMenu from './lib/sigils/SongMenu.svelte'
  import Tracks from './lib/sigils/Tracks.svelte'
  import Transport from './lib/sigils/Transport.svelte'
  import type { Studio } from './studio.svelte.js'

  type Props = { studio: Studio; isMac: boolean }

  const { studio, isMac }: Props = $props()

  const { editor, guide, sounding } = $derived(studio)
  const { panel, notice, song, isUnsaved } = $derived(studio.desk)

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
<main class="grid h-dvh grid-rows-[auto_minmax(9rem,1fr)_auto] overflow-y-auto sm:grid-cols-[minmax(0,1fr)_auto]">
  <h1 class="sr-only">Score</h1>
  <header class="flex min-w-0 flex-wrap items-center gap-x-4 px-1 py-2 sm:col-span-2">
    <SongMenu name={titleOf(song)} hasFile={song.folder !== undefined} {isUnsaved} {isMac} onact={studio.act} ontell={studio.tell} />
    {#if notice !== undefined}
      <p data-kind={notice.kind} class="order-last px-3 text-sm text-muted-foreground data-[kind=problem]:text-destructive">{notice.text}</p>
    {/if}
    <Button
      variant="ghost"
      class="mr-2 ml-auto"
      aria-expanded={guide.isOpen}
      aria-controls={guide.isOpen ? 'guide' : undefined}
      onclick={() => { if (guide.isOpen) guide.close(); else guide.open() }}
    >Guide</Button>
  </header>

  <div class="min-h-0 min-w-0" {@attach editor.mount}></div>

  {#if sounding.bar !== undefined || guide.isOpen}
    <div
      data-guide={guide.isOpen}
      class={['group/side flex max-h-[34dvh] min-h-0 flex-col border-t border-border data-[guide=true]:h-[55dvh] data-[guide=true]:max-h-none',
        'sm:h-auto sm:max-h-none sm:w-80 sm:border-t-0 sm:border-l sm:data-[guide=true]:h-auto lg:w-[26rem]']}
    >
      {#if sounding.bar !== undefined}
        <!-- On a small or a low screen there is no room for both. -->
        <div class="grid min-h-0 flex-1 group-data-[guide=true]/side:max-h-[40%] group-data-[guide=true]/side:flex-none group-data-[guide=true]/side:border-b group-data-[guide=true]/side:border-border max-sm:group-data-[guide=true]/side:hidden [@media(max-height:32rem)]:group-data-[guide=true]/side:hidden">
          <Tracks bar={sounding.bar} lit={sounding.lit} switches={studio.switches} onflip={studio.flip} />
        </div>
      {/if}
      {#if guide.isOpen}<GuidePanel {guide} />{/if}
    </div>
  {/if}

  <footer class="border-t border-border sm:col-span-2">
    {#if studio.problem !== undefined || studio.leftOut.length > 0}
      <div class="flex flex-col gap-3 px-4 pt-3">
        {#if studio.problem !== undefined}<Problem problem={studio.problem} ongo={studio.goToProblem} />{/if}
        {#if studio.leftOut.length > 0}<LeftOut lines={studio.leftOut} />{/if}
      </div>
    {/if}
    <Transport status={studio.status} hasEdits={studio.hasEdits} bar={sounding.bar} beat={sounding.beat} onact={studio.act} />
  </footer>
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

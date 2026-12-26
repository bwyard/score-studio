<script lang="ts">
  import type { Studio } from '../../studio.svelte.js'
  import type { Layout } from '../../layout.svelte.js'
  import PanelTabs from '../glyphs/PanelTabs.svelte'
  import GuidePanel from './GuidePanel.svelte'
  import Tracks from './Tracks.svelte'

  type Props = { studio: Studio; layout: Layout }

  const { studio, layout }: Props = $props()

  const { guide, sounding } = $derived(studio)
  const shown = $derived(guide.isOpen ? 'guide' : 'steps')
  const hasSteps = $derived(layout.isSingle ? shown === 'steps' : layout.hasSteps)
  /** The guide needs more room than the steps. */
  const height = $derived(guide.isOpen ? 'h-[55dvh]' : 'h-[34dvh]')

  const pick = (id: string): void => { if (id === 'guide') guide.open(); else guide.leave() }
</script>

<div class={['flex min-h-0 min-w-0 flex-col', layout.isNarrow && ['border-t border-border', height]]}>
  {#if layout.isSingle}<PanelTabs tabs={[['steps', 'Steps'], ['guide', 'Guide']]} {shown} onpick={pick} />{/if}
  <div id="panel" class="flex min-h-0 flex-1 flex-col" {...(layout.isSingle ? { role: 'tabpanel', 'aria-label': shown === 'guide' ? 'Guide' : 'Steps' } : {})}>
    {#if hasSteps}
      <div class={['grid min-h-0', guide.isOpen ? 'border-b border-border' : 'flex-1', guide.isOpen && sounding.bar && 'h-[45%] shrink-0']}>
        {#if sounding.bar === undefined}
          <p class="px-4 py-3 text-sm text-muted-foreground">Press Play, and every track shows here what it plays.</p>
        {:else}
          <Tracks
            bar={sounding.bar}
            beat={sounding.beat}
            lit={sounding.lit}
            held={sounding.held}
            switches={studio.switches}
            onflip={studio.flip}
            onpick={studio.pick}
          />
        {/if}
      </div>
    {/if}
    {#if guide.isOpen}<GuidePanel {guide} hasTab={layout.isSingle} />{/if}
  </div>
</div>

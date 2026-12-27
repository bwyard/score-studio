<script lang="ts">
  import { Toggle, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../index.js'

  type Props = { onclick: () => void }

  const { onclick }: Props = $props()
</script>

<main>
  <TooltipProvider delayDuration={0}>
    <Tooltip>
      <TooltipTrigger>
        {#snippet child({ props })}
          <Toggle {...props} pressed={false} aria-label="Mute kick" {onclick}>M</Toggle>
        {/snippet}
      </TooltipTrigger>
      <TooltipContent>Mute: silence this track</TooltipContent>
    </Tooltip>
  </TooltipProvider>
</main>

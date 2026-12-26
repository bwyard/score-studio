<script lang="ts">
  import { titleOf } from '@score/studio'
  import { Panel } from '@score/ui'
  import type { Example } from '../../examples.js'

  type Props = { examples: ReadonlyArray<Example>; onpick: (name: string) => void; onclose: () => void }

  const { examples, onpick, onclose }: Props = $props()
</script>

<Panel title="Examples" description="Each opens as a song without a file, so you can change it as you like." {onclose}>
  <ul class="-mx-3 flex flex-col">
    {#each examples as { name, about, ...rest } (name)}
      <li>
        <button
          type="button"
          onclick={() => { onpick(name) }}
          class="flex w-full flex-col gap-0.5 rounded-md px-3 py-2 text-left outline-2 -outline-offset-2 outline-transparent hover:bg-muted focus-visible:outline-ring"
        >
          <span>{titleOf({ name, ...rest })}</span>
          <span class="text-xs text-muted-foreground">{about}</span>
        </button>
      </li>
    {/each}
  </ul>
</Panel>

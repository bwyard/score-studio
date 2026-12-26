<script lang="ts">
  import { keysOf, SHORTCUTS } from '@score/studio'
  import { Keys, Panel } from '@score/ui'

  type Props = { isMac: boolean; onclose: () => void }

  const { isMac, onclose }: Props = $props()

  const main = $derived(isMac ? 'Cmd' : 'Ctrl')
  /** These come with the editor. */
  const inEditor = $derived([
    { about: 'Leave the editor', keys: ['Tab'] },
    { about: 'Move a line in', keys: [main, ']'] },
    { about: 'Put // in front of a line, or take it away', keys: [main, '/'] },
    { about: 'Find', keys: [main, 'F'] },
    { about: 'Undo', keys: [main, 'Z'] },
  ])
  const all = $derived([...SHORTCUTS.map(({ action, about }) => ({ about, keys: keysOf(action, isMac) })), ...inEditor])
</script>

<Panel title="Keys" description="Those down to F1 work everywhere in the window, the others in the code." {onclose}>
  <dl class="flex flex-col divide-y divide-border">
    {#each all as { about, keys } (about)}
      <div class="flex items-center justify-between gap-4 py-2">
        <dt>{about}</dt>
        <dd><Keys {keys} /></dd>
      </div>
    {/each}
  </dl>
</Panel>

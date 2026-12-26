<script lang="ts">
  import { keysOf, SHORTCUTS } from '@score/studio'
  import { Keys, Panel } from '@score/ui'

  type Props = { isMac: boolean; onclose: () => void }

  const { isMac, onclose }: Props = $props()

  const main = $derived(isMac ? 'Cmd' : 'Ctrl')
  /** These come with the editor. */
  const inEditor = $derived([
    { about: 'Suggest words', ways: [['Ctrl', 'Space']] },
    { about: 'Leave the editor', ways: [['Tab']] },
    { about: 'Move a line in', ways: [[main, ']']] },
    { about: 'Put // in front of a line, or take it away', ways: [[main, '/']] },
    { about: 'Find', ways: [[main, 'F']] },
    { about: 'Undo', ways: [[main, 'Z']] },
  ])
  const all = $derived([...SHORTCUTS.map(({ action, about }) => ({ about, ways: keysOf(action, isMac) })), ...inEditor])
</script>

<Panel title="Keys" description="Those down to F1 work everywhere in the window, the others in the code." {onclose}>
  <p class="text-sm text-muted-foreground">If a key with a dot does something else on your keyboard, use the one below it.</p>
  <dl class="flex flex-col divide-y divide-border">
    {#each all as { about, ways } (about)}
      <div class="flex items-center justify-between gap-4 py-2">
        <dt>{about}</dt>
        <dd class="flex flex-col items-end gap-1">
          {#each ways as keys (keys.join())}<Keys {keys} />{/each}
        </dd>
      </div>
    {/each}
  </dl>
</Panel>

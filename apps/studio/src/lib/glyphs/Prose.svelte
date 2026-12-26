<script lang="ts">
  import { paragraphsOf } from '../../guide/prose.js'

  type Props = { text: string }

  const { text }: Props = $props()
</script>

{#each paragraphsOf(text) as pieces, i (i)}
  <p class="whitespace-pre-line">{#each pieces as { text: piece, isCode }, j (j)}{#if isCode}<code class="text-code-pattern">{piece}</code>{:else}{piece}{/if}{/each}</p>
{/each}

<script lang="ts">
  import { DropdownMenuItem, Keys } from '@score/ui'

  type Props = { label: string; keys?: ReadonlyArray<string>; onpick: () => void }

  const { label, keys = [], onpick }: Props = $props()
</script>

<DropdownMenuItem onSelect={onpick} textValue={label}>
  <span class="flex-1">{label}</span>
  <Keys {keys} />
</DropdownMenuItem>

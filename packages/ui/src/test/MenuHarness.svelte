<script lang="ts">
  import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Keys } from '../index.js'

  type Props = { onpick: (what: string) => void }

  const { onpick }: Props = $props()
</script>

<DropdownMenu>
  <DropdownMenuTrigger>Song</DropdownMenuTrigger>
  <DropdownMenuContent>
    <DropdownMenuItem onSelect={() => { onpick('open') }}>Open <Keys keys={['Ctrl', 'O']} /></DropdownMenuItem>
    <DropdownMenuSeparator />
    <DropdownMenuItem onSelect={() => { onpick('save') }}>Save</DropdownMenuItem>
  </DropdownMenuContent>
</DropdownMenu>

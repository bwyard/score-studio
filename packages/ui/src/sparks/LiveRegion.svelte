<script lang="ts">
  type Props = {
    /** Read out when it changes, after what is being read now. */
    text: string
  }

  const { text }: Props = $props()
</script>

<p data-slot="live-region" role="status" class="sr-only">{text}</p>

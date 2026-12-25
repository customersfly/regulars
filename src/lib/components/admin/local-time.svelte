<script lang="ts">
  import { onMount } from 'svelte';

  /**
   * A moment in the reader's own time zone, the zone named beside it ("Dec 6, 10:19 PM EST"),
   * for the console's records that belong to no restaurant. The server cannot know the
   * reader's zone, so it prints UTC, said as such, and the browser swaps in local time.
   */
  let { date, year = false }: { date: Date; year?: boolean } = $props();

  let local = $state(false);
  onMount(() => {
    local = true;
  });

  let text = $derived(
    new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: year ? 'numeric' : undefined,
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
      timeZone: local ? undefined : 'UTC',
    }).format(date),
  );
</script>

<time datetime={date.toISOString()}>{text}</time>

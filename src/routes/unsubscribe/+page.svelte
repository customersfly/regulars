<script lang="ts">
  import EmailPreference from '#lib/components/guest/email-preference.svelte';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<EmailPreference
  direction="unsubscribe"
  subscribed={data.subscribed}
  done={form?.done ?? false}
  restaurantName={data.restaurantName}
  restaurantSlug={data.restaurantSlug}
  logoKey={data.logoKey}
  accent={data.accent}
/>

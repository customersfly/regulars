<script lang="ts">
  import EmailPreference from '#lib/components/guest/email-preference.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<EmailPreference direction="unsubscribe" {...data} />

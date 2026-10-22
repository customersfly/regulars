<script lang="ts">
  import EmailPreference from '#lib/components/guest/email-preference.svelte';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<EmailPreference direction="resubscribe" {...data} done={form?.done ?? false} />

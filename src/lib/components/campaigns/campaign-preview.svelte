<script lang="ts">
  import type { Preview } from '#lib/server/messages.js';
  import MailIcon from '@lucide/svelte/icons/mail';
  import MessageSquareIcon from '@lucide/svelte/icons/message-square';
  import EmailPreview from './email-preview.svelte';
  import SmsPreview from './sms-preview.svelte';

  /**
   * A one-off campaign's email and text as a guest gets them, rendered on the server by the
   * send's own code. `preview` is the pending read: while a newer one loads, the last stays.
   */
  let {
    preview,
    restaurantName,
    emailClass = 'h-130',
  }: {
    preview: Promise<{ email: Preview['email'] | null; sms: Preview['sms'] }>;
    restaurantName: string;
    emailClass?: string;
  } = $props();

  const shown = $derived(await preview);
</script>

<div class="flex flex-col gap-5">
  {#if shown.email}
    <div class="flex min-w-0 flex-col gap-2">
      <p class="flex items-center gap-1.5 text-caption text-muted-foreground">
        <MailIcon class="size-3.5 shrink-0" aria-hidden="true" />
        <span class="truncate">{shown.email.subject || 'No subject yet'}</span>
      </p>
      <EmailPreview subject={shown.email.subject} html={shown.email.html} class={emailClass} />
    </div>
  {/if}
  {#if shown.sms}
    <div class="flex flex-col gap-2">
      <p class="flex items-center gap-1.5 text-caption text-muted-foreground">
        <MessageSquareIcon class="size-3.5 shrink-0" aria-hidden="true" />
        By text, to guests who agreed to texts
      </p>
      <SmsPreview {restaurantName} body={shown.sms.body} segments={shown.sms.segments} />
    </div>
  {/if}
</div>

<script lang="ts">
  import * as Card from '$lib/components/ui/card';
  import MailIcon from '@lucide/svelte/icons/mail';
  import MessageSquareIcon from '@lucide/svelte/icons/message-square';
  import EmailPreview from '$lib/components/messages/email-preview.svelte';
  import SmsPreview from '$lib/components/messages/sms-preview.svelte';
  import type { PreviewMessage } from '$lib/server/automations';

  interface Stage extends PreviewMessage {
    label: string;
    /** When it goes out, in the guest's terms. */
    when: string;
    /** Why it never reaches anyone, or null when it does. */
    blocked: string | null;
  }

  let { stages, restaurantName }: { stages: Stage[]; restaurantName: string } = $props();
</script>

<Card.Root class="gap-4 [--card-spacing:--spacing(6)]">
  <Card.Header>
    <Card.Title class="text-xl font-bold tracking-tight">What the guest gets</Card.Title>
    <Card.Description class="max-w-[62ch] text-[13px] leading-snug">
      Rendered by the same templates that send the real thing. The name, code and link are
      stand-ins; everything else is exactly what goes out.
    </Card.Description>
  </Card.Header>

  <Card.Content>
    <ol class="flex flex-col divide-y divide-muted">
      {#each stages as stage, i (stage.label)}
        <li class="flex gap-3.5 py-3.5">
          <!-- The ordinal is already the <ol>'s. -->
          <span
            class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-background font-display text-base"
            aria-hidden="true"
          >
            {i + 1}
          </span>

          <details class="group/stage min-w-0 flex-1">
            <summary
              class="flex cursor-pointer list-none flex-col gap-1 rounded-xl focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none [&::-webkit-details-marker]:hidden"
            >
              <span class="text-[15px] font-bold">{stage.label}</span>
              <span class="text-[13px] leading-snug text-muted-foreground">{stage.when}</span>
              <span
                class="text-[13px] font-medium text-primary-ink underline-offset-4 group-hover/stage:underline"
              >
                <span class="group-open/stage:hidden">Preview</span>
                <span class="hidden group-open/stage:inline">Hide preview</span>
              </span>
            </summary>

            <div class="mt-3 flex flex-col gap-4">
              {#if stage.blocked}
                <!-- Rendered but never sent: said rather than hidden. -->
                <p
                  class="rounded-xl border-2 border-dashed border-border px-3.5 py-2.5 text-[13px] leading-snug text-muted-foreground"
                >
                  {stage.blocked}
                </p>
              {/if}

              <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
                <div class="flex min-w-0 flex-col gap-2">
                  <p class="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                    <MailIcon class="size-3.5 shrink-0" aria-hidden="true" />
                    <span class="truncate">{stage.email.subject}</span>
                  </p>
                  <EmailPreview
                    subject={stage.email.subject}
                    html={stage.email.html}
                    class="h-110 rounded-xl border"
                  />
                </div>
                <div class="flex flex-col gap-2">
                  <p class="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                    <MessageSquareIcon class="size-3.5 shrink-0" aria-hidden="true" />
                    By text
                  </p>
                  {#if stage.sms}
                    <SmsPreview
                      {restaurantName}
                      body={stage.sms.body}
                      segments={stage.sms.segments}
                    />
                  {:else}
                    <p
                      class="rounded-xl border-2 border-dashed border-border p-4 text-[13px] leading-snug text-muted-foreground"
                    >
                      Texts are off for this message, so only the email goes out. Switch them on
                      above to see what the text would say.
                    </p>
                  {/if}
                </div>
              </div>
            </div>
          </details>
        </li>
      {/each}
    </ol>
  </Card.Content>
</Card.Root>

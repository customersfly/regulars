<script lang="ts">
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/seo.svelte';
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Card from '$lib/components/ui/card';
  import MailXIcon from '@lucide/svelte/icons/mail-x';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let submitting = $state(false);
  let unsubscribed = $derived(form?.done || data.status === 'already');
</script>

<Seo title="Unsubscribe" description="Manage your CustomersFly email preferences." />

<div class="flex flex-1 flex-col items-center px-4 py-14">
  <div class="w-full max-w-md">
    <Card.Root class="text-center">
      <Card.Header>
        <div
          class="mx-auto mb-2 flex size-12 items-center justify-center rounded-full bg-primary/15 text-primary-ink"
        >
          {#if unsubscribed}
            <CircleCheckIcon class="size-6" />
          {:else}
            <MailXIcon class="size-6" />
          {/if}
        </div>
        {#if data.status === 'not-found'}
          <Card.Title class="text-2xl">Link not recognized</Card.Title>
          <Card.Description class="text-base">
            This unsubscribe link is invalid or has expired.
          </Card.Description>
        {:else if unsubscribed}
          <Card.Title class="text-2xl">You're unsubscribed</Card.Title>
          <Card.Description class="text-base">
            You won't receive any more emails from {data.restaurantName}.
          </Card.Description>
        {:else}
          <Card.Title class="text-2xl">Unsubscribe?</Card.Title>
          <Card.Description class="text-base">
            Stop receiving emails from {data.restaurantName}. You can always sign up again later.
          </Card.Description>
        {/if}
      </Card.Header>
      {#if data.status !== 'not-found'}
        <Card.Content class="flex flex-col gap-5">
          {#if !unsubscribed}
            <form
              method="post"
              use:enhance={() => {
                submitting = true;
                return async ({ update }) => {
                  submitting = false;
                  await update();
                };
              }}
            >
              <Button type="submit" size="lg" class="w-full rounded-full" disabled={submitting}>
                {#if submitting}<Spinner />{/if}
                Unsubscribe from emails
              </Button>
            </form>
          {/if}

          <!-- Texts are stopped by replying STOP, not from here — say so, rather
               than let someone leave assuming this page covered both. -->
          <p class="border-t pt-5 text-sm text-muted-foreground">
            This covers emails. To stop texts, reply
            <strong class="font-semibold text-foreground">STOP</strong> to any message from us.
          </p>
        </Card.Content>
      {/if}
    </Card.Root>

    <p class="mt-6 text-center text-xs text-muted-foreground">
      <a href="/" class="font-medium underline-offset-2 hover:underline">CustomersFly</a>
    </p>
  </div>
</div>

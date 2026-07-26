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
  // Channels opt out independently — this page covers email, STOP covers texts
  // (Twilio enforces that one itself). `form` gives immediate feedback before
  // enhance's update() re-runs the load.
  let emailStopped = $derived(
    data.status === 'already' || (form?.done === true && form.channel === 'email')
  );
  let textsStopped = $derived(
    ('textsStopped' in data && data.textsStopped === true) ||
      (form?.done === true && form.channel === 'texts')
  );

  function submit() {
    submitting = true;
    return async ({ update }: { update: () => Promise<void> }) => {
      submitting = false;
      await update();
    };
  }
</script>

<Seo title="Unsubscribe" description="Manage your CustomersFly message preferences." />

<div class="flex flex-1 flex-col items-center px-4 py-14">
  <div class="w-full max-w-md">
    <Card.Root class="text-center">
      <Card.Header>
        <div
          class="mx-auto mb-2 flex size-12 items-center justify-center rounded-full bg-primary/15 text-primary-ink"
        >
          {#if emailStopped}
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
        {:else if emailStopped}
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
          {#if !emailStopped}
            <form method="post" use:enhance={submit}>
              <Button type="submit" size="lg" class="w-full rounded-full" disabled={submitting}>
                {#if submitting}<Spinner />{/if}
                Unsubscribe from emails
              </Button>
            </form>
          {/if}

          <!-- Texts are a separate opt-out, so say so rather than let someone
               leave assuming this page covered both. -->
          <div class="border-t pt-5 text-sm text-muted-foreground">
            {#if textsStopped}
              <p>
                Texts are stopped too — you won't get any more from {data.restaurantName}.
              </p>
            {:else}
              <p class="mb-3">
                Texts are separate. Reply
                <strong class="font-semibold text-foreground">STOP</strong> to any message from us, or
                stop them here.
              </p>
              <form method="post" use:enhance={submit}>
                <input type="hidden" name="channel" value="texts" />
                <Button
                  type="submit"
                  variant="outline"
                  size="lg"
                  class="w-full rounded-full"
                  disabled={submitting}
                >
                  {#if submitting}<Spinner />{/if}
                  Stop texts as well
                </Button>
              </form>
            {/if}
          </div>
        </Card.Content>
      {/if}
    </Card.Root>

    <p class="mt-6 text-center text-xs text-muted-foreground">
      <a href="/" class="font-medium underline-offset-2 hover:underline">CustomersFly</a>
    </p>
  </div>
</div>

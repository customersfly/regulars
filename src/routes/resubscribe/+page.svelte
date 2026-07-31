<script lang="ts">
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/seo.svelte';
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Card from '$lib/components/ui/card';
  import MailCheckIcon from '@lucide/svelte/icons/mail-check';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let submitting = $state(false);
  let subscribed = $derived(form?.done || data.status === 'already');
</script>

<Seo title="Resubscribe" description="Manage your CustomersFly email preferences." />

<div class="flex flex-1 flex-col items-center px-4 py-14">
  <div class="w-full max-w-md">
    <Card.Root class="text-center">
      <Card.Header>
        <div
          class="mx-auto mb-2 flex size-12 items-center justify-center rounded-full bg-primary/15 text-primary-ink"
        >
          {#if subscribed}
            <CircleCheckIcon class="size-6" />
          {:else}
            <MailCheckIcon class="size-6" />
          {/if}
        </div>
        {#if data.status === 'not-found'}
          <Card.Title class="text-2xl">Link not recognized</Card.Title>
          <Card.Description class="text-base">
            This confirmation link is invalid or has expired.
          </Card.Description>
        {:else if form?.done}
          <Card.Title class="text-2xl">Welcome back!</Card.Title>
          <Card.Description class="text-base">
            You're back on the {data.restaurantName} list — we'll be in touch with what's next.
          </Card.Description>
        {:else if data.status === 'already'}
          <Card.Title class="text-2xl">You're already subscribed</Card.Title>
          <Card.Description class="text-base">
            You're on the {data.restaurantName} list — there's nothing to confirm.
          </Card.Description>
        {:else}
          <Card.Title class="text-2xl">Resubscribe?</Card.Title>
          <Card.Description class="text-base">
            Start receiving emails from {data.restaurantName} again.
          </Card.Description>
        {/if}
      </Card.Header>
      {#if data.status !== 'not-found'}
        <Card.Content class="flex flex-col gap-5">
          {#if !subscribed}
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
                Yes, resubscribe me
              </Button>
            </form>
          {:else}
            <!-- The confirmation only restores the subscription; the welcome
                 offer is the VIP page's job, so point them back at it rather
                 than issuing one from an email link. -->
            <Button
              href="/{data.restaurantSlug}/vip"
              size="lg"
              variant="outline"
              class="rounded-full"
            >
              Back to the VIP page
              <ArrowRightIcon />
            </Button>
          {/if}

          <!-- The same split /unsubscribe spells out, from the other side:
               this page is email only, and texts are governed by STOP. -->
          <p class="border-t pt-5 text-sm text-muted-foreground">
            This covers emails. Texts are managed by replying
            <strong class="font-semibold text-foreground">STOP</strong> or
            <strong class="font-semibold text-foreground">START</strong> to any message from us.
          </p>
        </Card.Content>
      {/if}
    </Card.Root>

    <p class="mt-6 text-center text-xs text-muted-foreground">
      <a href="/" class="font-medium underline-offset-2 hover:underline">CustomersFly</a>
    </p>
  </div>
</div>

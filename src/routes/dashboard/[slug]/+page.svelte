<script lang="ts">
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/seo.svelte';
  import { reveal } from '$lib/actions/reveal';
  import Results from '$lib/components/dashboard/results.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Card from '$lib/components/ui/card';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import KeyRoundIcon from '@lucide/svelte/icons/key-round';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let submitting = $state(false);
  let rotateOpen = $state(false);

  let message = $derived(form && 'message' in form ? form.message : null);
  let credential = $derived(form && 'credential' in form ? form : null);

  function track() {
    submitting = true;
    return async ({
      result,
      update
    }: {
      result: { type: string };
      update: (opts?: { reset?: boolean }) => Promise<void>;
    }) => {
      submitting = false;
      // Deliberately never closes the dialog: the new password is shown once,
      // inside it, and an auto-close would lose it. The owner dismisses it once
      // they have written it down — same as the admin dialog.
      await update({ reset: result.type === 'success' });
    };
  }
</script>

<Seo title="Your results" description="How your VIP club is performing." noindex />

<div class="mx-auto w-full max-w-5xl px-4 py-10 sm:py-14">
  <div use:reveal class="flex flex-col gap-2">
    <div class="flex flex-wrap items-center gap-3">
      <h1 class="font-display text-3xl font-semibold tracking-tight">{data.restaurantName}</h1>
      <Badge variant="secondary" class="rounded-full">Your results</Badge>
      {#if data.paused}
        <Badge variant="destructive" class="rounded-full">Campaign paused</Badge>
      {/if}
    </div>
    <p class="text-sm text-muted-foreground">
      {#if data.paused}
        Automated messages are paused. Your signup page is still live and still collecting VIPs.
      {:else}
        Your VIP club, from signup to return visit.
      {/if}
    </p>
  </div>

  <Results stats={data.stats} />

  <div use:reveal class="mt-6">
    <Card.Root class="gap-2">
      <Card.Header>
        <Card.Title class="text-base">Signup QR code</Card.Title>
        <Card.Description>
          Guests scan this to join your VIP club. It points at your signup page and never changes,
          so a code printed today keeps working — put it on the table, the counter, the window, a
          post.
        </Card.Description>
      </Card.Header>
      <Card.Content class="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
        <!-- White backing, whatever the theme: the code is pinned dark-on-white
             and many scanners reject an inverted one. -->
        <div class="w-32 shrink-0 rounded-md bg-white p-3 [&_svg]:size-full">
          {@html data.qrSvg}
        </div>
        <div class="flex flex-col items-start gap-3">
          <p class="font-mono text-xs break-all text-muted-foreground">{data.signupUrl}</p>
          <Button href="/dashboard/{data.slug}/qr" download variant="outline" size="sm">
            <DownloadIcon />
            Download PNG
          </Button>
          <p class="text-xs text-muted-foreground">
            A large, print-ready image. Need a vector file for a sign printer? Ask us.
          </p>
        </div>
      </Card.Content>
    </Card.Root>
  </div>

  <div use:reveal class="mt-6">
    <Card.Root class="gap-2">
      <Card.Header>
        <Card.Title class="text-base">Staff login</Card.Title>
        <Card.Description>
          The shared login your team uses to redeem offers. One per restaurant, meant to stay
          signed in on the device at the counter.
        </Card.Description>
      </Card.Header>
      <Card.Content class="flex flex-col gap-4">
        <div>
          <p class="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Sign-in name
          </p>
          <p class="font-mono text-sm">{data.staff.email}</p>
          <p class="mt-1 text-xs text-muted-foreground">
            It's a name to type, not an inbox — nothing is delivered there.
          </p>
        </div>

        <AlertDialog.Root bind:open={rotateOpen}>
          <AlertDialog.Trigger>
            {#snippet child({ props })}
              <Button {...props} variant="outline" size="sm" class="w-fit">
                <KeyRoundIcon />
                {data.staff.exists ? 'Set a new password' : 'Create the staff login'}
              </Button>
            {/snippet}
          </AlertDialog.Trigger>
          <AlertDialog.Content>
            <AlertDialog.Header>
              <AlertDialog.Title>
                {data.staff.exists ? 'Set a new staff password?' : 'Create the staff login?'}
              </AlertDialog.Title>
              <AlertDialog.Description>
                {#if data.staff.exists}
                  A new password is generated and shown once here. Everyone signed in with the old
                  one is signed out, including the device at the counter — best done between
                  shifts.
                {:else}
                  Your team signs in as {data.staff.email} with a generated password, shown once
                  here.
                {/if}
              </AlertDialog.Description>
            </AlertDialog.Header>

            {#if message}
              <Alert.Root variant="destructive">
                <CircleAlertIcon />
                <Alert.Description>{message}</Alert.Description>
              </Alert.Root>
            {:else if credential}
              <Alert.Root>
                <CircleCheckIcon />
                <Alert.Description>
                  Password {credential.rotated ? 'changed' : 'created'}. Write it down — this is the
                  only time it's shown.
                  <span class="mt-1 block font-mono text-base font-bold tracking-[0.1em]">
                    {credential.password}
                  </span>
                </Alert.Description>
              </Alert.Root>
            {/if}

            <AlertDialog.Footer>
              <AlertDialog.Cancel>{credential ? 'Done' : 'Cancel'}</AlertDialog.Cancel>
              <form method="post" action="?/rotateStaff" use:enhance={track}>
                <Button type="submit" disabled={submitting}>
                  {#if submitting}<Spinner />{/if}
                  {credential
                    ? 'Generate another'
                    : data.staff.exists
                      ? 'Set a new password'
                      : 'Create it'}
                </Button>
              </form>
            </AlertDialog.Footer>
          </AlertDialog.Content>
        </AlertDialog.Root>
      </Card.Content>
    </Card.Root>
  </div>
</div>

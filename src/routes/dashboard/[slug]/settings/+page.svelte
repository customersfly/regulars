<script lang="ts">
  import { untrack } from 'svelte';
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/seo.svelte';
  import { reveal } from '$lib/actions/reveal';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Card from '$lib/components/ui/card';
  import * as Field from '$lib/components/ui/field';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import { monogramLetter } from '$lib/monogram';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let uploading = $state(false);
  let removing = $state(false);
  let removeOpen = $state(false);
  let savingOrdering = $state(false);
  // Seeded once, then owned by the form, so a failed save keeps what was
  // typed. untrack states that intent rather than leaving it inferred.
  let orderingUrl = $state(untrack(() => data.orderingUrl));

  let message = $derived(form && 'message' in form ? form.message : null);
  let saved = $derived(
    form && 'uploaded' in form ? 'Logo updated.' : form && 'removed' in form ? 'Logo removed.' : null
  );
  // Its own slot, like the admin page's removeMessage: an ordering-site
  // failure rendered inside the logo card would read as a failed upload.
  let orderingMessage = $derived(form && 'orderingMessage' in form ? form.orderingMessage : null);
  let orderingSaved = $derived(Boolean(form && 'orderingSaved' in form));

  /**
   * The remove confirmation is closed from here, as the request goes out:
   * `AlertDialog.Action` only dismisses the dialog while it *is* the button,
   * and given `type="submit"` inside the form it becomes the form's submitter
   * and that behaviour goes with it (see the automation page's `announce`).
   */
  function track(which: 'upload' | 'remove') {
    if (which === 'upload') uploading = true;
    else {
      removing = true;
      removeOpen = false;
    }
    return async ({
      result,
      update
    }: {
      result: { type: string };
      update: (opts?: { reset?: boolean }) => Promise<void>;
    }) => {
      uploading = false;
      removing = false;
      await update({ reset: result.type === 'success' });
    };
  }
</script>

<Seo title="Settings" description="Your restaurant's ordering site and branding." noindex />

<div class="mx-auto w-full max-w-5xl px-4 py-10 sm:py-14">
  <div use:reveal class="flex flex-col gap-2">
    <div class="flex flex-wrap items-center gap-3">
      <h1 class="font-display text-3xl font-semibold tracking-tight">{data.restaurantName}</h1>
      <Badge variant="secondary" class="rounded-full">Settings</Badge>
    </div>
    <p class="text-sm text-muted-foreground">How your restaurant looks to your guests.</p>
  </div>

  <div use:reveal class="mt-8 max-w-2xl">
    <Card.Root>
      <Card.Header>
        <Card.Title>Ordering site</Card.Title>
        <Card.Description>
          Where guests order online — every offer link in your messages sends them here.
        </Card.Description>
      </Card.Header>
      <Card.Content class="flex flex-col gap-6">
        {#if orderingMessage}
          <Alert.Root variant="destructive">
            <CircleAlertIcon />
            <Alert.Description>{orderingMessage}</Alert.Description>
          </Alert.Root>
        {:else if orderingSaved}
          <Alert.Root>
            <CircleCheckIcon />
            <Alert.Description>Ordering site updated.</Alert.Description>
          </Alert.Root>
        {/if}

        <form
          method="post"
          action="?/saveOrderingUrl"
          use:enhance={() => {
            savingOrdering = true;
            return async ({ update }: { update: (opts?: { reset?: boolean }) => Promise<void> }) => {
              savingOrdering = false;
              await update({ reset: false });
            };
          }}
          class="flex flex-col gap-4"
        >
          <Field.Field>
            <Field.FieldLabel for="orderingUrl">Ordering site link</Field.FieldLabel>
            <Input
              id="orderingUrl"
              name="orderingUrl"
              type="url"
              bind:value={orderingUrl}
              required
            />
            <Field.FieldDescription>
              A full address, like https://order.yourrestaurant.com.
            </Field.FieldDescription>
          </Field.Field>
          <div class="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={savingOrdering}>
              {#if savingOrdering}<Spinner />{/if}
              Save ordering site
            </Button>
          </div>
        </form>
      </Card.Content>
    </Card.Root>
  </div>

  <div use:reveal class="mt-8 max-w-2xl">
    <Card.Root>
      <Card.Header>
        <Card.Title>Logo</Card.Title>
        <Card.Description>
          Shown at the top of your signup page and of every email your guests receive — the
          welcome gift, reminders, birthday treats and anything you send them. Without one, guests
          see your restaurant's initial instead.
        </Card.Description>
      </Card.Header>
      <Card.Content class="flex flex-col gap-6">
        {#if message}
          <Alert.Root variant="destructive">
            <CircleAlertIcon />
            <Alert.Description>{message}</Alert.Description>
          </Alert.Root>
        {:else if saved}
          <Alert.Root>
            <CircleCheckIcon />
            <Alert.Description>{saved}</Alert.Description>
          </Alert.Root>
        {/if}

        <div class="flex items-center gap-4">
          {#if data.logoKey}
            <img
              src="/logos/{data.logoKey}"
              alt="{data.restaurantName} logo"
              class="size-16 rounded-full object-cover ring-1 ring-border"
            />
          {:else}
            <div
              class="flex size-16 items-center justify-center rounded-full bg-primary/15 font-display text-2xl font-bold text-primary-ink"
              aria-hidden="true"
            >
              {monogramLetter(data.restaurantName)}
            </div>
          {/if}
          <div class="text-sm text-muted-foreground">
            {#if data.logoKey}
              This is your current logo.
            {:else}
              No logo yet — your guests see this initial instead, on the signup page and in
              every email.
            {/if}
          </div>
        </div>

        <form
          method="post"
          action="?/uploadLogo"
          enctype="multipart/form-data"
          use:enhance={() => track('upload')}
          class="flex flex-col gap-4"
        >
          <Field.Field>
            <Field.FieldLabel for="logo">{data.logoKey ? 'Replace the logo' : 'Upload a logo'}</Field.FieldLabel>
            <Input id="logo" name="logo" type="file" accept={data.logoAccept} required />
            <Field.FieldDescription>
              PNG, JPEG or WebP, up to 2 MB. A square mark or a wide wordmark both work — it is
              shown at a fixed height, never cropped.
            </Field.FieldDescription>
          </Field.Field>
          <div class="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={uploading || removing}>
              {#if uploading}<Spinner />{/if}
              {data.logoKey ? 'Replace logo' : 'Upload logo'}
            </Button>
          </div>
        </form>

        {#if data.logoKey}
          <!-- Removing deletes the file; it cannot be undone from here, so it
               asks first. The form lives inside the dialog's content: that is
               portalled to the end of the document, so a button in there is
               in no form that wraps the dialog. -->
          <AlertDialog.Root bind:open={removeOpen}>
            <AlertDialog.Trigger>
              {#snippet child({ props })}
                <Button {...props} variant="outline" class="w-fit" disabled={uploading || removing}>
                  {#if removing}<Spinner />{/if}
                  Remove logo
                </Button>
              {/snippet}
            </AlertDialog.Trigger>
            <AlertDialog.Content>
              <AlertDialog.Header>
                <AlertDialog.Title>Remove the logo?</AlertDialog.Title>
                <AlertDialog.Description>
                  The file is deleted and there is no undo — bringing it back means uploading it
                  again. Your signup page and new emails show your restaurant's initial instead,
                  and emails already sent show a blank where the logo was.
                </AlertDialog.Description>
              </AlertDialog.Header>
              <AlertDialog.Footer>
                <AlertDialog.Cancel>Keep it</AlertDialog.Cancel>
                <form method="post" action="?/removeLogo" use:enhance={() => track('remove')}>
                  <AlertDialog.Action type="submit" variant="destructive">Remove logo</AlertDialog.Action>
                </form>
              </AlertDialog.Footer>
            </AlertDialog.Content>
          </AlertDialog.Root>
        {/if}
      </Card.Content>
    </Card.Root>
  </div>
</div>

<script lang="ts">
  import { untrack } from 'svelte';
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/seo.svelte';
  import { reveal } from '$lib/actions/reveal';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Card from '$lib/components/ui/card';
  import * as Field from '$lib/components/ui/field';
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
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
   * The host of the saved ordering site, for the chip beside the field.
   *
   * Reads the *saved* value rather than what is being typed: the chip is a
   * statement about where guests are being sent right now, and following it
   * from a half-typed address would flicker through hosts nobody chose. An
   * unparseable value shows nothing rather than guessing.
   */
  let orderingHost = $derived.by(() => {
    try {
      return new URL(data.orderingUrl).host;
    } catch {
      return null;
    }
  });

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

<div class="mx-auto flex w-full max-w-5xl flex-col gap-10 px-4 pt-8 pb-14 sm:pb-20">
  <section use:reveal class="flex flex-col gap-4">
    <div>
      <h2 class="font-display text-xl font-semibold tracking-tight">Ordering site</h2>
      <p class="mt-1 max-w-prose text-sm leading-relaxed text-muted-foreground">
        Where guests order online. Every offer link in every message — welcome gifts, reminders,
        birthday treats, one-time campaigns — sends them here.
      </p>
    </div>

    <!-- The same two-column grid as the section below, with only the first
         column filled: it is what makes this card and the logo card line up
         on both edges instead of ending at two arbitrary widths. -->
    <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_19rem]">
      <Card.Root>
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

          <!-- What a guest's tracked link actually resolves to, drawn as the
               hop it is. The field below is one end of that arrow, and saying
               so is cheaper than the sentence that used to try to. -->
          {#if orderingHost}
            <div class="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span class="rounded-md bg-muted px-2 py-1 font-mono">/go/&hellip;</span>
              <ArrowUpRightIcon class="size-3.5" />
              <span class="rounded-md bg-primary/15 px-2 py-1 font-mono text-primary-ink">
                {orderingHost}
              </span>
              <a
                href={data.orderingUrl}
                target="_blank"
                rel="noreferrer"
                class="flex items-center gap-1 underline-offset-2 hover:text-foreground hover:underline"
              >
                Open
                <ExternalLinkIcon class="size-3" />
              </a>
            </div>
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
              <Button type="submit" disabled={savingOrdering} class="rounded-full">
                {#if savingOrdering}<Spinner />{/if}
                Save ordering site
              </Button>
            </div>
          </form>
        </Card.Content>
      </Card.Root>
    </div>
  </section>

  <section use:reveal class="flex flex-col gap-4">
    <div>
      <h2 class="font-display text-xl font-semibold tracking-tight">Your mark</h2>
      <p class="mt-1 max-w-prose text-sm leading-relaxed text-muted-foreground">
        The logo at the top of your signup page and of every email your guests receive. Without
        one, guests see your restaurant's initial instead — and it is the same initial in both
        places.
      </p>
    </div>

    <!--
      The fields, and what they change, side by side. A logo is the one setting
      on this page whose effect is entirely visual, and it used to be changed
      through a file picker with nothing on screen but the current file: the
      only way to find out what an upload looked like on a signup page was to
      go and load the signup page.
    -->
    <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_19rem] lg:items-start">
      <Card.Root>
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

          <form
            method="post"
            action="?/uploadLogo"
            enctype="multipart/form-data"
            use:enhance={() => track('upload')}
            class="flex flex-col gap-4"
          >
            <Field.Field>
              <Field.FieldLabel for="logo">
                {data.logoKey ? 'Replace the logo' : 'Upload a logo'}
              </Field.FieldLabel>
              <Input id="logo" name="logo" type="file" accept={data.logoAccept} required />
              <Field.FieldDescription>
                PNG, JPEG or WebP, up to 2 MB. A square mark or a wide wordmark both work — it is
                shown at a fixed height, never cropped.
              </Field.FieldDescription>
            </Field.Field>
            <div class="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={uploading || removing} class="rounded-full">
                {#if uploading}<Spinner />{/if}
                {data.logoKey ? 'Replace logo' : 'Upload logo'}
              </Button>

              {#if data.logoKey}
                <!-- Removing deletes the file; it cannot be undone from here, so it
                     asks first. The form lives inside the dialog's content: that is
                     portalled to the end of the document, so a button in there is
                     in no form that wraps the dialog. -->
                <AlertDialog.Root bind:open={removeOpen}>
                  <AlertDialog.Trigger>
                    {#snippet child({ props })}
                      <Button
                        {...props}
                        variant="ghost"
                        class="rounded-full text-muted-foreground hover:text-destructive"
                        disabled={uploading || removing}
                      >
                        {#if removing}<Spinner />{/if}
                        Remove logo
                      </Button>
                    {/snippet}
                  </AlertDialog.Trigger>
                  <AlertDialog.Content>
                    <AlertDialog.Header>
                      <AlertDialog.Title>Remove the logo?</AlertDialog.Title>
                      <AlertDialog.Description>
                        The file is deleted and there is no undo — bringing it back means uploading
                        it again. Your signup page and new emails show your restaurant's initial
                        instead, and emails already sent show a blank where the logo was.
                      </AlertDialog.Description>
                    </AlertDialog.Header>
                    <AlertDialog.Footer>
                      <AlertDialog.Cancel>Keep it</AlertDialog.Cancel>
                      <form method="post" action="?/removeLogo" use:enhance={() => track('remove')}>
                        <AlertDialog.Action type="submit" variant="destructive">
                          Remove logo
                        </AlertDialog.Action>
                      </form>
                    </AlertDialog.Footer>
                  </AlertDialog.Content>
                </AlertDialog.Root>
              {/if}
            </div>
          </form>
        </Card.Content>
      </Card.Root>

      <!--
        The mark as its two audiences meet it. Both panels render the *same*
        `BrandMark` the signup page renders, from the same `logoKey`, so this
        cannot show a logo the guest will not get; the email panel is pinned to
        the shell's own cream canvas, so a logo that disappears against it
        disappears in the inbox too. The monogram fallback is drawn in the
        app's tokens rather than the shell's, so treat the *letter* as the
        promise there and not the exact tint. The link underneath is the real
        page, which is the only check that proves any of it.
      -->
      <aside class="flex flex-col gap-3 rounded-2xl bg-card p-4 ring-1 ring-foreground/10">
        <p class="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
          Where it appears
        </p>

        <div class="flex flex-col items-center gap-2 rounded-xl bg-background p-5 text-center">
          <BrandMark
            name={data.restaurantName}
            logoKey={data.logoKey}
            class="size-14 text-xl ring-offset-2"
          />
          <p class="mt-1 font-display text-sm font-semibold tracking-tight">
            {data.restaurantName}
          </p>
          <p class="text-[0.7rem] text-muted-foreground">Your signup page</p>
        </div>

        <!-- The email shell's own colours, hand-copied from `PALETTE` in
             `email/templates/layout.ts` — a component cannot import from
             `$lib/server`, and the shell itself hand-copies them from the app's
             oklch tokens for the same reason mail clients give: no variables.
             Pinned rather than themed, because an inbox is not in dark mode
             just because this dashboard is. -->
        <div class="flex flex-col gap-2 rounded-xl p-5 text-center" style="background-color: #fcf8f3">
          <div class="flex items-center justify-center">
            <BrandMark
              name={data.restaurantName}
              logoKey={data.logoKey}
              class="size-10 text-base ring-offset-0"
            />
          </div>
          <div class="flex flex-col items-center gap-1.5" aria-hidden="true">
            <span class="h-1.5 w-24 rounded-full bg-[#e5ded3]"></span>
            <span class="h-1.5 w-32 rounded-full bg-[#e5ded3]"></span>
            <span class="h-1.5 w-20 rounded-full bg-[#e5ded3]"></span>
          </div>
          <p class="text-[0.7rem] text-[#726158]">Every guest email</p>
        </div>

        <Button
          href="/{data.slug}/vip"
          target="_blank"
          rel="noreferrer"
          variant="outline"
          size="sm"
          class="rounded-full"
        >
          See the real signup page
          <ExternalLinkIcon />
        </Button>
      </aside>
    </div>
  </section>
</div>

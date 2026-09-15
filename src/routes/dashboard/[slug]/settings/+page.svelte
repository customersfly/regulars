<script lang="ts">
  import { REDEMPTION_LABELS, parseRedemption } from '$lib/redemption';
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
  import CornerUpLeftIcon from '@lucide/svelte/icons/corner-up-left';
  import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
  import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  /**
   * What `enhance` hands its callback, for the two forms below that need the
   * result as well as `update` — they echo the server's stored value back into
   * the box, since both actions normalise what was typed.
   */
  type EnhanceResult = {
    result: { type: string };
    update: (opts?: { reset?: boolean }) => Promise<void>;
  };

  let uploading = $state(false);
  let removing = $state(false);
  let removeOpen = $state(false);
  let savingOrdering = $state(false);
  let savingContact = $state(false);
  // Seeded once, then owned by the form, so a failed save keeps what was
  // typed. untrack states that intent rather than leaving it inferred.
  let orderingUrl = $state(untrack(() => data.orderingUrl));
  let contactEmail = $state(untrack(() => data.contactEmail));

  let message = $derived(form && 'message' in form ? form.message : null);
  let saved = $derived(
    form && 'uploaded' in form
      ? 'Logo updated.'
      : form && 'removed' in form
        ? 'Logo removed.'
        : null
  );
  // Its own slot, like the admin page's removeMessage: an ordering-site
  // failure rendered inside the logo card would read as a failed upload.
  let orderingMessage = $derived(form && 'orderingMessage' in form ? form.orderingMessage : null);
  let orderingSaved = $derived(Boolean(form && 'orderingSaved' in form));
  let contactMessage = $derived(form && 'contactMessage' in form ? form.contactMessage : null);
  let contactSaved = $derived(form && 'contactSaved' in form ? form : null);

  /**
   * Whether replies currently reach anybody, read from the **saved** value.
   *
   * Not from the box: the warning is a statement about what is happening to
   * guests right now, and following the keystrokes would clear it the moment
   * an owner starts typing an address they have not saved yet.
   */
  let repliesLand = $derived(data.contactEmail !== '');

  /**
   * The mode is the column's raw string; an unknown value reads as online,
   * the same strict fallback the server's setup check makes.
   */
  let inStoreOnly = $derived(data.redemption === 'in-store');
  // The admin form's own labels, so one vocabulary names the mode everywhere.
  let redemptionLabel = $derived(
    REDEMPTION_LABELS[parseRedemption(data.redemption) ?? 'online'].toLowerCase()
  );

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
  <!-- The ids are what the admin console's setup checklist links to
       (decisions.md §54); renaming one sends that link to the page top. -->
  <section id="ordering-site" use:reveal class="flex scroll-mt-24 flex-col gap-4">
    <div>
      <h2 class="font-display text-xl font-semibold tracking-tight">
        {inStoreOnly ? 'Offer links' : 'Ordering site'}
      </h2>
      <p class="mt-1 max-w-prose text-sm leading-relaxed text-muted-foreground">
        {#if data.redemption === 'online'}
          Where guests order online. Every offer link in every message — welcome gifts, reminders,
          birthday treats, one-time campaigns — sends them here, unless the offer carries a link of
          its own (set on the offer, from Campaigns).
        {:else if inStoreOnly}
          Every offer link in every message opens a page where the guest taps
          <span class="font-medium text-foreground">Redeem in store</span> in front of your staff. No
          ordering site is needed.
        {:else}
          Every offer link in every message opens a page with two doors: order online, or redeem in
          store in front of your staff. The online door sends guests here.
        {/if}
      </p>
      <!-- Stated, not offered: the mode changes what every link already in
           guests' inboxes does, so it is ours to set (§50). -->
      <p class="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span class="rounded-md bg-muted px-2 py-1">
          Guests redeem: <span class="font-medium text-foreground">{redemptionLabel}</span>
        </span>
        <span
          >Set by CustomersFly — <a
            href="/contact"
            class="underline underline-offset-2 hover:text-foreground">ask us</a
          > to change it.</span
        >
      </p>
    </div>

    <!-- The same two-column grid as the section below, with only the first
         column filled: it is what makes this card and the logo card line up
         on both edges instead of ending at two arbitrary widths. -->
    <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_19rem]" class:hidden={inStoreOnly}>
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
              return async ({ result, update }: EnhanceResult) => {
                savingOrdering = false;
                await update({ reset: false });
                // `update` has just re-run the load, so `data` now holds what
                // was actually stored — which is not always what was typed.
                if (result.type === 'success') orderingUrl = data.orderingUrl;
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

  <!--
    Between the ordering site and the mark on purpose: those two are where a
    guest is *sent* and what they *see*, and this is the third thing an owner
    is on the hook for — where a guest who writes back ends up.
  -->
  <section id="guest-replies" use:reveal class="flex scroll-mt-24 flex-col gap-4">
    <div>
      <h2 class="font-display text-xl font-semibold tracking-tight">Guest replies</h2>
      <p class="mt-1 max-w-prose text-sm leading-relaxed text-muted-foreground">
        Every email your guests get is sent under your restaurant's name, from our sending address.
        That address does not receive mail — this is where a guest's reply is delivered instead.
      </p>
    </div>

    <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_19rem]">
      <Card.Root>
        <Card.Content class="flex flex-col gap-6">
          {#if contactMessage}
            <Alert.Root variant="destructive">
              <CircleAlertIcon />
              <Alert.Description>{contactMessage}</Alert.Description>
            </Alert.Root>
          {:else if contactSaved}
            <Alert.Root>
              <CircleCheckIcon />
              <Alert.Description>
                {#if contactSaved.cleared}
                  Reply address removed. Guests who reply now reach nobody.
                {:else}
                  Replies now go to {data.contactEmail}.
                {/if}
              </Alert.Description>
            </Alert.Root>
          {/if}

          <!--
            The header a guest actually sees, and where their reply goes,
            drawn as the two lines they are. An owner asked to fill in a
            "contact email" cannot tell from the words alone that our From
            address is a dead end; shown side by side, it needs no explaining.
          -->
          <div class="flex flex-col gap-3 rounded-xl border bg-muted/30 p-4 text-xs">
            <div class="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span class="w-14 shrink-0 text-muted-foreground">From</span>
              <span class="font-mono break-all">
                {data.restaurantName} &lt;{data.sendingAddress}&gt;
              </span>
            </div>
            <div class="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span class="w-14 shrink-0 text-muted-foreground">Reply to</span>
              {#if repliesLand}
                <span
                  class="rounded-md bg-primary/15 px-2 py-1 font-mono break-all text-primary-ink"
                >
                  {data.contactEmail}
                </span>
              {:else}
                <span class="flex items-center gap-1.5 font-medium text-destructive">
                  <TriangleAlertIcon class="size-3.5 shrink-0" />
                  Nobody — replies are lost
                </span>
              {/if}
            </div>
          </div>

          <form
            method="post"
            action="?/saveContactEmail"
            use:enhance={() => {
              savingContact = true;
              return async ({ result, update }: EnhanceResult) => {
                savingContact = false;
                await update({ reset: false });
                // See `orderingUrl` above — and here it bites harder, because
                // `saveContactEmail` lower-cases as well as trims. Without
                // this the field kept "Hello@Bella.TEST" while the chip and
                // the confirmation beside it both read "hello@bella.test".
                if (result.type === 'success') contactEmail = data.contactEmail;
              };
            }}
            class="flex flex-col gap-4"
          >
            <Field.Field>
              <Field.FieldLabel for="contactEmail">Reply-to address</Field.FieldLabel>
              <Input
                id="contactEmail"
                name="contactEmail"
                type="email"
                bind:value={contactEmail}
                placeholder="hello@yourrestaurant.com"
              />
              <Field.FieldDescription>
                An inbox someone actually reads — a guest replying to an offer is a guest with a
                question. Leave it empty and replies go nowhere.
              </Field.FieldDescription>
            </Field.Field>
            <div class="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={savingContact} class="rounded-full">
                {#if savingContact}<Spinner />{/if}
                Save reply address
              </Button>
            </div>
          </form>
        </Card.Content>
      </Card.Root>

      <!-- The consequence, stated once and only while it applies. Not an
           `Alert` inside the card: this is the standing state of things, not
           the outcome of the save the owner just made. -->
      {#if !repliesLand}
        <aside
          class="flex flex-col gap-2 rounded-2xl border border-destructive/30 bg-destructive/10 p-4"
        >
          <p class="flex items-center gap-2 text-sm font-medium text-destructive">
            <CornerUpLeftIcon class="size-4 shrink-0" />
            Nothing catches a reply
          </p>
          <p class="text-xs leading-relaxed text-muted-foreground">
            A guest who hits reply on their welcome offer — to ask about a table, an allergy, or the
            offer itself — is writing to an address nobody reads. Their message is not bounced back
            to them either, so they are left waiting on an answer that will never come.
          </p>
        </aside>
      {:else}
        <!-- Deliberately not a second rendering of the header above it: what
             this adds is *scope* — which messages carry the address, and that
             it is email's answer and not a text's. -->
        <aside class="flex flex-col gap-2 rounded-2xl bg-card p-4 ring-1 ring-foreground/10">
          <p class="flex items-center gap-2 text-sm font-medium">
            <CornerUpLeftIcon class="size-4 shrink-0 text-primary-ink" />
            Which emails carry it
          </p>
          <p class="text-xs leading-relaxed text-muted-foreground">
            All of them — welcome offers, reminders, birthday treats, review requests and your
            one-time campaigns. A guest hitting reply on any of them writes to you.
          </p>
          <p class="text-xs leading-relaxed text-muted-foreground">
            Texts are a separate channel: they go out from a number we share across restaurants, so
            this address is your answer for email only.
          </p>
        </aside>
      {/if}
    </div>
  </section>

  <!--
    The ink the guest pages are printed in. Radio swatches, not a colour picker:
    each ink is measured to hold AA as small text on the guest cream
    (`$lib/guest-accent`), and a free colour could not promise that. The preview
    beside them is the guest's own ticket letterhead in the chosen ink, so an
    owner is choosing what a guest will see rather than a dot.
  -->
  <section id="guest-ink" use:reveal class="flex scroll-mt-24 flex-col gap-4">
    <div>
      <h2 class="font-display text-xl font-semibold tracking-tight">Your ink</h2>
      <p class="mt-1 max-w-prose text-sm leading-relaxed text-muted-foreground">
        The colour your signup page and your guests' gift tickets are printed in — your name, your
        initial and the gifts themselves. The paper stays cream; emails are not recoloured.
      </p>
    </div>

    <Card.Root>
      <Card.Content>
        <form
          method="post"
          action="?/saveAccent"
          use:enhance
          class="flex flex-col gap-5"
        >
          {#if form && 'accentMessage' in form}
            <Alert.Root variant="destructive">
              <CircleAlertIcon />
              <Alert.Description>{form.accentMessage}</Alert.Description>
            </Alert.Root>
          {:else if form && 'accentSaved' in form}
            <Alert.Root>
              <CircleCheckIcon />
              <Alert.Description>Saved — your guest pages use it from now on.</Alert.Description>
            </Alert.Root>
          {/if}

          <fieldset class="flex flex-col gap-3">
            <legend class="sr-only">Guest page ink</legend>
            <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {#each data.accents as accent (accent.key)}
                <label
                  class="flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2.5 text-sm transition-colors has-checked:border-foreground/40 has-checked:bg-muted has-focus-visible:ring-2 has-focus-visible:ring-ring"
                >
                  <input
                    type="radio"
                    name="accent"
                    value={accent.key}
                    checked={(data.accent ?? 'amber') === accent.key}
                    class="sr-only"
                  />
                  <span
                    class="flex size-7 shrink-0 items-center justify-center rounded-full font-display text-sm font-bold"
                    style="background-color: {accent.soft}; color: {accent.ink}"
                    aria-hidden="true"
                  >
                    {data.restaurantName.charAt(0).toUpperCase()}
                  </span>
                  {accent.label}
                </label>
              {/each}
            </div>
          </fieldset>

          <Button type="submit" variant="outline" class="w-fit rounded-full">Save ink</Button>
        </form>
      </Card.Content>
    </Card.Root>
  </section>

  <section id="logo-section" use:reveal class="flex scroll-mt-24 flex-col gap-4">
    <div>
      <h2 class="font-display text-xl font-semibold tracking-tight">Your mark</h2>
      <p class="mt-1 max-w-prose text-sm leading-relaxed text-muted-foreground">
        The logo at the top of your signup page and of every email your guests receive. Without one,
        guests see your restaurant's initial instead — and it is the same initial in both places.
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
        <p class="text-sm font-medium text-muted-foreground">Where it appears</p>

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
        <div
          class="flex flex-col gap-2 rounded-xl p-5 text-center"
          style="background-color: #fcf8f3"
        >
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

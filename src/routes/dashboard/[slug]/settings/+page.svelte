<script lang="ts">
  import { REDEMPTION_LABELS, parseRedemption } from '$lib/redemption';
  import { untrack } from 'svelte';
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/seo.svelte';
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

  /** What `enhance` hands its callback, for the forms that echo the stored value back. */
  type EnhanceResult = {
    result: { type: string };
    update: (opts?: { reset?: boolean }) => Promise<void>;
  };

  let uploading = $state(false);
  let removing = $state(false);
  let removeOpen = $state(false);
  let savingOrdering = $state(false);
  let savingContact = $state(false);
  // Seeded once, then owned by the form, so a failed save keeps what was typed.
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
  // Its own slot: an ordering-site failure inside the logo card would read as a failed upload.
  let orderingMessage = $derived(form && 'orderingMessage' in form ? form.orderingMessage : null);
  let orderingSaved = $derived(Boolean(form && 'orderingSaved' in form));
  let contactMessage = $derived(form && 'contactMessage' in form ? form.contactMessage : null);
  let contactSaved = $derived(form && 'contactSaved' in form ? form : null);

  // Read from the saved value, not the box: the warning is about what is happening now.
  let repliesLand = $derived(data.contactEmail !== '');

  // An unknown mode reads as online, the same fallback the server's setup check makes.
  let inStoreOnly = $derived(data.redemption === 'in-store');
  // The admin form's own labels, so one vocabulary names the mode everywhere.
  let redemptionLabel = $derived(
    REDEMPTION_LABELS[parseRedemption(data.redemption) ?? 'online'].toLowerCase()
  );

  // The saved host, not the one being typed; an unparseable value shows nothing.
  let orderingHost = $derived.by(() => {
    try {
      return new URL(data.orderingUrl).host;
    } catch {
      return null;
    }
  });

  // The remove dialog is closed from here: an `AlertDialog.Action` given
  // `type="submit"` no longer dismisses itself.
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

  // Every field on this page sits inside a card, so it is drawn as a well in
  // the ground colour rather than the card-on-card box the ground uses: a
  // field the same colour as the surface under it is not a field.
  const FIELD =
    'min-h-12 rounded-xl border-2 border-border bg-background px-3.5 text-base md:text-sm';
  // Every Save on this page is charcoal: nothing here is the screen's lit thing.
  const SAVE = 'text-background dark:text-background';
</script>

<Seo title="Settings" description="Your restaurant's ordering site and branding." noindex />

<div class="mx-auto flex w-full max-w-6xl flex-col px-4 pt-7 pb-14 sm:px-6 sm:pb-20">
  <!-- Each section is its heading and intro on the left, its card on the right,
       divided by one hairline. The section ids are what the admin console's
       setup checklist links to. -->
  <section
    id="ordering-site"
    class="grid scroll-mt-24 gap-6 border-t border-border py-8 lg:grid-cols-[18.75rem_minmax(0,1fr)] lg:gap-8"
  >
    <div class="flex flex-col gap-2">
      <h2 class="font-display text-2xl sm:text-[1.75rem]">
        {inStoreOnly ? 'Offer links' : 'Ordering site'}
      </h2>
      <p class="max-w-[34ch] text-[0.9375rem] leading-relaxed text-muted-foreground">
        {#if data.redemption === 'online'}
          Where the link in every offer sends a guest who taps it: welcome gifts, reminders,
          birthday treats and one-time campaigns, unless the offer carries a link of its own.
        {:else if inStoreOnly}
          Every offer link opens a page where the guest taps Redeem in store in front of your staff.
          No ordering site is needed.
        {:else}
          Every offer link opens a page with two doors: order online, or redeem in store in front of
          your staff. The online door sends guests here.
        {/if}
      </p>
    </div>

    <!-- `hidden`, not `{#if}`: the section keeps its id for the console's
         checklist link even when the restaurant has no ordering site. -->
    <Card.Root class={['gap-0 ring-0 shadow-hard', inStoreOnly && 'hidden']}>
      <Card.Content class="flex flex-col gap-4">
        {#if orderingMessage}
          <Alert.Root variant="destructive" class="rounded-xl">
            <CircleAlertIcon />
            <Alert.Description>{orderingMessage}</Alert.Description>
          </Alert.Root>
        {:else if orderingSaved}
          <Alert.Root class="rounded-xl">
            <CircleCheckIcon />
            <Alert.Description>Ordering site updated.</Alert.Description>
          </Alert.Root>
        {/if}

        <!-- Stated, not offered: the mode changes what every link already in inboxes does. -->
        <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span class="rounded-full bg-muted px-3 py-1.5 text-[0.8125rem] font-bold">
            Guests redeem: {redemptionLabel}
          </span>
          <p class="text-[0.8125rem] text-muted-foreground">
            Set by CustomersFly.
            <a href="/contact" class="font-medium text-primary-ink underline underline-offset-2">
              Ask us
            </a>
            to change it.
          </p>
        </div>

        {#if orderingHost}
          <div class="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span class="rounded-[0.5rem] bg-muted px-2 py-1 font-mono">/go/&hellip;</span>
            <ArrowUpRightIcon class="size-3.5" />
            <span class="rounded-[0.5rem] bg-muted px-2 py-1 font-mono text-primary-ink">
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
              // `update` has re-run the load, so `data` holds what was stored, not what was typed.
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
              class={FIELD}
            />
            <Field.FieldDescription>
              A full address, like https://order.yourrestaurant.com.
            </Field.FieldDescription>
          </Field.Field>
          <div>
            <Button
              type="submit"
              variant="cta-inverse"
              size="cta-sm"
              class={SAVE}
              disabled={savingOrdering}
            >
              {#if savingOrdering}<Spinner />{/if}
              Save ordering site
            </Button>
          </div>
        </form>
      </Card.Content>
    </Card.Root>
  </section>

  <section
    id="guest-replies"
    class="grid scroll-mt-24 gap-6 border-t border-border py-8 lg:grid-cols-[18.75rem_minmax(0,1fr)] lg:gap-8"
  >
    <div class="flex flex-col gap-2">
      <h2 class="font-display text-2xl sm:text-[1.75rem]">Guest replies</h2>
      <p class="max-w-[34ch] text-[0.9375rem] leading-relaxed text-muted-foreground">
        What happens when a guest hits reply on one of your emails. Every email goes out under your
        restaurant's name, from a sending address that receives nothing.
      </p>
    </div>

    <div class="flex flex-col gap-4">
      <Card.Root class="gap-0 ring-0 shadow-hard">
        <Card.Content class="flex flex-col gap-4">
          {#if contactMessage}
            <Alert.Root variant="destructive" class="rounded-xl">
              <CircleAlertIcon />
              <Alert.Description>{contactMessage}</Alert.Description>
            </Alert.Root>
          {:else if contactSaved}
            <Alert.Root class="rounded-xl">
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

          <div class="flex flex-col gap-2 rounded-[0.875rem] bg-muted px-4 py-3.5 text-sm">
            <p class="flex flex-wrap items-baseline gap-x-2">
              <span class="text-muted-foreground">From:</span>
              <span class="font-mono break-all">
                {data.restaurantName} &lt;{data.sendingAddress}&gt;
              </span>
            </p>
            <p class="flex flex-wrap items-baseline gap-x-2">
              <span class="text-muted-foreground">Reply to:</span>
              {#if repliesLand}
                <span class="font-mono break-all">{data.contactEmail}</span>
              {:else}
                <span class="flex items-center gap-1.5 font-medium text-destructive">
                  <TriangleAlertIcon class="size-3.5 shrink-0" />
                  Nobody: replies are lost
                </span>
              {/if}
            </p>
          </div>

          <form
            method="post"
            action="?/saveContactEmail"
            use:enhance={() => {
              savingContact = true;
              return async ({ result, update }: EnhanceResult) => {
                savingContact = false;
                await update({ reset: false });
                // As above; `saveContactEmail` lower-cases as well as trims.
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
                class={FIELD}
              />
              <Field.FieldDescription>
                An inbox someone actually reads. A guest replying to an offer is a guest with a
                question. Leave it empty and replies go nowhere.
              </Field.FieldDescription>
            </Field.Field>
            <div>
              <Button
                type="submit"
                variant="cta-inverse"
                size="cta-sm"
                class={SAVE}
                disabled={savingContact}
              >
                {#if savingContact}<Spinner />{/if}
                Save reply address
              </Button>
            </div>
          </form>
        </Card.Content>
      </Card.Root>

      <!-- Not an `Alert` inside the card: this is the standing state, not a save's outcome. -->
      {#if !repliesLand}
        <aside
          class="flex flex-col gap-2 rounded-xl bg-destructive/10 p-4 ring-1 ring-destructive/25"
        >
          <p class="flex items-center gap-2 font-medium text-destructive">
            <CornerUpLeftIcon class="size-4 shrink-0" />
            Nothing catches a reply
          </p>
          <p class="text-[0.8125rem] leading-relaxed text-muted-foreground">
            A guest who hits reply on their welcome offer (to ask about a table, an allergy, or the
            offer itself) is writing to an address nobody reads. Their message is not bounced back
            to them either, so they are left waiting on an answer that will never come.
          </p>
        </aside>
      {:else}
        <aside class="flex flex-col gap-2 rounded-xl bg-card p-4 shadow-hard">
          <p class="flex items-center gap-2 font-medium">
            <CornerUpLeftIcon class="size-4 shrink-0 text-primary-ink" />
            Which emails carry it
          </p>
          <p class="text-[0.8125rem] leading-relaxed text-muted-foreground">
            All of them: welcome offers, reminders, birthday treats, review requests and your
            one-time campaigns. A guest hitting reply on any of them writes to you. Texts are a
            separate channel, sent from a number we share across restaurants, so this address is
            your answer for email only.
          </p>
        </aside>
      {/if}
    </div>
  </section>

  <!-- Radio swatches, not a colour picker: each ink is measured to hold AA on
       the guest cream (`$lib/guest-accent`), and a free colour could not promise that. -->
  <section
    id="guest-ink"
    class="grid scroll-mt-24 gap-6 border-t border-border py-8 lg:grid-cols-[18.75rem_minmax(0,1fr)] lg:gap-8"
  >
    <div class="flex flex-col gap-2">
      <h2 class="font-display text-2xl sm:text-[1.75rem]">Your ink</h2>
      <p class="max-w-[34ch] text-[0.9375rem] leading-relaxed text-muted-foreground">
        The colour your guest pages are printed in: your name, your initial and the gifts. One of
        eight, each measured to read well on the cream. The paper stays cream; emails are not
        recoloured.
      </p>
    </div>

    <Card.Root class="gap-0 ring-0 shadow-hard">
      <Card.Content>
        <form method="post" action="?/saveAccent" use:enhance class="flex flex-col gap-4">
          {#if form && 'accentMessage' in form}
            <Alert.Root variant="destructive" class="rounded-xl">
              <CircleAlertIcon />
              <Alert.Description>{form.accentMessage}</Alert.Description>
            </Alert.Root>
          {:else if form && 'accentSaved' in form}
            <Alert.Root class="rounded-xl">
              <CircleCheckIcon />
              <Alert.Description>Saved. Your guest pages use it from now on.</Alert.Description>
            </Alert.Root>
          {/if}

          <fieldset>
            <legend class="sr-only">Guest page ink</legend>
            <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {#each data.accents as accent (accent.key)}
                <label
                  class="flex cursor-pointer flex-col items-center gap-2 rounded-[1rem] border-2 border-transparent px-2 py-3 text-center has-checked:border-foreground has-checked:bg-muted has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
                >
                  <input
                    type="radio"
                    name="accent"
                    value={accent.key}
                    checked={(data.accent ?? 'amber') === accent.key}
                    class="sr-only"
                  />
                  <span
                    class="flex size-13 shrink-0 items-center justify-center rounded-full font-display text-xl"
                    style="background-color: {accent.fill}; color: {accent.onFill}"
                    aria-hidden="true"
                  >
                    {data.restaurantName.charAt(0).toUpperCase()}
                  </span>
                  <span class="text-[0.8125rem] font-medium">{accent.label}</span>
                </label>
              {/each}
            </div>
          </fieldset>

          <div>
            <Button type="submit" variant="cta-inverse" size="cta-sm" class={SAVE}>Save ink</Button>
          </div>
        </form>
      </Card.Content>
    </Card.Root>
  </section>

  <section
    id="logo-section"
    class="grid scroll-mt-24 gap-6 border-t border-border py-8 lg:grid-cols-[18.75rem_minmax(0,1fr)] lg:gap-8"
  >
    <div class="flex flex-col gap-2">
      <h2 class="font-display text-2xl sm:text-[1.75rem]">Your mark</h2>
      <p class="max-w-[34ch] text-[0.9375rem] leading-relaxed text-muted-foreground">
        Your logo, on the signup page and in every guest email. Without one, guests see your
        restaurant's initial instead, and it is the same initial in both places.
      </p>
    </div>

    <div class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_18.75rem] xl:items-start">
      <Card.Root class="gap-0 ring-0 shadow-hard">
        <Card.Content class="flex flex-col gap-4">
          {#if message}
            <Alert.Root variant="destructive" class="rounded-xl">
              <CircleAlertIcon />
              <Alert.Description>{message}</Alert.Description>
            </Alert.Root>
          {:else if saved}
            <Alert.Root class="rounded-xl">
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
              <Input
                id="logo"
                name="logo"
                type="file"
                accept={data.logoAccept}
                required
                class="min-h-12 rounded-xl border-2 border-border bg-background px-3.5 py-3"
              />
              <Field.FieldDescription>
                PNG, JPEG or WebP, up to 2 MB. A square mark or a wide wordmark both work. It is
                shown at a fixed height, never cropped.
              </Field.FieldDescription>
            </Field.Field>
            <div class="flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                variant="cta-inverse"
                size="cta-sm"
                class={SAVE}
                disabled={uploading || removing}
              >
                {#if uploading}<Spinner />{/if}
                {data.logoKey ? 'Replace logo' : 'Upload logo'}
              </Button>

              {#if data.logoKey}
                <!-- The form lives inside the dialog's content: that is portalled to the
                     end of the document, so a button in there is in no form that wraps the dialog. -->
                <AlertDialog.Root bind:open={removeOpen}>
                  <AlertDialog.Trigger>
                    {#snippet child({ props })}
                      <Button
                        {...props}
                        variant="outline"
                        size="cta-sm"
                        class="rounded-[0.875rem] border-2 font-bold"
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
                        The file is deleted and there is no undo. Bringing it back means uploading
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

      <!-- Both panels render the same `BrandMark` the signup page renders, so
           this cannot show a logo the guest will not get. -->
      <Card.Root class="gap-3 ring-0 shadow-hard">
        <Card.Header>
          <Card.Title class="text-base font-bold">Where it appears</Card.Title>
        </Card.Header>
        <Card.Content class="flex flex-col gap-3">
          <div
            class="flex flex-col items-center gap-2 rounded-[1rem] bg-background p-4.5 text-center"
          >
            <BrandMark name={data.restaurantName} logoKey={data.logoKey} size="md" />
            <p class="mt-1 font-bold">{data.restaurantName}</p>
            <p class="text-[0.8125rem] text-muted-foreground">Your signup page</p>
          </div>

          <!-- The email shell's colours, hand-copied from `PALETTE` in
               `email/templates/layout.ts`; pinned, because an inbox is not in dark mode. -->
          <div
            class="flex flex-col items-center gap-2 rounded-[1rem] p-4.5 text-center"
            style="background-color: #fcf8f3"
          >
            <BrandMark
              name={data.restaurantName}
              logoKey={data.logoKey}
              size="xs"
              framed={false}
              class="ring-offset-0"
            />
            <div class="flex flex-col items-center gap-1.5" aria-hidden="true">
              <span class="h-1.5 w-24 rounded-full bg-[#e5ded3]"></span>
              <span class="h-1.5 w-32 rounded-full bg-[#e5ded3]"></span>
              <span class="h-1.5 w-20 rounded-full bg-[#e5ded3]"></span>
            </div>
            <p class="text-[0.8125rem] text-[#726158]">Every guest email</p>
          </div>

          <Button
            href="/{data.slug}/vip"
            target="_blank"
            rel="noreferrer"
            variant="outline"
            size="cta-sm"
            class="rounded-[0.875rem] border-2 font-bold"
          >
            See the real signup page
            <ExternalLinkIcon />
          </Button>
        </Card.Content>
      </Card.Root>
    </div>
  </section>
</div>

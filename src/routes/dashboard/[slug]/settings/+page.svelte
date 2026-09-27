<script lang="ts">
  import { signupPath } from '$lib/guest-links';
  import { hostOf } from '$lib/utils';
  import { REDEMPTION_LABELS, redeemsOnline } from '$lib/redemption';
  import { monogramLetter } from '$lib/monogram';
  import { DEFAULT_GUEST_ACCENT } from '$lib/guest-accent';
  import type { SubmitFunction } from '@sveltejs/kit';
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/seo.svelte';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import SettingsSection from '$lib/components/dashboard/settings-section.svelte';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Card from '$lib/components/ui/card';
  import * as Field from '$lib/components/ui/field';
  import { Badge } from '$lib/components/ui/badge';
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import CornerUpLeftIcon from '@lucide/svelte/icons/corner-up-left';
  import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
  import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let uploading = $state(false);
  let removing = $state(false);
  let removeOpen = $state(false);
  let savingOrdering = $state(false);
  let savingContact = $state(false);
  // Writable: the box owns what is typed, and a save's reloaded `data` replaces it.
  let orderingUrl = $derived(data.orderingUrl);
  let contactEmail = $derived(data.contactEmail);

  let message = $derived(form && 'message' in form ? form.message : null);
  let saved = $derived(
    form && 'uploaded' in form
      ? 'Logo updated.'
      : form && 'removed' in form
        ? 'Logo removed.'
        : null
  );
  // Each card has its own slots: an ordering-site failure in the logo card would read as a failed upload.
  let orderingMessage = $derived(form && 'orderingMessage' in form ? form.orderingMessage : null);
  let orderingSaved = $derived(form && 'orderingSaved' in form ? 'Ordering site updated.' : null);
  let contactMessage = $derived(form && 'contactMessage' in form ? form.contactMessage : null);
  let contactSaved = $derived(
    form && 'contactSaved' in form
      ? form.cleared
        ? 'Reply address removed. Guests who reply now reach nobody.'
        : `Replies now go to ${data.contactEmail}.`
      : null
  );
  let accentMessage = $derived(form && 'accentMessage' in form ? form.accentMessage : null);
  let accentSaved = $derived(
    form && 'accentSaved' in form ? 'Saved. Your guest pages and emails use it from now on.' : null
  );

  // Read from the saved value, not the box: the warning is about what is happening now.
  let repliesLand = $derived(data.contactEmail !== '');

  let inStoreOnly = $derived(!redeemsOnline(data.redemption));
  // The admin form's own labels, so one vocabulary names the mode everywhere.
  let redemptionLabel = $derived(REDEMPTION_LABELS[data.redemption].toLowerCase());
  // The saved host, not the one being typed. Saved values have passed `isHttpUrl`.
  let orderingHost = $derived(data.orderingUrl ? hostOf(data.orderingUrl) : null);
  let accent = $derived(
    data.accents.find((a) => a.key === (data.accent ?? DEFAULT_GUEST_ACCENT)) ?? data.accents[0]
  );

  /** Busy flags for a form; `update` re-runs the load, so `data` holds what was stored. */
  function saving(set: (busy: boolean) => void): SubmitFunction {
    return () => {
      set(true);
      return async ({ update }) => {
        await update({ reset: false });
        set(false);
      };
    };
  }

  // A submit inside `AlertDialog.Action` does not dismiss the dialog, so it is closed here.
  function track(which: 'upload' | 'remove'): SubmitFunction {
    return () => {
      if (which === 'upload') uploading = true;
      else {
        removing = true;
        removeOpen = false;
      }
      return async ({ result, update }) => {
        uploading = false;
        removing = false;
        await update({ reset: result.type === 'success' });
      };
    };
  }
</script>

<!-- What a card's last save came to: the refusal, or what changed. -->
{#snippet outcome(failure: string | null | undefined, success: string | null)}
  {#if failure}
    <Alert.Root variant="destructive">
      <CircleAlertIcon />
      <Alert.Description>{failure}</Alert.Description>
    </Alert.Root>
  {:else if success}
    <Alert.Root>
      <CircleCheckIcon />
      <Alert.Description>{success}</Alert.Description>
    </Alert.Root>
  {/if}
{/snippet}

<Seo title="Settings" description="Your restaurant's ordering site and branding." noindex />

<!-- Every Save here is charcoal: nothing on this screen is its lit thing. -->
<div class="mx-auto flex w-full max-w-6xl flex-col px-4 pt-7 pb-14 sm:px-6 sm:pb-20">
  <SettingsSection id="ordering-site" title={inStoreOnly ? 'Offer links' : 'Ordering site'}>
    {#snippet intro()}
      {#if data.redemption === 'online'}
        Where the link in every offer sends a guest who taps it: welcome gifts, reminders, birthday
        treats and one-time campaigns, unless the offer carries a link of its own.
      {:else if inStoreOnly}
        Every offer link opens a page where the guest taps Redeem in store in front of your staff.
        No ordering site is needed.
      {:else}
        Every offer link opens a page with two doors: order online, or redeem in store in front of
        your staff. The online door sends guests here.
      {/if}
    {/snippet}

    <!-- `hidden`, not `{#if}`: the section keeps its id for the console's checklist link. -->
    <Card.Root class={['gap-0', inStoreOnly && 'hidden']}>
      <Card.Content class="flex flex-col gap-4">
        {@render outcome(orderingMessage, orderingSaved)}

        <!-- Stated, not offered: the mode changes what every link already in inboxes does. -->
        <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Badge class="bg-muted">Guests redeem: {redemptionLabel}</Badge>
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
            <span class="rounded-md bg-muted px-2 py-1 font-mono">/go/&hellip;</span>
            <ArrowUpRightIcon class="size-3.5" aria-hidden="true" />
            <span class="rounded-md bg-muted px-2 py-1 font-mono text-primary-ink">
              {orderingHost}
            </span>
            <a
              href={data.orderingUrl}
              target="_blank"
              rel="noreferrer"
              class="flex items-center gap-1 underline-offset-2 hover:text-foreground hover:underline"
            >
              Open
              <ExternalLinkIcon class="size-3" aria-hidden="true" />
            </a>
          </div>
        {/if}

        <form
          method="post"
          action="?/saveOrderingUrl"
          use:enhance={saving((busy) => (savingOrdering = busy))}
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
          <div>
            <Button type="submit" variant="cta-charcoal" size="cta-sm" disabled={savingOrdering}>
              {#if savingOrdering}<Spinner />{/if}
              Save ordering site
            </Button>
          </div>
        </form>
      </Card.Content>
    </Card.Root>
  </SettingsSection>

  <SettingsSection id="guest-replies" title="Guest replies">
    {#snippet intro()}
      What happens when a guest hits reply on one of your emails. Every email goes out under your
      restaurant's name, from a sending address that receives nothing.
    {/snippet}

    <div class="flex flex-col gap-4">
      <Card.Root class="gap-0">
        <Card.Content class="flex flex-col gap-4">
          {@render outcome(contactMessage, contactSaved)}

          <div class="flex flex-col gap-2 rounded-xl bg-muted px-4 py-3.5 text-sm">
            <p class="flex flex-wrap items-baseline gap-x-2">
              <span class="text-muted-foreground">From:</span>
              <span class="font-mono break-all">
                {data.restaurant.name} &lt;{data.sendingAddress}&gt;
              </span>
            </p>
            <p class="flex flex-wrap items-baseline gap-x-2">
              <span class="text-muted-foreground">Reply to:</span>
              {#if repliesLand}
                <span class="font-mono break-all">{data.contactEmail}</span>
              {:else}
                <span class="flex items-center gap-1.5 font-medium text-destructive">
                  <TriangleAlertIcon class="size-3.5 shrink-0" aria-hidden="true" />
                  Nobody: replies are lost
                </span>
              {/if}
            </p>
          </div>

          <form
            method="post"
            action="?/saveContactEmail"
            use:enhance={saving((busy) => (savingContact = busy))}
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
                An inbox someone actually reads. A guest replying to an offer is a guest with a
                question. Leave it empty and replies go nowhere.
              </Field.FieldDescription>
            </Field.Field>
            <div>
              <Button type="submit" variant="cta-charcoal" size="cta-sm" disabled={savingContact}>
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
            <CornerUpLeftIcon class="size-4 shrink-0" aria-hidden="true" />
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
            <CornerUpLeftIcon class="size-4 shrink-0 text-primary-ink" aria-hidden="true" />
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
  </SettingsSection>

  <!-- Swatches, not a colour picker: each ink is measured for AA on the guest cream. -->
  <SettingsSection id="guest-ink" title="Your ink">
    {#snippet intro()}
      The colour your guest pages and emails are printed in: your initial, the gifts and the
      buttons. One of eight, each measured to read well on the cream.
    {/snippet}

    <Card.Root>
      <Card.Content>
        <form method="post" action="?/saveAccent" use:enhance class="flex flex-col gap-4">
          {@render outcome(accentMessage, accentSaved)}
          <fieldset>
            <legend class="sr-only">Guest ink</legend>
            <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {#each data.accents as option (option.key)}
                <label
                  class="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-transparent px-2 py-3 text-center has-checked:border-foreground has-checked:bg-muted has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
                >
                  <input
                    type="radio"
                    name="accent"
                    value={option.key}
                    checked={option.key === accent.key}
                    class="sr-only"
                  />
                  <span
                    class="flex size-13 shrink-0 items-center justify-center rounded-full font-display text-xl"
                    style:background-color={option.fill}
                    style:color={option.onFill}
                    aria-hidden="true"
                  >
                    {monogramLetter(data.restaurant.name)}
                  </span>
                  <span class="text-[0.8125rem] font-medium">{option.label}</span>
                </label>
              {/each}
            </div>
          </fieldset>
          <div>
            <Button type="submit" variant="cta-charcoal" size="cta-sm">Save ink</Button>
          </div>
        </form>
      </Card.Content>
    </Card.Root>
  </SettingsSection>

  <SettingsSection id="logo-section" title="Your mark">
    {#snippet intro()}
      Your logo, on the signup page and in every guest email. Without one, guests see your
      restaurant's initial instead, and it is the same initial in both places.
    {/snippet}

    <div class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_18.75rem] xl:items-start">
      <Card.Root>
        <Card.Content>
          <form
            method="post"
            action="?/uploadLogo"
            enctype="multipart/form-data"
            use:enhance={track('upload')}
            class="flex flex-col gap-4"
          >
            {@render outcome(message, saved)}
            <Field.Field>
              <Field.FieldLabel for="logo">
                {data.restaurant.logoKey ? 'Replace the logo' : 'Upload a logo'}
              </Field.FieldLabel>
              <Input id="logo" name="logo" type="file" accept={data.logoAccept} required />
              <Field.FieldDescription>
                PNG, JPEG or WebP, up to 2 MB. A square mark or a wide wordmark both work, shown at
                a fixed height and never cropped.
              </Field.FieldDescription>
            </Field.Field>
            <div class="flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                variant="cta-charcoal"
                size="cta-sm"
                disabled={uploading || removing}
              >
                {#if uploading}<Spinner />{/if}
                {data.restaurant.logoKey ? 'Replace logo' : 'Upload logo'}
              </Button>

              {#if data.restaurant.logoKey}
                <!-- The form lives inside the portalled content, outside any form around the dialog. -->
                <AlertDialog.Root bind:open={removeOpen}>
                  <AlertDialog.Trigger>
                    {#snippet child({ props })}
                      <Button
                        {...props}
                        variant="cta-outline"
                        size="cta-sm"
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
                        The file is deleted and there is no undo. Your signup page and new emails
                        show your restaurant's initial instead, and emails already sent show a blank
                        where the logo was.
                      </AlertDialog.Description>
                    </AlertDialog.Header>
                    <AlertDialog.Footer>
                      <AlertDialog.Cancel>Keep it</AlertDialog.Cancel>
                      <form method="post" action="?/removeLogo" use:enhance={track('remove')}>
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

      <!-- Both previews draw the mark the guest gets, in the saved ink. -->
      <Card.Root class="gap-3">
        <Card.Header>
          <Card.Title class="text-base font-bold">Where it appears</Card.Title>
        </Card.Header>
        <Card.Content class="flex flex-col gap-3">
          <div
            class="flex flex-col items-center gap-2 rounded-xl bg-background p-4.5 text-center"
            style:--primary-ink={accent.ink}
            style:--mark-soft={accent.soft}
          >
            <!-- The signup page's masthead: the soft disc in the saved ink, as `guest-page` sets it. -->
            <BrandMark
              name={data.restaurant.name}
              logoKey={data.restaurant.logoKey}
              size="md"
              framed={false}
            />
            <p class="mt-1 font-bold">{data.restaurant.name}</p>
            <p class="text-[0.8125rem] text-muted-foreground">Your signup page</p>
          </div>

          <!-- The email's own masthead in its own palette: an inbox has no dark mode. -->
          <div
            class="flex flex-col items-center gap-2 rounded-xl border p-4.5 text-center"
            style:background-color={data.email.card}
            style:border-color={data.email.hairline}
            style:color={data.email.text}
            style:--primary={data.email.fill}
            style:--primary-foreground={data.email.onFill}
          >
            <BrandMark
              name={data.restaurant.name}
              logoKey={data.restaurant.logoKey}
              size="xs"
              tone="filled"
              framed={false}
            />
            <p class="font-display text-lg">{data.restaurant.name}</p>
            <span class="h-1 w-12 rounded-full bg-primary" aria-hidden="true"></span>
            <div class="mt-1 flex flex-col items-center gap-1.5" aria-hidden="true">
              {#each ['w-24', 'w-32', 'w-20'] as width (width)}
                <span
                  class="h-1.5 rounded-full {width}"
                  style:background-color={data.email.hairline}
                ></span>
              {/each}
            </div>
            <p class="text-[0.8125rem]" style:color={data.email.muted}>Every guest email</p>
          </div>

          <Button
            href={signupPath(data.restaurant.slug)}
            target="_blank"
            rel="noreferrer"
            variant="cta-outline"
            size="cta-sm"
          >
            See the real signup page
            <ExternalLinkIcon />
          </Button>
        </Card.Content>
      </Card.Root>
    </div>
  </SettingsSection>
</div>

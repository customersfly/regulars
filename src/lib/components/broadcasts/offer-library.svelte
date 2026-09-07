<script lang="ts">
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Textarea } from '$lib/components/ui/textarea';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Dialog from '$lib/components/ui/dialog';
  import * as Empty from '$lib/components/ui/empty';
  import * as Field from '$lib/components/ui/field';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import TicketIcon from '@lucide/svelte/icons/ticket';
  import TrashIcon from '@lucide/svelte/icons/trash-2';
  import type { ActionResult } from '@sveltejs/kit';

  interface Template {
    id: string;
    name: string;
    description: string;
    promoCode: string | null;
    /** This offer's own online destination; null means the restaurant's ordering page. */
    orderingUrl: string | null;
  }

  /** The host alone — the part of a link a reader checks at a glance. */
  function host(url: string): string {
    try {
      return new URL(url).host;
    } catch {
      return url;
    }
  }

  let { templates }: { templates: Template[] } = $props();

  /**
   * Which template's delete is being confirmed, by id.
   *
   * One value rather than a flag per row: only one dialog can be open, and
   * keying by id means a row added or removed underneath cannot leave some
   * other row's dialog open against the wrong offer.
   */
  let confirming = $state<string | null>(null);

  /**
   * The add form lives behind a button rather than under the list.
   *
   * Inline, it was the tallest thing on the campaigns page — three fields and
   * a button, permanently open, below two sections an owner actually came to
   * read. The offers themselves are what this section is for; writing a new
   * one is an occasional act and belongs behind an occasional control.
   *
   * Its errors are held here rather than in `form`, so a failed create raises
   * the dialog's own alert instead of the page-level one behind it — which is
   * scrolled off screen at the moment it would be shown.
   */
  let addOpen = $state(false);
  let addError = $state<string | null>(null);

  /**
   * `closes` dismisses the confirmation as the request goes out.
   * `AlertDialog.Action` closes on click by itself, but only while it *is* the
   * button — given `type="submit"` inside a form it becomes the form's
   * submitter and that behaviour goes with it, leaving the dialog sitting open
   * over a row that is no longer there.
   */
  function track(success?: string, closes = false) {
    return () => {
      if (closes) confirming = null;
      return async ({
        result,
        update
      }: {
        result: { type: string };
        update: (opts?: { reset?: boolean }) => Promise<void>;
      }) => {
        await update({ reset: true });
        if (success && result.type === 'success') toast.success(success);
      };
    };
  }

  /**
   * The add dialog closes only on a success, so a rejected offer keeps what was
   * typed and says why. `update` still runs on both, which is what refreshes
   * the list underneath and clears the fields for the next one.
   */
  function trackAdd() {
    addError = null;
    return async ({
      result,
      update
    }: {
      result: ActionResult;
      update: (opts?: { reset?: boolean }) => Promise<void>;
    }) => {
      if (result.type === 'failure') {
        addError = (result.data?.message as string | undefined) ?? 'Something went wrong.';
        return;
      }
      await update({ reset: true });
      if (result.type === 'success') {
        addOpen = false;
        toast.success('Offer added to your library.');
      }
    };
  }
</script>

<section class="flex flex-col gap-4">
  <div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
    <div>
      <h2 class="font-display text-xl font-semibold tracking-tight">Offer library</h2>
      <p class="mt-1 max-w-prose text-sm leading-relaxed text-muted-foreground">
        Offers a one-time campaign can attach. Your welcome and birthday offers aren't here — each
        is edited on its own page, under Always on, since they belong to an automation rather than
        to any one send.
      </p>
    </div>

    <Dialog.Root
      bind:open={addOpen}
      onOpenChange={(open) => {
        if (open) addError = null;
      }}
    >
      <Dialog.Trigger>
        {#snippet child({ props })}
          <Button {...props} variant="outline" class="rounded-full">
            <PlusIcon />
            Add offer
          </Button>
        {/snippet}
      </Dialog.Trigger>
      <Dialog.Content>
        <Dialog.Header>
          <Dialog.Title>New offer</Dialog.Title>
          <Dialog.Description>
            Any one-time campaign can attach it, as many times as you like.
          </Dialog.Description>
        </Dialog.Header>
        <form method="post" action="?/addTemplate" use:enhance={trackAdd}>
          <Field.FieldGroup>
            {#if addError}
              <Alert.Root variant="destructive">
                <CircleAlertIcon />
                <Alert.Description>{addError}</Alert.Description>
              </Alert.Root>
            {/if}
            <div class="grid gap-4 sm:grid-cols-2">
              <Field.Field>
                <Field.FieldLabel for="templateName">Name</Field.FieldLabel>
                <Input id="templateName" name="templateName" placeholder="Slow Tuesday" required />
                <Field.FieldDescription>Your label, never shown to guests.</Field.FieldDescription>
              </Field.Field>
              <Field.Field>
                <Field.FieldLabel for="templatePromoCode">Promo code</Field.FieldLabel>
                <Input
                  id="templatePromoCode"
                  name="templatePromoCode"
                  maxlength={16}
                  placeholder="BOGOPIZZA"
                  class="uppercase"
                />
                <Field.FieldDescription>
                  Optional — the code guests enter at your ordering checkout.
                </Field.FieldDescription>
              </Field.Field>
            </div>
            <Field.Field>
              <Field.FieldLabel for="templateDescription">Offer</Field.FieldLabel>
              <Textarea
                id="templateDescription"
                name="templateDescription"
                rows={2}
                placeholder="A free starter on your next visit"
                required
              />
              <Field.FieldDescription>Shown to guests exactly as written.</Field.FieldDescription>
            </Field.Field>
            <Field.Field>
              <Field.FieldLabel for="templateOrderingUrl">Link</Field.FieldLabel>
              <Input
                id="templateOrderingUrl"
                name="templateOrderingUrl"
                type="url"
                placeholder="https://order.yourrestaurant.com/starters"
              />
              <Field.FieldDescription>
                Optional — where this offer's online link lands, such as the item's own page or a
                link that applies the discount. Leave it empty to use your ordering site.
              </Field.FieldDescription>
            </Field.Field>
          </Field.FieldGroup>
          <Dialog.Footer class="mt-6">
            <Dialog.Close>
              {#snippet child({ props })}
                <Button {...props} type="button" variant="outline">Cancel</Button>
              {/snippet}
            </Dialog.Close>
            <Button type="submit">Add offer</Button>
          </Dialog.Footer>
        </form>
      </Dialog.Content>
    </Dialog.Root>
  </div>

  {#if templates.length}
    <div class="grid gap-3 sm:grid-cols-2">
      {#each templates as t (t.id)}
        <!-- Drawn as the thing it is. An offer is a ticket a guest is handed,
             so the row wears a stub and a torn edge rather than looking like
             another settings field — which is what it looked like, three
             lines of grey text above a form. -->
        <div
          class="relative flex gap-4 overflow-hidden rounded-xl bg-card p-4 ring-1 ring-foreground/10"
        >
          <div
            class="-my-4 -ml-4 flex w-11 shrink-0 items-center justify-center border-r border-dashed border-border bg-primary/10 text-primary-ink"
            aria-hidden="true"
          >
            <TicketIcon class="size-4" />
          </div>

          <div class="min-w-0 flex-1">
            <p class="text-sm font-semibold">{t.name}</p>
            <p class="mt-0.5 text-sm leading-relaxed text-muted-foreground">{t.description}</p>
            <p class="mt-2">
              {#if t.promoCode}
                <span
                  class="rounded-md border border-dashed px-2 py-0.5 font-mono text-xs tracking-wider text-foreground uppercase"
                >
                  {t.promoCode}
                </span>
              {:else}
                <span class="text-xs text-muted-foreground">No checkout code — link only</span>
              {/if}
              {#if t.orderingUrl}
                <span class="ms-2 text-xs text-muted-foreground">
                  Opens <span class="font-mono text-foreground">{host(t.orderingUrl)}</span>
                </span>
              {/if}
            </p>
          </div>

          <!--
            Confirmed, because the button is a bare trash icon beside a row of
            text: there is nothing between a mis-click and an offer gone, and
            nothing afterwards that says which one it was. The submit lives inside
            the dialog's own form — `AlertDialog.Content` is portalled to the end
            of the document, so a button in there is in no form that wraps it.
          -->
          <AlertDialog.Root
            open={confirming === t.id}
            onOpenChange={(open) => (confirming = open ? t.id : null)}
          >
            <AlertDialog.Trigger>
              {#snippet child({ props })}
                <Button
                  {...props}
                  variant="ghost"
                  size="sm"
                  class="-mt-1 -mr-1 shrink-0 self-start text-muted-foreground hover:text-destructive"
                  aria-label="Delete {t.name}"
                >
                  <TrashIcon />
                </Button>
              {/snippet}
            </AlertDialog.Trigger>
            <AlertDialog.Content>
              <AlertDialog.Header>
                <AlertDialog.Title>Delete “{t.name}”?</AlertDialog.Title>
                <AlertDialog.Description>
                  It stops being available to attach to a one-time campaign. Offers already sent to
                  guests are unaffected and still work.
                </AlertDialog.Description>
              </AlertDialog.Header>
              <AlertDialog.Footer>
                <AlertDialog.Cancel>Keep it</AlertDialog.Cancel>
                <form
                  method="post"
                  action="?/removeTemplate"
                  use:enhance={track(`“${t.name}” deleted.`, true)}
                >
                  <input type="hidden" name="templateId" value={t.id} />
                  <AlertDialog.Action type="submit">Delete it</AlertDialog.Action>
                </form>
              </AlertDialog.Footer>
            </AlertDialog.Content>
          </AlertDialog.Root>
        </div>
      {/each}
    </div>
  {:else}
    <Empty.Root class="rounded-2xl bg-card px-6 py-10 ring-1 ring-foreground/10">
      <Empty.Header>
        <Empty.Media variant="icon" class="size-12 rounded-2xl bg-primary/15 text-primary-ink">
          <TicketIcon class="size-5" />
        </Empty.Media>
        <Empty.Title class="text-sm">No offers yet</Empty.Title>
        <Empty.Description>
          Add one to attach it to a one-time campaign — a free dessert, a second pizza, a drink on
          the house.
        </Empty.Description>
      </Empty.Header>
    </Empty.Root>
  {/if}
</section>

<script lang="ts">
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Textarea } from '$lib/components/ui/textarea';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Card from '$lib/components/ui/card';
  import * as Dialog from '$lib/components/ui/dialog';
  import * as Field from '$lib/components/ui/field';
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
  import ChevronUpIcon from '@lucide/svelte/icons/chevron-up';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import PencilIcon from '@lucide/svelte/icons/pencil';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import TicketIcon from '@lucide/svelte/icons/ticket';
  import UndoIcon from '@lucide/svelte/icons/undo-2';
  import type { ActionResult } from '@sveltejs/kit';
  import type { AutomationTemplate } from '$lib/server/offers';

  /**
   * The offers one automation sends, in the order a guest is shown them. The
   * birthday page renders the same list with `plural` false. Offers are
   * retired, never deleted: issued gifts point at them and the figures are
   * their history.
   */

  let {
    offers,
    retired,
    canAdd,
    maxOffers,
    plural,
    showLink,
    showRedemptions,
    placeholder,
    label
  }: {
    /** Active, in the set's own order. */
    offers: AutomationTemplate[];
    /** Retired ones, which the owner can put back if there is room. */
    retired: AutomationTemplate[];
    /** Whether "Add an offer" is drawn — false at the cap, and for birthdays. */
    canAdd: boolean;
    maxOffers: number;
    /** Whether this automation may send more than one offer at all. */
    plural: boolean;
    /** The restaurant has an online door, so an offer may carry its own link. */
    showLink: boolean;
    /** …and a counter, so the code's caption says the till as well. */
    showRedemptions: boolean;
    /** The wording hint for a new offer — `AUTOMATION_COPY`'s. */
    placeholder: string;
    /** What these are called here, e.g. "Welcome offer". */
    label: string;
  } = $props();

  /** The host alone, for a glance at where a link goes. */
  function host(url: string): string {
    try {
      return new URL(url).host;
    } catch {
      return url;
    }
  }

  // Which offer is open for editing, and which is being retired, by id.
  let editing = $state<string | null>(null);
  let confirming = $state<string | null>(null);

  // The add dialog's errors are held here, not in `form`, so a rejected offer
  // raises the dialog's own alert rather than the page-level one behind it.
  let addOpen = $state(false);
  let addError = $state<string | null>(null);

  /**
   * Posts a form and says what happened. `closes` dismisses a confirmation
   * from the callback on success: an `AlertDialog.Action` given `type="submit"`
   * no longer closes itself, and closing before the server answers would drop
   * a refusal into an alert scrolled off screen.
   */
  function track(success: string, opts: { closes?: boolean; collapses?: boolean } = {}) {
    return () =>
      async ({
        result,
        update
      }: {
        result: { type: string };
        update: (opts?: { reset?: boolean }) => Promise<void>;
      }) => {
        // `reset: false`: resetting would blank the saved text the owner is looking at.
        await update({ reset: false });
        if (result.type !== 'success') return;
        if (opts.closes) confirming = null;
        if (opts.collapses) editing = null;
        toast.success(success);
      };
  }

  // Closes only on success; the failure branch returns before `update()` so
  // what was typed stays.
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
        toast.success('Offer added. New guests get it from now on.');
      }
    };
  }
</script>

{#snippet fields(offer: AutomationTemplate | null)}
  <Field.FieldGroup>
    <Field.Field>
      <Field.FieldLabel for="description-{offer?.id ?? 'new'}">
        What the guest is given
      </Field.FieldLabel>
      <Textarea
        id="description-{offer?.id ?? 'new'}"
        name="description"
        rows={2}
        value={offer?.description ?? ''}
        {placeholder}
        required
      />
      <Field.FieldDescription>
        Shown to guests exactly as written. Changing it changes what <em>new</em> guests receive. Gifts
        already sent keep the wording they were sent with.
      </Field.FieldDescription>
    </Field.Field>
    <Field.Field>
      <Field.FieldLabel for="promoCode-{offer?.id ?? 'new'}">Promo code</Field.FieldLabel>
      <Input
        id="promoCode-{offer?.id ?? 'new'}"
        name="promoCode"
        value={offer?.promoCode ?? ''}
        maxlength={16}
        placeholder="BOGOPIZZA"
        class="w-48 font-mono tracking-wider uppercase"
      />
      <Field.FieldDescription>
        Optional: the code guests enter at your ordering checkout{showRedemptions
          ? ', or that your staff key into the till'
          : ''}. Printed beside this offer in the message and on its ticket; leave it empty to send
        the link alone.
      </Field.FieldDescription>
    </Field.Field>
    {#if showLink}
      <Field.Field>
        <Field.FieldLabel for="orderingUrl-{offer?.id ?? 'new'}">Link</Field.FieldLabel>
        <Input
          id="orderingUrl-{offer?.id ?? 'new'}"
          name="orderingUrl"
          type="url"
          value={offer?.orderingUrl ?? ''}
          placeholder="https://order.yourrestaurant.com/tiramisu"
        />
        <Field.FieldDescription>
          Optional: where this offer's online button lands, such as the item's own page or a link
          that applies the discount. Leave it empty to use your ordering site. Gifts already sent
          keep the link they were sent with.
        </Field.FieldDescription>
      </Field.Field>
    {/if}
  </Field.FieldGroup>
{/snippet}

<Card.Root>
  <Card.Header>
    <Card.Title class="font-display text-base font-semibold tracking-tight">
      {plural ? 'The offers' : 'The offer'}
    </Card.Title>
    <Card.Description>
      {#if plural}
        Every guest who joins picks one of these: a ticket each, in this order, until they choose.
        Up to
        {maxOffers}; retire one to make room.
      {:else}
        What every message above hands the guest. It is the same offer in all of them.
      {/if}
    </Card.Description>
    {#if plural && canAdd}
      <Card.Action>
        <Dialog.Root
          bind:open={addOpen}
          onOpenChange={(open) => {
            if (open) addError = null;
          }}
        >
          <Dialog.Trigger>
            {#snippet child({ props })}
              <Button {...props} variant="outline" size="sm" class="rounded-full">
                <PlusIcon />
                Add an offer
              </Button>
            {/snippet}
          </Dialog.Trigger>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>Another {label.toLowerCase()}</Dialog.Title>
              <Dialog.Description>
                Guests who join from now on get this as well as the {offers.length} above. Guests already
                on your list keep what they were sent.
              </Dialog.Description>
            </Dialog.Header>
            <form method="post" action="?/addOffer" use:enhance={trackAdd}>
              {#if addError}
                <Alert.Root variant="destructive" class="mb-4">
                  <CircleAlertIcon />
                  <Alert.Description>{addError}</Alert.Description>
                </Alert.Root>
              {/if}
              {@render fields(null)}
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
      </Card.Action>
    {/if}
  </Card.Header>

  <Card.Content class="flex flex-col gap-3">
    <ol class="flex flex-col gap-3">
      {#each offers as offer, index (offer.id)}
        <li class="flex gap-4 overflow-hidden rounded-xl bg-card p-4 ring-1 ring-foreground/10">
          <div
            class="-my-4 -ml-4 flex w-11 shrink-0 flex-col items-center justify-center gap-1 border-r border-dashed border-border bg-primary/10 text-primary-ink"
          >
            <TicketIcon class="size-4" aria-hidden="true" />
            {#if plural}
              <span class="font-display text-sm font-semibold">{index + 1}</span>
            {/if}
          </div>

          <div class="min-w-0 flex-1">
            <p class="text-sm leading-relaxed font-medium">{offer.description}</p>
            <p class="mt-2">
              {#if offer.promoCode}
                <span
                  class="rounded-md border border-dashed px-2 py-0.5 font-mono text-xs tracking-wider text-foreground uppercase"
                >
                  {offer.promoCode}
                </span>
              {:else}
                <span class="text-xs text-muted-foreground">No checkout code, link only</span>
              {/if}
              {#if showLink && offer.orderingUrl}
                <span class="ms-2 text-xs text-muted-foreground">
                  Opens <span class="font-mono text-foreground">{host(offer.orderingUrl)}</span>
                </span>
              {/if}
            </p>

            {#if editing === offer.id}
              <form
                method="post"
                action="?/saveOffer"
                class="mt-4"
                use:enhance={track('Offer saved. New guests get the new wording.', {
                  collapses: true
                })}
              >
                <input type="hidden" name="templateId" value={offer.id} />
                {@render fields(offer)}
                <div class="mt-4 flex gap-2">
                  <Button type="submit" size="sm" class="rounded-full">Save offer</Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    class="rounded-full"
                    onclick={() => (editing = null)}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            {/if}
          </div>

          <div class="flex shrink-0 flex-col items-end gap-1">
            <div class="flex items-center gap-1">
              {#if plural && offers.length > 1}
                <!-- The direction is posted, not the position, so a stale page cannot misplace an offer. -->
                <form method="post" action="?/moveOffer" use:enhance={track('Order saved.')}>
                  <input type="hidden" name="templateId" value={offer.id} />
                  <input type="hidden" name="direction" value="up" />
                  <Button
                    type="submit"
                    variant="ghost"
                    size="icon"
                    class="size-8 text-muted-foreground"
                    disabled={index === 0}
                    aria-label="Move up"
                  >
                    <ChevronUpIcon />
                  </Button>
                </form>
                <form method="post" action="?/moveOffer" use:enhance={track('Order saved.')}>
                  <input type="hidden" name="templateId" value={offer.id} />
                  <input type="hidden" name="direction" value="down" />
                  <Button
                    type="submit"
                    variant="ghost"
                    size="icon"
                    class="size-8 text-muted-foreground"
                    disabled={index === offers.length - 1}
                    aria-label="Move down"
                  >
                    <ChevronDownIcon />
                  </Button>
                </form>
              {/if}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                class="size-8 text-muted-foreground"
                aria-label={editing === offer.id ? 'Close editor' : 'Edit offer'}
                onclick={() => (editing = editing === offer.id ? null : offer.id)}
              >
                <PencilIcon />
              </Button>
            </div>

            {#if plural && offers.length > 1}
              <!-- The submit lives inside the dialog's own form: Content is portalled,
                   so a button in there is in no form that wraps the dialog. -->
              <AlertDialog.Root
                open={confirming === offer.id}
                onOpenChange={(open) => (confirming = open ? offer.id : null)}
              >
                <AlertDialog.Trigger>
                  {#snippet child({ props })}
                    <Button
                      {...props}
                      variant="ghost"
                      size="sm"
                      class="h-8 text-xs text-muted-foreground hover:text-destructive"
                    >
                      Retire
                    </Button>
                  {/snippet}
                </AlertDialog.Trigger>
                <AlertDialog.Content>
                  <AlertDialog.Header>
                    <AlertDialog.Title>Retire this offer?</AlertDialog.Title>
                    <AlertDialog.Description>
                      Guests who join from now on get the other {offers.length - 1}, not this one.
                      Gifts already sent keep working, its figures stay on this page, and you can
                      put it back whenever you like.
                    </AlertDialog.Description>
                  </AlertDialog.Header>
                  <AlertDialog.Footer>
                    <AlertDialog.Cancel>Keep sending it</AlertDialog.Cancel>
                    <form
                      method="post"
                      action="?/retireOffer"
                      use:enhance={track('Offer retired. New guests get the rest.', {
                        closes: true
                      })}
                    >
                      <input type="hidden" name="templateId" value={offer.id} />
                      <AlertDialog.Action type="submit">Retire it</AlertDialog.Action>
                    </form>
                  </AlertDialog.Footer>
                </AlertDialog.Content>
              </AlertDialog.Root>
            {/if}
          </div>
        </li>
      {/each}
    </ol>

    {#if plural && retired.length}
      <section class="mt-2 border-t border-dashed pt-4">
        <h4 class="text-sm font-medium text-muted-foreground">Retired</h4>
        <ul class="mt-3 flex flex-col gap-2">
          {#each retired as offer (offer.id)}
            <li class="flex items-center gap-3 text-sm text-muted-foreground">
              <span class="min-w-0 flex-1 truncate line-through">{offer.description}</span>
              <form method="post" action="?/restoreOffer" use:enhance={track('Offer restored.')}>
                <input type="hidden" name="templateId" value={offer.id} />
                <Button type="submit" variant="ghost" size="sm" class="h-8 text-xs">
                  <UndoIcon />
                  Send it again
                </Button>
              </form>
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  </Card.Content>
</Card.Root>

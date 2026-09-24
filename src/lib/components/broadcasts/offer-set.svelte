<script lang="ts">
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Textarea } from '$lib/components/ui/textarea';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Dialog from '$lib/components/ui/dialog';
  import * as Field from '$lib/components/ui/field';
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
  import ChevronUpIcon from '@lucide/svelte/icons/chevron-up';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import UndoIcon from '@lucide/svelte/icons/undo-2';
  import {
    CARD,
    CARD_TITLE,
    CHARCOAL_BTN,
    CODE_CHIP,
    DIALOG,
    DIALOG_FOOT,
    DIALOG_HEAD,
    DIALOG_TEXT,
    DIALOG_TITLE,
    HINT,
    INPUT,
    LABEL,
    OUTLINE_BTN,
    ROW,
    TEXTAREA
  } from './lamp';
  import type { ActionResult } from '@sveltejs/kit';
  import type { AutomationTemplate } from '$lib/server/automations';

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
      <Field.FieldLabel for="description-{offer?.id ?? 'new'}" class={LABEL}>
        What the guest is given
      </Field.FieldLabel>
      <Textarea
        id="description-{offer?.id ?? 'new'}"
        name="description"
        rows={2}
        value={offer?.description ?? ''}
        {placeholder}
        required
        class={TEXTAREA}
      />
      <Field.FieldDescription class={HINT}>
        Shown to guests exactly as written. Changing it changes what new guests receive. Gifts
        already sent keep the wording they were sent with.
      </Field.FieldDescription>
    </Field.Field>
    <Field.Field>
      <Field.FieldLabel for="promoCode-{offer?.id ?? 'new'}" class={LABEL}>
        Promo code
      </Field.FieldLabel>
      <Input
        id="promoCode-{offer?.id ?? 'new'}"
        name="promoCode"
        value={offer?.promoCode ?? ''}
        maxlength={16}
        placeholder="BOGOPIZZA"
        class="{INPUT} w-48 font-mono tracking-[0.1em] uppercase"
      />
      <Field.FieldDescription class={HINT}>
        Optional: the code guests enter at your ordering checkout{showRedemptions
          ? ', or that your staff key into the till'
          : ''}. Printed beside this offer in the message and on its ticket; leave it empty to send
        the link alone.
      </Field.FieldDescription>
    </Field.Field>
    {#if showLink}
      <Field.Field>
        <Field.FieldLabel for="orderingUrl-{offer?.id ?? 'new'}" class={LABEL}
          >Link</Field.FieldLabel
        >
        <Input
          id="orderingUrl-{offer?.id ?? 'new'}"
          name="orderingUrl"
          type="url"
          value={offer?.orderingUrl ?? ''}
          placeholder="https://order.yourrestaurant.com/tiramisu"
          class={INPUT}
        />
        <Field.FieldDescription class={HINT}>
          Optional: where this offer's online button lands, such as the item's own page or a link
          that applies the discount. Leave it empty to use your ordering site. Gifts already sent
          keep the link they were sent with.
        </Field.FieldDescription>
      </Field.Field>
    {/if}
  </Field.FieldGroup>
{/snippet}

<section class="flex flex-col gap-4 {CARD}">
  <div>
    <h3 class={CARD_TITLE}>{plural ? 'The offers' : 'The offer'}</h3>
    <p class="mt-1 {HINT}">
      {#if plural}
        Every guest who joins picks one of these: a ticket each, in this order, until they choose.
        Up to {maxOffers}; retire one to make room.
      {:else}
        What every message above hands the guest. It is the same offer in all of them.
      {/if}
    </p>
  </div>

  <ol class="flex flex-col">
    {#each offers as offer, index (offer.id)}
      <li class="flex flex-wrap items-center gap-x-3.5 gap-y-3 {ROW}">
        {#if plural}
          <span class="w-8 shrink-0 font-display text-3xl text-muted-foreground" aria-hidden="true">
            {index + 1}
          </span>
        {/if}

        <div class="min-w-48 flex-1">
          <p class="text-base leading-snug font-bold">{offer.description}</p>
          <div class="mt-1.5 flex flex-wrap items-center gap-2.5 text-[13px] text-muted-foreground">
            {#if offer.promoCode}
              <span class={CODE_CHIP}>{offer.promoCode}</span>
            {:else}
              <span>No checkout code, link only</span>
            {/if}
            {#if showLink && offer.orderingUrl}
              <span>Opens {host(offer.orderingUrl)}</span>
            {:else if showRedemptions && !showLink}
              <span>Opens the in-store ticket</span>
            {/if}
          </div>
        </div>

        <div class="flex shrink-0 items-center gap-1.5">
          {#if plural && offers.length > 1}
            <!-- The direction is posted, not the position, so a stale page cannot misplace an offer. -->
            <form method="post" action="?/moveOffer" use:enhance={track('Order saved.')}>
              <input type="hidden" name="templateId" value={offer.id} />
              <input type="hidden" name="direction" value="up" />
              <Button
                type="submit"
                variant="ghost"
                size="icon"
                class="text-muted-foreground"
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
                class="text-muted-foreground"
                disabled={index === offers.length - 1}
                aria-label="Move down"
              >
                <ChevronDownIcon />
              </Button>
            </form>
          {/if}

          <Button
            type="button"
            variant="outline"
            size="cta-sm"
            class={OUTLINE_BTN}
            aria-expanded={editing === offer.id}
            onclick={() => (editing = editing === offer.id ? null : offer.id)}
          >
            {editing === offer.id ? 'Close' : 'Edit'}
          </Button>

          {#if plural && offers.length > 1}
            <!-- The submit lives inside the dialog's own form: Content is portalled,
                 so a button in there is in no form that wraps the dialog. -->
            <AlertDialog.Root
              open={confirming === offer.id}
              onOpenChange={(open) => (confirming = open ? offer.id : null)}
            >
              <AlertDialog.Trigger>
                {#snippet child({ props })}
                  <Button {...props} variant="outline" size="cta-sm" class={OUTLINE_BTN}>
                    Retire
                  </Button>
                {/snippet}
              </AlertDialog.Trigger>
              <AlertDialog.Content class={DIALOG}>
                <AlertDialog.Header class={DIALOG_HEAD}>
                  <AlertDialog.Title class={DIALOG_TITLE}>Retire this offer?</AlertDialog.Title>
                  <AlertDialog.Description class={DIALOG_TEXT}>
                    Guests who join from now on get the other {offers.length - 1}, not this one.
                    Gifts already sent keep working, its figures stay on this page, and you can put
                    it back whenever you like.
                  </AlertDialog.Description>
                </AlertDialog.Header>
                <AlertDialog.Footer class={DIALOG_FOOT}>
                  <AlertDialog.Cancel size="cta-sm" class={OUTLINE_BTN}>
                    Keep sending it
                  </AlertDialog.Cancel>
                  <form
                    method="post"
                    action="?/retireOffer"
                    use:enhance={track('Offer retired. New guests get the rest.', {
                      closes: true
                    })}
                  >
                    <input type="hidden" name="templateId" value={offer.id} />
                    <AlertDialog.Action
                      type="submit"
                      variant="ghost"
                      size="cta-sm"
                      class={CHARCOAL_BTN}
                    >
                      Retire it
                    </AlertDialog.Action>
                  </form>
                </AlertDialog.Footer>
              </AlertDialog.Content>
            </AlertDialog.Root>
          {/if}
        </div>

        {#if editing === offer.id}
          <form
            method="post"
            action="?/saveOffer"
            class="w-full"
            use:enhance={track('Offer saved. New guests get the new wording.', {
              collapses: true
            })}
          >
            <input type="hidden" name="templateId" value={offer.id} />
            {@render fields(offer)}
            <div class="mt-4 flex gap-2.5">
              <Button type="submit" variant="ghost" size="cta-sm" class={CHARCOAL_BTN}>
                Save offer
              </Button>
              <Button
                type="button"
                variant="outline"
                size="cta-sm"
                class={OUTLINE_BTN}
                onclick={() => (editing = null)}
              >
                Cancel
              </Button>
            </div>
          </form>
        {/if}
      </li>
    {/each}
  </ol>

  {#if plural && canAdd}
    <div>
      <Dialog.Root
        bind:open={addOpen}
        onOpenChange={(open) => {
          if (open) addError = null;
        }}
      >
        <Dialog.Trigger>
          {#snippet child({ props })}
            <Button {...props} variant="outline" size="cta-sm" class={OUTLINE_BTN}>
              Another {label.toLowerCase()}
            </Button>
          {/snippet}
        </Dialog.Trigger>
        <Dialog.Content class={DIALOG}>
          <Dialog.Header class={DIALOG_HEAD}>
            <Dialog.Title class={DIALOG_TITLE}>Another {label.toLowerCase()}</Dialog.Title>
            <Dialog.Description class={DIALOG_TEXT}>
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
            <Dialog.Footer class="{DIALOG_FOOT} mt-6">
              <Dialog.Close>
                {#snippet child({ props })}
                  <Button
                    {...props}
                    type="button"
                    variant="outline"
                    size="cta-sm"
                    class={OUTLINE_BTN}
                  >
                    Cancel
                  </Button>
                {/snippet}
              </Dialog.Close>
              <Button type="submit" variant="ghost" size="cta-sm" class={CHARCOAL_BTN}>
                Add offer
              </Button>
            </Dialog.Footer>
          </form>
        </Dialog.Content>
      </Dialog.Root>
    </div>
  {/if}

  {#if plural && retired.length}
    <section class="border-t border-dashed border-border pt-4">
      <h4 class="text-sm font-bold text-muted-foreground">Retired</h4>
      <ul class="mt-2 flex flex-col">
        {#each retired as offer (offer.id)}
          <li class="flex items-center gap-3 text-sm text-muted-foreground {ROW}">
            <span class="min-w-0 flex-1 truncate line-through">{offer.description}</span>
            <form method="post" action="?/restoreOffer" use:enhance={track('Offer restored.')}>
              <input type="hidden" name="templateId" value={offer.id} />
              <Button type="submit" variant="outline" size="cta-sm" class={OUTLINE_BTN}>
                <UndoIcon />
                Send it again
              </Button>
            </form>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</section>

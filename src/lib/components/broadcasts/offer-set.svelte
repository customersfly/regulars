<script lang="ts">
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import { hostOf } from '$lib/utils';
  import { redeemsInStore, redeemsOnline, type Redemption } from '$lib/redemption';
  import { Button } from '$lib/components/ui/button';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Card from '$lib/components/ui/card';
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
  import ChevronUpIcon from '@lucide/svelte/icons/chevron-up';
  import UndoIcon from '@lucide/svelte/icons/undo-2';
  import OfferDialog from './offer-dialog.svelte';
  import type { SubmitFunction } from '@sveltejs/kit';
  import type { AutomationTemplate } from '$lib/server/automations';

  /**
   * The offers one automation sends, in the order a guest is shown them.
   * Offers are retired, never deleted: issued gifts point at them.
   */
  let {
    offers,
    retired,
    canAdd,
    maxOffers,
    redemption,
    placeholder,
    label
  }: {
    offers: AutomationTemplate[];
    retired: AutomationTemplate[];
    canAdd: boolean;
    maxOffers: number;
    redemption: Redemption;
    placeholder: string;
    /** What these are called here, e.g. "Welcome offer". */
    label: string;
  } = $props();

  let plural = $derived(maxOffers > 1);
  let online = $derived(redeemsOnline(redemption));
  // Which offer's retirement is being confirmed, by id.
  let retiring = $state<string | null>(null);

  /** Posts a small form, toasts on success; a refusal lands in the page's alert. */
  function toastOn(success: string, done?: () => void): SubmitFunction {
    return () =>
      async ({ result, update }) => {
        await update({ reset: false });
        if (result.type !== 'success') return;
        done?.();
        toast.success(success);
      };
  }
</script>

<!-- The direction is posted, not the position, so a stale page cannot misplace an offer. -->
{#snippet move(offer: AutomationTemplate, direction: 'up' | 'down', disabled: boolean)}
  <form method="post" action="?/moveOffer" use:enhance={toastOn('Order saved.')}>
    <input type="hidden" name="templateId" value={offer.id} />
    <input type="hidden" name="direction" value={direction} />
    <Button
      type="submit"
      variant="ghost"
      size="icon-lg"
      class="text-muted-foreground"
      {disabled}
      aria-label="Move “{offer.description}” {direction}"
    >
      {#if direction === 'up'}<ChevronUpIcon />{:else}<ChevronDownIcon />{/if}
    </Button>
  </form>
{/snippet}

<Card.Root class="gap-4 [--card-spacing:--spacing(6)]">
  <Card.Header>
    <Card.Title class="text-xl font-bold tracking-tight">
      {plural ? 'The offers' : 'The offer'}
    </Card.Title>
    <Card.Description class="text-[13px] leading-snug">
      {#if plural}
        Every guest who joins picks one of these: a ticket each, in this order, until they choose.
        Up to {maxOffers}; retire one to make room.
      {:else}
        What every message below hands the guest. It is the same offer in all of them.
      {/if}
    </Card.Description>
  </Card.Header>

  <Card.Content class="flex flex-col gap-4">
    <ol class="flex flex-col divide-y divide-muted">
      {#each offers as offer, index (offer.id)}
        <li class="flex flex-wrap items-center gap-x-3.5 gap-y-3 py-3.5">
          {#if plural}
            <span
              class="w-8 shrink-0 font-display text-3xl text-muted-foreground"
              aria-hidden="true"
            >
              {index + 1}
            </span>
          {/if}

          <div class="min-w-48 flex-1">
            <p class="text-base leading-snug font-bold">{offer.description}</p>
            <p class="mt-1.5 flex flex-wrap items-center gap-2.5 text-[13px] text-muted-foreground">
              {#if offer.promoCode}
                <span
                  class="rounded-lg border-2 border-dashed border-border px-2 py-1 font-mono text-xs tracking-[0.1em] text-foreground uppercase"
                >
                  {offer.promoCode}
                </span>
              {:else}
                <span>No checkout code, link only</span>
              {/if}
              {#if online && offer.orderingUrl}
                <span>Opens {hostOf(offer.orderingUrl)}</span>
              {:else if !online && redeemsInStore(redemption)}
                <span>Opens the in-store ticket</span>
              {/if}
            </p>
          </div>

          <div class="flex shrink-0 items-center gap-1.5">
            {#if plural && offers.length > 1}
              {@render move(offer, 'up', index === 0)}
              {@render move(offer, 'down', index === offers.length - 1)}
            {/if}

            <OfferDialog
              action="?/saveOffer"
              title="Edit this offer"
              description="New guests get the new wording. Guests already sent it keep theirs."
              {redemption}
              {offer}
              {placeholder}
              submitLabel="Save offer"
              onsaved={() => toast.success('Offer saved. New guests get the new wording.')}
            >
              {#snippet trigger(props)}
                <Button
                  {...props}
                  variant="cta-outline"
                  size="cta-sm"
                  aria-label="Edit “{offer.description}”"
                >
                  Edit
                </Button>
              {/snippet}
            </OfferDialog>

            {#if plural && offers.length > 1}
              <AlertDialog.Root
                open={retiring === offer.id}
                onOpenChange={(open) => (retiring = open ? offer.id : null)}
              >
                <AlertDialog.Trigger>
                  {#snippet child({ props })}
                    <Button
                      {...props}
                      variant="cta-outline"
                      size="cta-sm"
                      aria-label="Retire “{offer.description}”"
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
                    <AlertDialog.Cancel variant="cta-outline" size="cta-sm">
                      Keep sending it
                    </AlertDialog.Cancel>
                    <!-- Content is portalled, so the submit needs a form of its own in here. -->
                    <form
                      method="post"
                      action="?/retireOffer"
                      use:enhance={toastOn(
                        'Offer retired. New guests get the rest.',
                        () => (retiring = null)
                      )}
                    >
                      <input type="hidden" name="templateId" value={offer.id} />
                      <AlertDialog.Action type="submit" variant="cta-charcoal" size="cta-sm">
                        Retire it
                      </AlertDialog.Action>
                    </form>
                  </AlertDialog.Footer>
                </AlertDialog.Content>
              </AlertDialog.Root>
            {/if}
          </div>
        </li>
      {/each}
    </ol>

    {#if plural && canAdd}
      <div>
        <OfferDialog
          action="?/addOffer"
          title="Another {label.toLowerCase()}"
          description="Guests who join from now on get this as well as the {offers.length} above."
          {redemption}
          {placeholder}
          submitLabel="Add offer"
          onsaved={() => toast.success('Offer added. New guests get it from now on.')}
        >
          {#snippet trigger(props)}
            <Button {...props} variant="cta-outline" size="cta-sm">
              Another {label.toLowerCase()}
            </Button>
          {/snippet}
        </OfferDialog>
      </div>
    {/if}

    {#if plural && retired.length}
      <section class="border-t border-dashed border-border pt-4">
        <h3 class="text-sm font-bold text-muted-foreground">Retired</h3>
        <ul class="mt-2 flex flex-col divide-y divide-muted">
          {#each retired as offer (offer.id)}
            <li class="flex items-center gap-3 py-3 text-sm text-muted-foreground">
              <span class="min-w-0 flex-1 truncate line-through">{offer.description}</span>
              <form method="post" action="?/restoreOffer" use:enhance={toastOn('Offer restored.')}>
                <input type="hidden" name="templateId" value={offer.id} />
                <Button
                  type="submit"
                  variant="cta-outline"
                  size="cta-sm"
                  aria-label="Send it again: “{offer.description}”"
                >
                  <UndoIcon data-icon="inline-start" />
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

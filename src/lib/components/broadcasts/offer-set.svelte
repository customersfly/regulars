<script lang="ts">
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import { hostOf } from '#lib/utils.js';
  import { redeemsInStore, redeemsOnline, type Redemption } from '#lib/redemption.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
  import ArchiveIcon from '@lucide/svelte/icons/archive';
  import ArrowDownIcon from '@lucide/svelte/icons/arrow-down';
  import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
  import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
  import UndoIcon from '@lucide/svelte/icons/undo-2';
  import OfferDialog from './offer-dialog.svelte';
  import type { SubmitFunction } from '$app/forms';
  import type { AutomationTemplate } from '#lib/server/automations.js';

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
    label,
    title
  }: {
    offers: AutomationTemplate[];
    retired: AutomationTemplate[];
    canAdd: boolean;
    maxOffers: number;
    redemption: Redemption;
    placeholder: string;
    /** What these are called here, e.g. "Welcome offer". */
    label: string;
    /** The card's title, where the page calls its offer something else ("The reward"). */
    title?: string;
  } = $props();

  let plural = $derived(maxOffers > 1);
  let online = $derived(redeemsOnline(redemption));
  // Which offer's retirement is being confirmed, by id.
  let retiring = $state<string | null>(null);
  // Which offer has a form on its way (a move, a retirement, a restore), by id.
  let busy = $state<string | null>(null);
  // The move forms, by offer and direction, so the row's menu can submit them.
  let moves: Record<string, HTMLFormElement | undefined> = $state({});

  /** Posts a small form, marks its offer busy, toasts on success; a refusal lands in the page's alert. */
  function toastOn(id: string, success: string, done?: () => void): SubmitFunction {
    return () => {
      busy = id;
      return async ({ result, update }) => {
        await update({ reset: false });
        busy = null;
        if (result.type !== 'success') return;
        done?.();
        toast.success(success);
      };
    };
  }
</script>

<!-- The direction is posted, not the position, so a stale page cannot misplace an
     offer. The forms have no button of their own: the row's menu submits them. -->
{#snippet move(offer: AutomationTemplate, direction: 'up' | 'down')}
  <form
    method="post"
    action="?/moveOffer"
    class="hidden"
    bind:this={moves[`${offer.id}:${direction}`]}
    use:enhance={toastOn(offer.id, 'Order saved.')}
  >
    <input type="hidden" name="templateId" value={offer.id} />
    <input type="hidden" name="direction" value={direction} />
  </form>
{/snippet}

<Card.Root class="gap-4 [--card-spacing:--spacing(6)]">
  <Card.Header>
    <Card.Title level={3}>
      {title ?? (plural ? 'The offers' : 'The offer')}
    </Card.Title>
    <Card.Description class="text-caption leading-snug text-pretty">
      {#if plural}
        Every guest who joins picks one of these: a ticket each, in this order, until they choose.
        Up to {maxOffers}; retire one to make room.
      {:else}
        What every message below hands the guest. It is the same in all of them.
      {/if}
    </Card.Description>
  </Card.Header>

  <Card.Content class="flex flex-col gap-4">
    <ol class="flex flex-col divide-y divide-muted">
      {#each offers as offer, index (offer.id)}
        <!-- Below `sm` the controls drop under the title, indented to it, so the
             title keeps the row's width instead of breaking word by word. -->
        <li
          class="flex flex-wrap items-start gap-x-3 gap-y-2.5 py-3.5 sm:flex-nowrap sm:items-center sm:gap-x-3.5"
        >
          {#if plural}
            <span
              class="w-7 shrink-0 font-display text-3xl text-muted-foreground tabular-nums sm:w-8"
              aria-hidden="true"
            >
              {index + 1}
            </span>
          {/if}

          <div class="min-w-0 flex-1 basis-0">
            <p class="text-base leading-snug font-bold text-pretty">{offer.description}</p>
            <p
              class="mt-1.5 flex flex-wrap items-center gap-2.5 text-caption text-muted-foreground"
            >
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

          <!-- Edit stays in view; the rarer moves sit in one small menu. -->
          <div
            class={['flex shrink-0 items-center gap-1 max-sm:basis-full', plural && 'max-sm:ps-10']}
          >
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
              {@render move(offer, 'up')}
              {@render move(offer, 'down')}
              <DropdownMenu.Root>
                <DropdownMenu.Trigger>
                  {#snippet child({ props })}
                    <Button
                      {...props}
                      variant="ghost"
                      class="size-11 text-muted-foreground"
                      pending={busy === offer.id}
                      aria-label="More for “{offer.description}”"
                    >
                      {#if busy === offer.id}<Spinner />{:else}<EllipsisIcon />{/if}
                    </Button>
                  {/snippet}
                </DropdownMenu.Trigger>
                <DropdownMenu.Content align="end">
                  <DropdownMenu.Group>
                    <DropdownMenu.Item
                      disabled={index === 0 || busy === offer.id}
                      onSelect={() => moves[`${offer.id}:up`]?.requestSubmit()}
                    >
                      <ArrowUpIcon />
                      Move up
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      disabled={index === offers.length - 1 || busy === offer.id}
                      onSelect={() => moves[`${offer.id}:down`]?.requestSubmit()}
                    >
                      <ArrowDownIcon />
                      Move down
                    </DropdownMenu.Item>
                  </DropdownMenu.Group>
                  <DropdownMenu.Separator />
                  <DropdownMenu.Group>
                    <!-- While a change to this offer is posting, nothing here can post another. -->
                    <DropdownMenu.Item
                      disabled={busy === offer.id}
                      onSelect={() => (retiring = offer.id)}
                    >
                      <ArchiveIcon />
                      Retire…
                    </DropdownMenu.Item>
                  </DropdownMenu.Group>
                </DropdownMenu.Content>
              </DropdownMenu.Root>

              <AlertDialog.Root
                open={retiring === offer.id}
                onOpenChange={(open) => (retiring = open ? offer.id : null)}
              >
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
                        offer.id,
                        'Offer retired. New guests get the rest.',
                        () => (retiring = null)
                      )}
                    >
                      <input type="hidden" name="templateId" value={offer.id} />
                      <AlertDialog.Action
                        type="submit"
                        variant="cta-charcoal"
                        size="cta-sm"
                        disabled={busy === offer.id}
                      >
                        {#if busy === offer.id}<Spinner data-icon="inline-start" />{/if}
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
        <h4 class="text-sm font-bold text-muted-foreground">Retired</h4>
        <ul class="mt-2 flex flex-col divide-y divide-muted">
          {#each retired as offer (offer.id)}
            <li class="flex items-center gap-3 py-3 text-sm text-muted-foreground">
              <span class="min-w-0 flex-1 truncate line-through">{offer.description}</span>
              <form
                method="post"
                action="?/restoreOffer"
                use:enhance={toastOn(offer.id, 'Offer restored.')}
              >
                <input type="hidden" name="templateId" value={offer.id} />
                <Button
                  type="submit"
                  variant="cta-outline"
                  size="cta-sm"
                  pending={busy === offer.id}
                  aria-label="Send it again: “{offer.description}”"
                >
                  {#if busy === offer.id}
                    <Spinner data-icon="inline-start" />
                  {:else}
                    <UndoIcon data-icon="inline-start" />
                  {/if}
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

<script lang="ts">
  import type { RemoteForm, RemoteFormInput } from '$app/server';
  import { toast } from 'svelte-sonner';
  import { formIssue, succeeded } from '#lib/remote-forms.js';
  import { hostOf } from '#lib/utils.js';
  import { redeemsInStore, redeemsOnline, type Redemption } from '#lib/redemption.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import ArchiveIcon from '@lucide/svelte/icons/archive';
  import ArrowDownIcon from '@lucide/svelte/icons/arrow-down';
  import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
  import UndoIcon from '@lucide/svelte/icons/undo-2';
  import OfferDialog, { type OfferForm } from './offer-dialog.svelte';
  import type { AutomationTemplate } from '#lib/server/automations.js';

  type Done = { ok: true };
  /** A form about one offer, which `.for(offer.id)` posts as its `id`. */
  type RowForm<Input extends RemoteFormInput = { id: string }> = Pick<
    RemoteForm<Input, Done>,
    'for'
  >;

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
    title,
    forms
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
    /** The page's offer-set forms: adding one, and those taking an offer's id. */
    forms: {
      add: OfferForm<Done>;
      save: { for(id: string): OfferForm<Done> };
      move: RowForm<{ id: string; direction: 'up' | 'down' }>;
      retire: RowForm;
      restore: RowForm;
    };
  } = $props();

  let plural = $derived(maxOffers > 1);
  let online = $derived(redeemsOnline(redemption));
  // Which offer's retirement is being confirmed, by id.
  let retiring = $state<string | null>(null);
  // The move buttons, by offer and direction, so the row's menu can press them.
  let moves: Record<string, HTMLButtonElement | undefined> = $state({});

  /** Presses an offer's hidden move button, which posts its direction. */
  function move(id: string, direction: 'up' | 'down') {
    const button = moves[`${id}:${direction}`];
    button?.form?.requestSubmit(button);
  }

  /** Posts a small form and toasts on success; a refusal is shown beside the offer. */
  function toastOn(success: string, done?: () => void) {
    return async (form: Parameters<typeof succeeded>[0]) => {
      if (!(await succeeded(form))) return;
      done?.();
      toast.success(success);
    };
  }
</script>

<!-- The direction is posted, not the position, so a stale page cannot misplace an
     offer. The form is hidden: the row's menu presses its buttons. -->
{#snippet moveForm(offer: AutomationTemplate, form: ReturnType<typeof forms.move.for>)}
  <form {...form.enhance(toastOn('Order saved.'))} class="hidden">
    {#each ['up', 'down'] as const as direction (direction)}
      <button
        bind:this={moves[`${offer.id}:${direction}`]}
        {...form.fields.direction.as('submit', direction)}
      >
        Move {direction}
      </button>
    {/each}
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
        {@const moving = forms.move.for(offer.id)}
        {@const retire = forms.retire.for(offer.id)}
        <!-- While a change to this offer is posting, nothing in its menu can post another. -->
        {@const busy = moving.pending > 0 || retire.pending > 0}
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
            {#if formIssue(moving)}
              <Field.FieldError role="alert" class="mt-1.5">{formIssue(moving)}</Field.FieldError>
            {/if}
          </div>

          <!-- Edit stays in view; the rarer moves sit in one small menu. -->
          <div
            class={['flex shrink-0 items-center gap-1 max-sm:basis-full', plural && 'max-sm:ps-10']}
          >
            <OfferDialog
              form={forms.save.for(offer.id)}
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
              {@render moveForm(offer, moving)}
              <DropdownMenu.Root>
                <DropdownMenu.Trigger>
                  {#snippet child({ props })}
                    <Button
                      {...props}
                      variant="ghost"
                      class="size-11 text-muted-foreground"
                      pending={busy}
                      aria-label="More for “{offer.description}”"
                    >
                      {#if busy}<Spinner />{:else}<EllipsisIcon />{/if}
                    </Button>
                  {/snippet}
                </DropdownMenu.Trigger>
                <DropdownMenu.Content align="end">
                  <DropdownMenu.Group>
                    <DropdownMenu.Item
                      disabled={index === 0 || busy}
                      onSelect={() => move(offer.id, 'up')}
                    >
                      <ArrowUpIcon />
                      Move up
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      disabled={index === offers.length - 1 || busy}
                      onSelect={() => move(offer.id, 'down')}
                    >
                      <ArrowDownIcon />
                      Move down
                    </DropdownMenu.Item>
                  </DropdownMenu.Group>
                  <DropdownMenu.Separator />
                  <DropdownMenu.Group>
                    <DropdownMenu.Item disabled={busy} onSelect={() => (retiring = offer.id)}>
                      <ArchiveIcon />
                      Retire…
                    </DropdownMenu.Item>
                  </DropdownMenu.Group>
                </DropdownMenu.Content>
              </DropdownMenu.Root>

              <AlertDialog.Root
                open={retiring === offer.id}
                onOpenChange={(open) => {
                  retiring = open ? offer.id : null;
                  // Reopened, it asks afresh rather than repeating a refusal.
                  if (!open) retire.element?.reset();
                }}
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
                  {#if formIssue(retire)}
                    <Alert.Root variant="destructive">
                      <CircleAlertIcon />
                      <Alert.Description>{formIssue(retire)}</Alert.Description>
                    </Alert.Root>
                  {/if}
                  <AlertDialog.Footer>
                    <AlertDialog.Cancel variant="cta-outline" size="cta-sm">
                      Keep sending it
                    </AlertDialog.Cancel>
                    <!-- Content is portalled, so the submit needs a form of its own in here. -->
                    <form
                      {...retire.enhance(
                        toastOn('Offer retired. New guests get the rest.', () => (retiring = null))
                      )}
                    >
                      <AlertDialog.Action
                        type="submit"
                        variant="cta-charcoal"
                        size="cta-sm"
                        disabled={busy}
                      >
                        {#if busy}<Spinner data-icon="inline-start" />{/if}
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
          form={forms.add}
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
            {@const restore = forms.restore.for(offer.id)}
            <li class="flex items-center gap-3 py-3 text-sm text-muted-foreground">
              <div class="min-w-0 flex-1">
                <span class="block truncate line-through">{offer.description}</span>
                {#if formIssue(restore)}
                  <Field.FieldError role="alert" class="mt-1.5"
                    >{formIssue(restore)}</Field.FieldError
                  >
                {/if}
              </div>
              <form {...restore.enhance(toastOn('Offer restored.'))}>
                <Button
                  type="submit"
                  variant="cta-outline"
                  size="cta-sm"
                  pending={restore.pending > 0}
                  aria-label="Send it again: “{offer.description}”"
                >
                  {#if restore.pending > 0}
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

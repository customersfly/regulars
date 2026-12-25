<script lang="ts">
  import { toast } from 'svelte-sonner';
  import { countOf, formatCount } from '#lib/format.js';
  import { redeemsOnline, type Redemption } from '#lib/redemption.js';
  import { formIssue } from '#lib/components/admin/issues.js';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
  import { Badge } from '#lib/components/ui/badge/index.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import ArchiveIcon from '@lucide/svelte/icons/archive';
  import ArrowDownIcon from '@lucide/svelte/icons/arrow-down';
  import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
  import UndoIcon from '@lucide/svelte/icons/undo-2';
  import GiftDialog from './gift-dialog.svelte';
  import { addGift, editGift, moveGift, restoreGift, retireGift } from './gifts.remote';

  interface Gift {
    id: string;
    name: string;
    description: string;
    promoCode: string | null;
    orderingUrl: string | null;
    retiredAt: Date | null;
    /** How it has done, where the set has figures: offered, chosen, used. */
    issued?: number;
    picked?: number;
    used?: number;
  }

  /**
   * A set of gifts: an automation's, which guests are shown in this order, or the library
   * broadcasts attach from. Gifts are retired, never deleted: issued offers point at them.
   */
  let {
    gifts,
    set,
    slug,
    limit,
    redemption,
    named = false,
    label,
    placeholder,
    usedWord,
  }: {
    /** Live and retired, live first. */
    gifts: Gift[];
    /** The automation's campaign id, or `LIBRARY`. */
    set: string;
    slug: string;
    /** Live gifts the set may hold; null for the library. */
    limit: number | null;
    redemption: Redemption;
    named?: boolean;
    /** What one gift is called here, e.g. "welcome gift". */
    label: string;
    placeholder?: string;
    /** Completes "N ..." for a used gift: the restaurant's use wording. */
    usedWord: string;
  } = $props();

  let live = $derived(gifts.filter((g) => g.retiredAt === null));
  let retired = $derived(gifts.filter((g) => g.retiredAt !== null));
  let ordered = $derived(limit !== null && limit > 1);
  let canAdd = $derived(limit === null || live.length < limit);
  let online = $derived(redeemsOnline(redemption));
  // Which gift's retirement is being confirmed, by id.
  let retiring = $state<string | null>(null);
  // The hidden move buttons, so a menu item can press one.
  let moves: Record<string, HTMLButtonElement | undefined> = $state({});

  function move(id: string, direction: 'up' | 'down') {
    const button = moves[`${id}:${direction}`];
    button?.form?.requestSubmit(button);
  }

  // "Chosen" only where it says something "used" does not: once every pick is used it repeats it.
  function figures(gift: Gift) {
    const used = gift.used ?? 0;
    const picked = gift.picked ?? 0;
    return [
      `Offered ${formatCount(gift.issued ?? 0)}`,
      ordered && picked !== used ? `chosen ${formatCount(picked)}` : '',
      `${formatCount(used)} ${usedWord}`,
    ]
      .filter(Boolean)
      .join(' · ');
  }

  const host = (url: string) => {
    try {
      return new URL(url).host;
    } catch {
      return url;
    }
  };
</script>

<div class="flex flex-col gap-4">
  {#if live.length === 0}
    <p class="text-small text-muted-foreground">
      Nothing here yet. Add a {label} and any one-off campaign can carry it.
    </p>
  {/if}
  <ol class="flex flex-col divide-y divide-muted">
    {#each live as gift, index (gift.id)}
      {const moving = $derived(moveGift.for(gift.id))}
      {const retire = $derived(retireGift.for(gift.id))}
      {const busy = $derived(moving.pending > 0 || retire.pending > 0)}
      <li
        class="flex flex-wrap items-start gap-x-3 gap-y-2.5 py-3.5 sm:flex-nowrap sm:items-center sm:gap-x-3.5"
      >
        {#if ordered}
          <span
            class="w-7 shrink-0 font-display text-3xl text-muted-foreground tabular-nums"
            aria-hidden="true"
          >
            {index + 1}
          </span>
        {/if}
        <div class="min-w-0 flex-1 basis-0">
          {#if named}<p class="text-caption font-bold text-muted-foreground">{gift.name}</p>{/if}
          <p class="text-base leading-snug font-bold text-pretty">{gift.description}</p>
          <p class="mt-1.5 flex flex-wrap items-center gap-2.5 text-caption text-muted-foreground">
            {#if gift.promoCode}
              <span
                class="rounded-lg border-2 border-dashed border-border px-2 py-1 font-mono text-xs tracking-[0.1em] text-foreground uppercase"
              >
                {gift.promoCode}
              </span>
            {:else}
              <span>No code</span>
            {/if}
            {#if online && gift.orderingUrl}<span>Opens {host(gift.orderingUrl)}</span>{/if}
            {#if gift.issued}
              <span class="tabular-nums">{figures(gift)}</span>
            {/if}
          </p>
          {#if formIssue(moving)}
            <Field.FieldError class="mt-1.5">{formIssue(moving)}</Field.FieldError>
          {/if}
        </div>

        <div
          class={['flex shrink-0 items-center gap-1 max-sm:basis-full', ordered && 'max-sm:ps-10']}
        >
          <GiftDialog
            form={editGift.for(gift.id)}
            {slug}
            title="Edit this {label}"
            description="Guests sent it from now on get the new words. A gift already sent keeps the words it went out with."
            {redemption}
            {named}
            {gift}
            {placeholder}
            submitLabel="Save gift"
            onsaved={() => toast.success('Gift saved. Guests get the new words from now on.')}
          >
            {#snippet trigger(props)}
              <Button
                {...props}
                variant="cta-outline"
                size="cta-sm"
                aria-label="Edit “{gift.description}”"
              >
                Edit
              </Button>
            {/snippet}
          </GiftDialog>

          <!-- The direction is posted, not a position. The menu presses these buttons. -->
          <form {...moving.enhance(async ({ submit }) => void (await submit()))} class="hidden">
            <input {...moving.fields.slug.as('hidden', slug)} />
            {#each ['up', 'down'] as const as direction (direction)}
              <button
                bind:this={moves[`${gift.id}:${direction}`]}
                {...moving.fields.direction.as('submit', direction)}
              >
                Move {direction}
              </button>
            {/each}
          </form>

          <!-- An automation never loses its last gift, so a single gift has nothing to retire. -->
          {#if (limit === null || live.length > 1) && !ordered}
            <!-- Retire is the only other action here, so it is a button, not a menu of one. -->
            <Button
              variant="cta-outline"
              size="cta-sm"
              pending={busy}
              disabled={busy}
              onclick={() => (retiring = gift.id)}
              aria-label="Retire “{gift.description}”"
            >
              {#if busy}<Spinner data-icon="inline-start" />{/if}
              Retire
            </Button>
          {/if}
          {#if limit === null || live.length > 1}
            {#if ordered}
              <DropdownMenu.Root>
                <DropdownMenu.Trigger>
                  {#snippet child({ props })}
                    <Button
                      {...props}
                      variant="ghost"
                      class="size-11 text-muted-foreground"
                      pending={busy}
                      aria-label="More for “{gift.description}”"
                    >
                      {#if busy}<Spinner />{:else}<EllipsisIcon />{/if}
                    </Button>
                  {/snippet}
                </DropdownMenu.Trigger>
                <DropdownMenu.Content align="end">
                  <DropdownMenu.Group>
                    <DropdownMenu.Item
                      disabled={index === 0 || busy}
                      onSelect={() => move(gift.id, 'up')}
                    >
                      <ArrowUpIcon />
                      Move up
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      disabled={index === live.length - 1 || busy}
                      onSelect={() => move(gift.id, 'down')}
                    >
                      <ArrowDownIcon />
                      Move down
                    </DropdownMenu.Item>
                  </DropdownMenu.Group>
                  <DropdownMenu.Separator />
                  <DropdownMenu.Group>
                    <DropdownMenu.Item disabled={busy} onSelect={() => (retiring = gift.id)}>
                      <ArchiveIcon />
                      Retire…
                    </DropdownMenu.Item>
                  </DropdownMenu.Group>
                </DropdownMenu.Content>
              </DropdownMenu.Root>
            {/if}

            <AlertDialog.Root
              open={retiring === gift.id}
              onOpenChange={(open) => {
                retiring = open ? gift.id : null;
                // Reopened, it asks afresh rather than repeating a refusal.
                if (!open) retire.element?.reset();
              }}
            >
              <AlertDialog.Content>
                <AlertDialog.Header>
                  <AlertDialog.Title>Retire this gift?</AlertDialog.Title>
                  <AlertDialog.Description>
                    {#if limit === null}
                      It stops being offered to new one-off campaigns. A campaign still carrying it
                      will not start until you choose another. Gifts already sent keep working.
                    {:else}
                      Guests from now on get the other {countOf(live.length - 1, 'gift')}, not this
                      one. Gifts already sent keep working, and you can put it back any time.
                    {/if}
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
                    Keep offering it
                  </AlertDialog.Cancel>
                  <!-- The content is portalled, so the submit needs a form of its own here. -->
                  <form
                    {...retire.enhance(async ({ submit }) => {
                      if (!(await submit())) return;
                      retiring = null;
                      toast.success('Gift retired.');
                    })}
                  >
                    <input {...retire.fields.slug.as('hidden', slug)} />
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

  {#if canAdd}
    <div>
      <GiftDialog
        form={addGift.for(set)}
        {slug}
        title="Add a {label}"
        description={
          limit === null
            ? 'Any one-off campaign can carry it, as many times as you like.'
            : `Guests from now on can choose it as well as the ${countOf(live.length, 'gift')} above.`
        }
        {redemption}
        {named}
        {placeholder}
        submitLabel="Add gift"
        onsaved={() => toast.success('Gift added.')}
      >
        {#snippet trigger(props)}
          <Button {...props} variant="cta-outline" size="cta-sm">Add a {label}</Button>
        {/snippet}
      </GiftDialog>
    </div>
  {:else if limit !== null && limit > 1}
    <p class="text-caption text-muted-foreground">
      A guest can choose from {limit} gifts at most. Retire one to add another.
    </p>
  {/if}

  {#if retired.length}
    <section class="border-t border-dashed border-border pt-4" aria-label="Retired gifts">
      <h4 class="text-sm font-bold text-muted-foreground">Retired</h4>
      <ul class="mt-2 flex flex-col divide-y divide-muted">
        {#each retired as gift (gift.id)}
          {const restore = $derived(restoreGift.for(gift.id))}
          <li class="flex flex-wrap items-center gap-3 py-3 text-sm text-muted-foreground">
            <div class="min-w-0 flex-1">
              <span class="block truncate line-through">{gift.description}</span>
              {#if formIssue(restore)}
                <Field.FieldError class="mt-1.5">{formIssue(restore)}</Field.FieldError>
              {/if}
            </div>
            <Badge variant="muted">Retired</Badge>
            <form
              {...restore.enhance(async ({ submit }) => {
                if (await submit()) toast.success('Gift put back.');
              })}
            >
              <input {...restore.fields.slug.as('hidden', slug)} />
              <Button
                type="submit"
                variant="cta-outline"
                size="cta-sm"
                pending={restore.pending > 0}
                aria-label="Put back “{gift.description}”"
              >
                {#if restore.pending > 0}
                  <Spinner data-icon="inline-start" />
                {:else}
                  <UndoIcon data-icon="inline-start" />
                {/if}
                Put it back
              </Button>
            </form>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</div>

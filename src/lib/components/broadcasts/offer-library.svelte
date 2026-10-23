<script lang="ts">
  import type { RemoteForm } from '$app/server';
  import { toast } from 'svelte-sonner';
  import { formIssue, succeeded } from '#lib/remote-forms.js';
  import { hostOf } from '#lib/utils.js';
  import type { Redemption } from '#lib/redemption.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import TicketIcon from '@lucide/svelte/icons/ticket';
  import TrashIcon from '@lucide/svelte/icons/trash';
  import OfferDialog, { type OfferForm } from './offer-dialog.svelte';
  import type { LibraryOffer } from '#lib/server/broadcasts.js';

  let {
    templates,
    redemption,
    forms
  }: {
    templates: LibraryOffer[];
    redemption: Redemption;
    /** The page's library forms: adding an offer, and deleting one by its `id`. */
    forms: {
      add: OfferForm<{ templateId: string }>;
      remove: Pick<RemoteForm<{ id: string }, { removed: true }>, 'for'>;
    };
  } = $props();

  // Which offer's delete is being confirmed, by id.
  let confirming = $state<string | null>(null);
</script>

<section class="flex flex-col gap-4">
  <div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
    <div>
      <h2 class="font-display text-3xl">Offer library</h2>
      <p class="mt-2 max-w-[62ch] text-small leading-relaxed text-muted-foreground">
        Offers a one-time campaign can attach. Your always-on offers live with their campaigns.
      </p>
    </div>

    <OfferDialog
      form={forms.add}
      title="New offer"
      description="Any one-time campaign can attach it, as many times as you like."
      {redemption}
      named
      submitLabel="Add offer"
      onsaved={() => toast.success('Offer added to your library.')}
    >
      {#snippet trigger(props)}
        <Button {...props} variant="cta-charcoal" size="cta-sm">Add offer</Button>
      {/snippet}
    </OfferDialog>
  </div>

  {#if templates.length}
    <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {#each templates as t (t.id)}
        {@const remove = forms.remove.for(t.id)}
        <Card.Root>
          <Card.Header>
            <Card.Title level={3}>{t.name}</Card.Title>
            <Card.Description>{t.description}</Card.Description>
          </Card.Header>
          <Card.Content
            class="flex flex-1 flex-col items-start gap-2 text-caption text-muted-foreground"
          >
            {#if t.promoCode}
              <span
                class="rounded-lg border-2 border-dashed border-border px-2 py-1 font-mono text-xs tracking-[0.1em] text-foreground uppercase"
              >
                {t.promoCode}
              </span>
            {:else}
              <span>No checkout code, link only</span>
            {/if}
            {#if t.orderingUrl}
              <span>Opens {hostOf(t.orderingUrl)}</span>
            {/if}
            {#if formIssue(remove)}
              <Field.FieldError role="alert">{formIssue(remove)}</Field.FieldError>
            {/if}
          </Card.Content>

          <!-- Says what it does: a corner cross reads as "dismiss". -->
          <AlertDialog.Root
            open={confirming === t.id}
            onOpenChange={(open) => (confirming = open ? t.id : null)}
          >
            <AlertDialog.Trigger>
              {#snippet child({ props })}
                <Button
                  {...props}
                  variant="ghost"
                  class="mx-(--card-spacing) -mt-1 h-9 self-start px-2 text-muted-foreground hover:text-destructive"
                  aria-label="Delete “{t.name}”"
                >
                  <TrashIcon data-icon="inline-start" />
                  Delete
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
                <AlertDialog.Cancel variant="cta-outline" size="cta-sm">Keep it</AlertDialog.Cancel>
                <!-- Content is portalled, so the submit needs a form of its own in here. -->
                <form
                  {...remove.enhance(async (form) => {
                    const removed = await succeeded(form);
                    confirming = null;
                    if (removed) toast.success(`“${t.name}” deleted.`);
                  })}
                >
                  <AlertDialog.Action
                    type="submit"
                    variant="destructive"
                    size="cta-sm"
                    class="font-bold"
                    disabled={remove.pending > 0}
                  >
                    {#if remove.pending > 0}<Spinner data-icon="inline-start" />{/if}
                    Delete it
                  </AlertDialog.Action>
                </form>
              </AlertDialog.Footer>
            </AlertDialog.Content>
          </AlertDialog.Root>
        </Card.Root>
      {/each}
    </div>
  {:else}
    <Card.Root class="items-center gap-3 px-6 py-10 text-center">
      <span
        class="flex size-12 items-center justify-center rounded-xl bg-foreground text-background"
        aria-hidden="true"
      >
        <TicketIcon class="size-5" />
      </span>
      <h3 class="text-small font-bold">No offers yet</h3>
      <p class="max-w-md text-small leading-relaxed text-muted-foreground">
        Add one to attach it to a one-time campaign: a free dessert, a second pizza, a drink on the
        house.
      </p>
    </Card.Root>
  {/if}
</section>

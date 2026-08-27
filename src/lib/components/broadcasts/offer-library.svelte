<script lang="ts">
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Textarea } from '$lib/components/ui/textarea';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Card from '$lib/components/ui/card';
  import * as Field from '$lib/components/ui/field';
  import TrashIcon from '@lucide/svelte/icons/trash-2';

  interface Template {
    id: string;
    name: string;
    description: string;
    promoCode: string | null;
    expiryDays: number | null;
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
</script>

<Card.Root>
  <Card.Header>
    <Card.Title class="text-base">Offer library</Card.Title>
    <Card.Description>
      Offers a one-time campaign can attach. Your welcome and birthday offers aren't here — each is edited
      on its own page, under Always on, since they belong to an automation rather than to any one
      send.
    </Card.Description>
  </Card.Header>
  <Card.Content class="flex flex-col gap-4">
    {#each templates as t (t.id)}
      <div class="flex items-start justify-between gap-3 rounded-lg border p-3">
        <div class="min-w-0">
          <p class="text-sm font-medium">{t.name}</p>
          <p class="text-sm text-muted-foreground">{t.description}</p>
          <p class="mt-1 text-xs text-muted-foreground">
            {t.promoCode ? `Checkout code ${t.promoCode}` : 'No checkout code — link only'}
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
              <Button {...props} variant="ghost" size="sm" aria-label="Delete {t.name}">
                <TrashIcon />
              </Button>
            {/snippet}
          </AlertDialog.Trigger>
          <AlertDialog.Content>
            <AlertDialog.Header>
              <AlertDialog.Title>Delete “{t.name}”?</AlertDialog.Title>
              <AlertDialog.Description>
                It stops being available to attach to a one-time campaign. Offers already sent to guests
                are unaffected and still work.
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
    {:else}
      <p class="text-sm text-muted-foreground">No offers yet. Add one to attach it to a one-time campaign.</p>
    {/each}

    <form method="post" action="?/addTemplate" use:enhance={track('Offer added to your library.')}>
      <Field.FieldGroup>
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
          <Field.FieldDescription>
            Shown to guests exactly as written.
          </Field.FieldDescription>
        </Field.Field>
        <Button type="submit" variant="outline" size="sm" class="w-fit">
          Add offer
        </Button>
      </Field.FieldGroup>
    </form>
  </Card.Content>
</Card.Root>

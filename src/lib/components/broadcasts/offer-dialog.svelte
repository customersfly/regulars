<script lang="ts">
  import { applyAction, enhance } from '$app/forms';
  import { refreshAll } from '$app/navigation';
  import { redeemsInStore, redeemsOnline, type Redemption } from '#lib/redemption.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import { Input } from '#lib/components/ui/input/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import { Textarea } from '#lib/components/ui/textarea/index.js';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import * as Dialog from '#lib/components/ui/dialog/index.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import type { SubmitFunction } from '$app/forms';
  import type { Snippet } from 'svelte';

  /**
   * Adding or editing one offer: a library offer, or one in an automation's
   * set. A refusal is shown in the dialog, which keeps what was typed; `form`
   * is never applied, so a page-level alert behind it stays as it was.
   */
  let {
    action,
    title,
    description,
    redemption,
    named = false,
    offer,
    placeholder = 'A free starter on your next visit',
    submitLabel,
    trigger,
    onsaved
  }: {
    action: string;
    title: string;
    description: string;
    /** The restaurant's doors: whether an offer has its own link, and what the code is for. */
    redemption: Redemption;
    /** Library offers carry an owner's label. */
    named?: boolean;
    /** The offer being edited; absent when adding. */
    offer?: {
      id: string;
      description: string;
      promoCode: string | null;
      orderingUrl: string | null;
    };
    placeholder?: string;
    submitLabel: string;
    trigger: Snippet<[Record<string, unknown>]>;
    /** After the page data has reloaded, with the action's answer. */
    onsaved?: (data: Record<string, unknown> | undefined) => void;
  } = $props();

  const id = $props.id();
  let open = $state(false);
  let pending = $state(false);
  let error = $state<string | null>(null);

  const submit: SubmitFunction = () => {
    pending = true;
    error = null;
    return async ({ result }) => {
      pending = false;
      if (result.type === 'success') {
        open = false;
        // Reloaded before `onsaved`: a select bound to the new id needs its option first.
        await refreshAll();
        onsaved?.(result.data);
      } else if (result.type === 'failure') {
        error = String(result.data?.message ?? 'That didn’t save. Try again.');
      } else if (result.type === 'redirect') {
        // A signed-out session is sent to log in.
        await applyAction(result);
      } else {
        error = 'That didn’t save. Try again.';
      }
    };
  };
</script>

<Dialog.Root
  bind:open
  onOpenChange={(opened) => {
    if (opened) error = null;
  }}
>
  <Dialog.Trigger>
    {#snippet child({ props })}
      {@render trigger(props)}
    {/snippet}
  </Dialog.Trigger>
  <!-- Portalled, so this form is never nested in a form around the trigger. -->
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>{title}</Dialog.Title>
      <Dialog.Description>{description}</Dialog.Description>
    </Dialog.Header>
    <form method="post" {action} use:enhance={submit}>
      {#if offer}
        <input type="hidden" name="templateId" value={offer.id} />
      {/if}
      <Field.FieldGroup>
        {#if error}
          <Alert.Root variant="destructive">
            <CircleAlertIcon />
            <Alert.Description>{error}</Alert.Description>
          </Alert.Root>
        {/if}
        {#if named}
          <Field.Field>
            <Field.FieldLabel for="{id}-name">Name</Field.FieldLabel>
            <Input id="{id}-name" name="name" placeholder="e.g. Slow Tuesday" required />
            <Field.FieldDescription>Your label, never shown to guests.</Field.FieldDescription>
          </Field.Field>
        {/if}
        <Field.Field>
          <Field.FieldLabel for="{id}-description">What the guest is given</Field.FieldLabel>
          <Textarea
            id="{id}-description"
            name="description"
            rows={2}
            value={offer?.description ?? ''}
            placeholder="e.g. {placeholder}"
            required
          />
          <Field.FieldDescription>
            Shown to guests exactly as written. Gifts already sent keep their wording.
          </Field.FieldDescription>
        </Field.Field>
        <Field.Field>
          <Field.FieldLabel for="{id}-code"
            >Promo code <span class="font-normal text-muted-foreground">(optional)</span
            ></Field.FieldLabel
          >
          <Input
            id="{id}-code"
            name="promoCode"
            value={offer?.promoCode ?? ''}
            maxlength={16}
            class="w-48 font-mono tracking-[0.1em] uppercase"
          />
          <Field.FieldDescription>
            The code guests enter at your ordering checkout{redeemsInStore(redemption)
              ? ', or that your staff key into the till'
              : ''}.
          </Field.FieldDescription>
        </Field.Field>
        {#if redeemsOnline(redemption)}
          <Field.Field>
            <Field.FieldLabel for="{id}-link"
              >Link <span class="font-normal text-muted-foreground">(optional)</span
              ></Field.FieldLabel
            >
            <Input
              id="{id}-link"
              name="orderingUrl"
              type="url"
              value={offer?.orderingUrl ?? ''}
              placeholder="e.g. https://order.yourrestaurant.com/tiramisu"
            />
            <Field.FieldDescription>
              Where this offer’s online button lands. Empty uses your ordering site.
            </Field.FieldDescription>
          </Field.Field>
        {/if}
      </Field.FieldGroup>
      <Dialog.Footer class="mt-6">
        <Dialog.Close>
          {#snippet child({ props })}
            <Button {...props} type="button" variant="cta-outline" size="cta-sm">Cancel</Button>
          {/snippet}
        </Dialog.Close>
        <Button type="submit" variant="cta-charcoal" size="cta-sm" {pending}>
          {#if pending}<Spinner data-icon="inline-start" />{/if}
          {submitLabel}
        </Button>
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>

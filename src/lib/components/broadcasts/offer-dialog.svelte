<script lang="ts" module>
  import type { RemoteForm, RemoteFormField, RemoteFormIssue } from '$app/server';

  type Field = RemoteFormField<string>;

  /**
   * What the dialog needs of the form that writes an offer: the library's
   * `addTemplate`, an automation's `addOffer`, or its `saveOffer.for(offer.id)`,
   * which posts the offer's id itself.
   */
  export interface OfferForm<Result> {
    readonly pending: number;
    readonly result: Result | undefined;
    readonly element: HTMLFormElement | null;
    readonly fields: {
      description: Field;
      promoCode: Field;
      orderingUrl: Field;
      name?: Field;
      allIssues(): RemoteFormIssue[] | undefined;
      /** Replaces what the instance holds for every field, element or none. */
      set(value: Record<string, string>): void;
    };
    enhance(
      callback: (form: {
        submit(): Promise<boolean>;
        readonly result: Result | undefined;
      }) => Promise<void>
    ): ReturnType<RemoteForm<void, Result>['enhance']>;
  }
</script>

<script lang="ts" generics="Result">
  import { tick } from 'svelte';
  import { formIssue, succeeded } from '#lib/remote-forms.js';
  import { redeemsInStore, redeemsOnline, type Redemption } from '#lib/redemption.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import { Input } from '#lib/components/ui/input/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import { Textarea } from '#lib/components/ui/textarea/index.js';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import * as Dialog from '#lib/components/ui/dialog/index.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import type { Snippet } from 'svelte';

  /**
   * Adding or editing one offer: a library offer, or one in an automation's
   * set. A refusal is shown in the dialog, which keeps what was typed, and
   * closing it clears both.
   */
  let {
    form,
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
    form: OfferForm<Result>;
    title: string;
    description: string;
    /** The restaurant's doors: whether an offer has its own link, and what the code is for. */
    redemption: Redemption;
    /** Library offers carry an owner's label (`form` then has a `name` field). */
    named?: boolean;
    /** The offer being edited; absent when adding. */
    offer?: {
      description: string;
      promoCode: string | null;
      orderingUrl: string | null;
    };
    placeholder?: string;
    submitLabel: string;
    trigger: Snippet<[Record<string, unknown>]>;
    /** After the page data has reloaded, with the form's answer. */
    onsaved?: (result: Result | undefined) => void;
  } = $props();

  const id = $props.id();
  let open = $state(false);
  // A failure that is not a refusal (the server erred, the connection dropped).
  let lost = $state(false);
  let error = $derived(formIssue(form) ?? (lost ? 'That didn’t save. Try again.' : null));

  /**
   * Back to the offer as stored, which also drops a refusal. The instance's
   * own values go too: the element may already be gone (an add that filled the
   * set), and the library's instance is shared with the composer.
   */
  function clear() {
    lost = false;
    form.element?.reset();
    form.fields.set({
      ...(named ? { name: '' } : {}),
      description: offer?.description ?? '',
      promoCode: offer?.promoCode ?? '',
      orderingUrl: offer?.orderingUrl ?? ''
    });
  }
</script>

<!-- Cleared on the way in as well as out, so a dialog left open on another page opens clean. -->
<Dialog.Root bind:open onOpenChange={clear}>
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
    <form
      {...form.enhance(async (sent) => {
        lost = false;
        // Refused or failed, it stays open and says so.
        const saved = await succeeded(sent).catch(() => {
          lost = true;
          return false;
        });
        if (!saved) return;
        // The refreshed offer reaches the fields before the reset reads them back.
        await tick();
        clear();
        open = false;
        onsaved?.(form.result);
      })}
    >
      <Field.FieldGroup>
        {#if error}
          <Alert.Root variant="destructive">
            <CircleAlertIcon />
            <Alert.Description>{error}</Alert.Description>
          </Alert.Root>
        {/if}
        {#if named && form.fields.name}
          <Field.Field>
            <Field.FieldLabel for="{id}-name">Name</Field.FieldLabel>
            <Input
              id="{id}-name"
              {...form.fields.name.as('text')}
              placeholder="e.g. Slow Tuesday"
              required
            />
            <Field.FieldDescription>Your label, never shown to guests.</Field.FieldDescription>
          </Field.Field>
        {/if}
        <Field.Field>
          <Field.FieldLabel for="{id}-description">What the guest is given</Field.FieldLabel>
          <Textarea
            id="{id}-description"
            {...form.fields.description.as('text', offer?.description ?? '')}
            rows={2}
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
            {...form.fields.promoCode.as('text', offer?.promoCode ?? '')}
            maxlength={16}
            class="w-48 font-mono tracking-[0.1em] uppercase"
          />
          <Field.FieldDescription>
            The code guests give when they order{redeemsInStore(redemption)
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
              {...form.fields.orderingUrl.as('url', offer?.orderingUrl ?? '')}
              placeholder="e.g. https://order.yourrestaurant.com/tiramisu"
            />
            <Field.FieldDescription>
              Where this offer’s online button lands. Empty uses your ordering site, if you have
              one.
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
        <Button type="submit" variant="cta-charcoal" size="cta-sm" pending={form.pending > 0}>
          {#if form.pending > 0}<Spinner data-icon="inline-start" />{/if}
          {submitLabel}
        </Button>
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>

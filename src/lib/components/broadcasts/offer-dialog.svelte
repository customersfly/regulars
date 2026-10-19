<script lang="ts" generics="Output">
  import { redeemsInStore, redeemsOnline, type Redemption } from '#lib/redemption.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import { Input } from '#lib/components/ui/input/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import { Textarea } from '#lib/components/ui/textarea/index.js';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import * as Dialog from '#lib/components/ui/dialog/index.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import type { RemoteForm } from '$app/server';
  import { succeeded } from '#lib/remote-forms.js';
  import type { Snippet } from 'svelte';
  import type { OfferFields } from '#lib/server/offer-schema.js';

  /**
   * Adding or editing one offer: a library offer, or one in an automation's
   * set. A refusal is shown in the dialog, which keeps what was typed; the
   * page's own alert behind it stays as it was.
   *
   * Each opening posts through a fresh instance of `form` (`form.for`), so it
   * starts from the stored offer with no refusal left over from the last one.
   */
  let {
    form,
    hidden,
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
    /**
     * Any offer form: the library's, or an automation set's add or save. Its
     * input is loose because each adds its own hidden identity to the offer's fields.
     */
    form: RemoteForm<any, Output>;
    /** The hidden fields naming what this saves: the slug, the automation, the offer. */
    hidden: Record<string, string>;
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
    /** After the page data has reloaded, with the form's answer. */
    onsaved?: (result: Output | undefined) => void;
  } = $props();

  const id = $props.id();
  let open = $state(false);
  // Counts the openings: each one is its own instance of the form.
  let opening = $state(0);
  let instance = $derived(form.for(`${offer?.id ?? 'new'}:${opening}`));
  // The fields every offer form shares, typed; the identity goes through `hidden`.
  let fields = $derived(
    instance.fields as unknown as RemoteForm<OfferFields & { name?: string }, Output>['fields']
  );
  // A failure the form did not word (the session ended, the server was unreachable).
  let failure = $state<string | null>(null);
  let refusal = $derived(failure ?? instance.fields.allIssues()?.[0]?.message ?? null);

  const submit: Parameters<typeof instance.enhance>[0] = async (posted) => {
    failure = null;
    let saved: boolean;
    try {
      saved = await succeeded(posted);
    } catch {
      failure = 'That didn’t save. Try again.';
      return;
    }
    if (!saved) return;
    open = false;
    // Kit has reloaded the page data by now: a select bound to the new id has its option.
    // Read now, never destructured before the submit: `result` is a getter for the latest answer.
    onsaved?.(posted.result);
  };
</script>

<Dialog.Root
  bind:open
  onOpenChange={(opened) => {
    if (opened) {
      opening += 1;
      failure = null;
    }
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
    <form {...instance.enhance(submit)}>
      {#each Object.entries(hidden) as [name, value] (name)}
        <input {...instance.fields[name].as('hidden', value)} />
      {/each}
      <Field.FieldGroup>
        {#if refusal}
          <Alert.Root variant="destructive">
            <CircleAlertIcon />
            <Alert.Description>{refusal}</Alert.Description>
          </Alert.Root>
        {/if}
        {#if named}
          <Field.Field>
            <Field.FieldLabel for="{id}-name">Name</Field.FieldLabel>
            <Input
              {...fields.name.as('text')}
              id="{id}-name"
              placeholder="e.g. Slow Tuesday"
              required
            />
            <Field.FieldDescription>Your label, never shown to guests.</Field.FieldDescription>
          </Field.Field>
        {/if}
        <Field.Field>
          <Field.FieldLabel for="{id}-description">What the guest is given</Field.FieldLabel>
          <Textarea
            {...fields.description.as('text', offer?.description ?? '')}
            id="{id}-description"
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
            {...fields.promoCode.as('text', offer?.promoCode ?? '')}
            id="{id}-code"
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
              {...fields.orderingUrl.as('url', offer?.orderingUrl ?? '')}
              id="{id}-link"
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
        <Button type="submit" variant="cta-charcoal" size="cta-sm" pending={instance.pending > 0}>
          {#if instance.pending > 0}<Spinner data-icon="inline-start" />{/if}
          {submitLabel}
        </Button>
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>

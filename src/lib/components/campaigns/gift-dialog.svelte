<script lang="ts" module>
  import type { RemoteForm } from '$app/server';

  /** The fields every gift form posts (`gifts.remote.ts`). */
  export type GiftFields = {
    id: string;
    slug: string;
    name?: string;
    description?: string;
    promoCode?: string;
    orderingUrl?: string;
  };

  /** `addGift.for(set)` or `editGift.for(gift.id)`. */
  export type GiftForm = Omit<RemoteForm<GiftFields, unknown>, 'for'>;
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { tick } from 'svelte';
  import { redeemsInStore, redeemsOnline, type Redemption } from '#lib/redemption.js';
  import { fieldIssues, formIssue } from '#lib/components/admin/issues.js';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Dialog from '#lib/components/ui/dialog/index.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import { Input } from '#lib/components/ui/input/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import { Textarea } from '#lib/components/ui/textarea/index.js';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';

  /**
   * Adding or editing one gift. A refusal stays in the dialog beside its field, with what was
   * typed; closing it puts the fields back to the gift as stored.
   */
  let {
    form,
    slug,
    title,
    description,
    redemption,
    named = false,
    gift,
    placeholder = 'A free starter on your next visit',
    submitLabel,
    trigger,
    onsaved,
  }: {
    form: GiftForm;
    slug: string;
    title: string;
    description: string;
    redemption: Redemption;
    /** A library gift carries a name of its own, never shown to guests. */
    named?: boolean;
    /** The gift being edited; absent when adding. */
    gift?: {
      name: string;
      description: string;
      promoCode: string | null;
      orderingUrl: string | null;
    };
    placeholder?: string;
    submitLabel: string;
    trigger: Snippet<[Record<string, unknown>]>;
    onsaved?: () => void;
  } = $props();

  const uid = $props.id();
  let open = $state(false);
  let issues = $derived(fieldIssues(form));
  let refusal = $derived(formIssue(form));

  function clear() {
    form.element?.reset();
    form.fields.set({
      slug,
      name: gift?.name ?? '',
      description: gift?.description ?? '',
      promoCode: gift?.promoCode ?? '',
      orderingUrl: gift?.orderingUrl ?? '',
    });
  }
</script>

<Dialog.Root bind:open onOpenChange={clear}>
  <Dialog.Trigger>
    {#snippet child({ props })}
      {@render trigger(props)}
    {/snippet}
  </Dialog.Trigger>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>{title}</Dialog.Title>
      <Dialog.Description>{description}</Dialog.Description>
    </Dialog.Header>
    <!-- Portalled, so this form is never nested in a form around the trigger. -->
    <form
      novalidate
      {...form.enhance(async ({ submit }) => {
        if (!(await submit())) return;
        await tick();
        open = false;
        clear();
        onsaved?.();
      })}
    >
      <input {...form.fields.slug.as('hidden', slug)} />
      <Field.FieldGroup>
        {#if refusal}
          <Alert.Root variant="destructive">
            <CircleAlertIcon />
            <Alert.Description>{refusal}</Alert.Description>
          </Alert.Root>
        {/if}
        {#if named}
          <Field.Field data-invalid={issues.name ? true : undefined}>
            <Field.FieldLabel for="{uid}-name">Name</Field.FieldLabel>
            <Input
              id="{uid}-name"
              {...form.fields.name.as('text', gift?.name ?? '')}
              placeholder="For example: Slow Tuesday"
            />
            <Field.FieldDescription>Your label, never shown to guests.</Field.FieldDescription>
            <Field.FieldError errors={[{ message: issues.name }]} />
          </Field.Field>
        {/if}
        <Field.Field data-invalid={issues.description ? true : undefined}>
          <Field.FieldLabel for="{uid}-description">What the guest gets</Field.FieldLabel>
          <Textarea
            id="{uid}-description"
            {...form.fields.description.as('text', gift?.description ?? '')}
            rows={2}
            placeholder="For example: {placeholder}"
          />
          <Field.FieldDescription>
            Shown to guests exactly as written. A gift already sent keeps the words it went out
            with.
          </Field.FieldDescription>
          <Field.FieldError errors={[{ message: issues.description }]} />
        </Field.Field>
        <Field.Field data-invalid={issues.promoCode ? true : undefined}>
          <Field.FieldLabel for="{uid}-code">
            Promo code <span class="font-normal text-muted-foreground">(optional)</span>
          </Field.FieldLabel>
          <Input
            id="{uid}-code"
            {...form.fields.promoCode.as('text', gift?.promoCode ?? '')}
            maxlength={16}
            class="w-48 font-mono tracking-[0.1em] uppercase"
          />
          <Field.FieldDescription>
            The code guests give when they order{redeemsInStore(redemption)
              ? ', or that your staff key into the till'
              : ''}. Letters, numbers and dashes.
          </Field.FieldDescription>
          <Field.FieldError errors={[{ message: issues.promoCode }]} />
        </Field.Field>
        {#if redeemsOnline(redemption)}
          <Field.Field data-invalid={issues.orderingUrl ? true : undefined}>
            <Field.FieldLabel for="{uid}-link">
              Link <span class="font-normal text-muted-foreground">(optional)</span>
            </Field.FieldLabel>
            <Input
              id="{uid}-link"
              {...form.fields.orderingUrl.as('url', gift?.orderingUrl ?? '')}
              placeholder="https://order.yourrestaurant.com/tiramisu"
            />
            <Field.FieldDescription>
              Where this gift’s online button lands. Empty uses your ordering site.
            </Field.FieldDescription>
            <Field.FieldError errors={[{ message: issues.orderingUrl }]} />
          </Field.Field>
        {:else}
          <!-- Carried, so the gift keeps its link for a switch back to a mode with an online door. -->
          <input {...form.fields.orderingUrl.as('hidden', gift?.orderingUrl ?? '')} />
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

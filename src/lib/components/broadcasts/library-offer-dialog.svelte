<script lang="ts">
  import { applyAction, enhance } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Spinner } from '$lib/components/ui/spinner';
  import { Textarea } from '$lib/components/ui/textarea';
  import * as Alert from '$lib/components/ui/alert';
  import * as Dialog from '$lib/components/ui/dialog';
  import * as Field from '$lib/components/ui/field';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import {
    CHARCOAL_BTN,
    DIALOG,
    DIALOG_FOOT,
    DIALOG_HEAD,
    DIALOG_TEXT,
    DIALOG_TITLE,
    HINT,
    INPUT,
    LABEL,
    OUTLINE_BTN,
    TEXTAREA
  } from './lamp';
  import type { SubmitFunction } from '@sveltejs/kit';
  import type { Snippet } from 'svelte';

  /**
   * The "New offer" dialog, which adds a template to the offer library through
   * the `addTemplate` action, for the library and the composer alike. Its
   * errors are held here rather than in `form`, and it never calls `update()`:
   * applyAction would replace the page's `form` and clear the page-level alert.
   */
  let {
    description,
    link = false,
    trigger,
    onadded
  }: {
    /** Under the title: where the new offer can be used. */
    description: string;
    /** Whether the offer's own Link field is asked for. */
    link?: boolean;
    /** The button that opens the dialog, given the trigger's props. */
    trigger: Snippet<[Record<string, unknown>]>;
    /** Called with the new template's id once the page data has reloaded. */
    onadded: (templateId: string) => void;
  } = $props();

  let open = $state(false);
  let submitting = $state(false);
  let error = $state<string | null>(null);

  // Reloads before `onadded`: a native select bound to an id it has no option
  // for yet renders blank. A rejected offer keeps the dialog, and what was typed.
  const submit: SubmitFunction = () => {
    submitting = true;
    error = null;
    return async ({ result }) => {
      submitting = false;
      if (result.type === 'success' && typeof result.data?.templateId === 'string') {
        open = false;
        await invalidateAll();
        onadded(result.data.templateId);
      } else if (result.type === 'failure') {
        error = (result.data?.message as string | undefined) ?? 'Something went wrong.';
      } else if (result.type === 'redirect') {
        // A signed-out session redirects to the login page; follow it.
        await applyAction(result);
      } else {
        error = 'Something went wrong.';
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
  <!-- `Dialog.Content` is portalled, so this form is never nested in a form around the trigger. -->
  <Dialog.Content class={DIALOG}>
    <Dialog.Header class={DIALOG_HEAD}>
      <Dialog.Title class={DIALOG_TITLE}>New offer</Dialog.Title>
      <Dialog.Description class={DIALOG_TEXT}>{description}</Dialog.Description>
    </Dialog.Header>
    <form method="post" action="?/addTemplate" use:enhance={submit}>
      <Field.FieldGroup>
        {#if error}
          <Alert.Root variant="destructive">
            <CircleAlertIcon />
            <Alert.Description>{error}</Alert.Description>
          </Alert.Root>
        {/if}
        <div class="grid gap-4 sm:grid-cols-2">
          <Field.Field>
            <Field.FieldLabel for="templateName" class={LABEL}>Name</Field.FieldLabel>
            <Input
              id="templateName"
              name="templateName"
              placeholder="Slow Tuesday"
              required
              class={INPUT}
            />
            <Field.FieldDescription class={HINT}>
              Your label, never shown to guests.
            </Field.FieldDescription>
          </Field.Field>
          <Field.Field>
            <Field.FieldLabel for="templatePromoCode" class={LABEL}>Promo code</Field.FieldLabel>
            <Input
              id="templatePromoCode"
              name="templatePromoCode"
              maxlength={16}
              placeholder="BOGOPIZZA"
              class="{INPUT} font-mono tracking-[0.1em] uppercase"
            />
            <Field.FieldDescription class={HINT}>
              Optional: the code guests enter at your ordering checkout.
            </Field.FieldDescription>
          </Field.Field>
        </div>
        <Field.Field>
          <Field.FieldLabel for="templateDescription" class={LABEL}>Offer</Field.FieldLabel>
          <Textarea
            id="templateDescription"
            name="templateDescription"
            rows={2}
            placeholder="A free starter on your next visit"
            required
            class={TEXTAREA}
          />
          <Field.FieldDescription class={HINT}>
            Shown to guests exactly as written.
          </Field.FieldDescription>
        </Field.Field>
        {#if link}
          <Field.Field>
            <Field.FieldLabel for="templateOrderingUrl" class={LABEL}>Link</Field.FieldLabel>
            <Input
              id="templateOrderingUrl"
              name="templateOrderingUrl"
              type="url"
              placeholder="https://order.yourrestaurant.com/starters"
              class={INPUT}
            />
            <Field.FieldDescription class={HINT}>
              Optional: where this offer's online link lands, such as the item's own page or a link
              that applies the discount. Leave it empty to use your ordering site.
            </Field.FieldDescription>
          </Field.Field>
        {/if}
      </Field.FieldGroup>
      <Dialog.Footer class="{DIALOG_FOOT} mt-6">
        <Dialog.Close>
          {#snippet child({ props })}
            <Button {...props} type="button" variant="outline" size="cta-sm" class={OUTLINE_BTN}>
              Cancel
            </Button>
          {/snippet}
        </Dialog.Close>
        <Button
          type="submit"
          variant="ghost"
          size="cta-sm"
          disabled={submitting}
          class={CHARCOAL_BTN}
        >
          {#if submitting}<Spinner />{/if}
          Add offer
        </Button>
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>

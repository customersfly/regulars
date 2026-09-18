<script lang="ts">
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Textarea } from '$lib/components/ui/textarea';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Dialog from '$lib/components/ui/dialog';
  import * as Field from '$lib/components/ui/field';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import TicketIcon from '@lucide/svelte/icons/ticket';
  import XIcon from '@lucide/svelte/icons/x';
  import {
    CARD,
    CHARCOAL_BTN,
    CODE_CHIP,
    DIALOG,
    DIALOG_FOOT,
    DIALOG_HEAD,
    DIALOG_TEXT,
    DIALOG_TITLE,
    HINT,
    INPUT,
    LABEL,
    OUTLINE_BTN,
    SECTION_TEXT,
    SECTION_TITLE,
    TEXTAREA
  } from './lamp';
  import type { ActionResult } from '@sveltejs/kit';

  interface Template {
    id: string;
    name: string;
    description: string;
    promoCode: string | null;
    /** This offer's own online destination; null means the restaurant's ordering page. */
    orderingUrl: string | null;
  }

  /** The host alone, the part of a link a reader checks at a glance. */
  function host(url: string): string {
    try {
      return new URL(url).host;
    } catch {
      return url;
    }
  }

  let { templates }: { templates: Template[] } = $props();

  // Which template's delete is being confirmed, by id: only one dialog can be open.
  let confirming = $state<string | null>(null);

  // The add dialog's errors are held here rather than in `form`, so a failed
  // create raises the dialog's own alert instead of the page-level one behind it.
  let addOpen = $state(false);
  let addError = $state<string | null>(null);

  // `closes` dismisses the confirmation as the request goes out: an
  // `AlertDialog.Action` given `type="submit"` no longer closes itself.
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

  // The add dialog closes only on a success, so a rejected offer keeps what was typed.
  function trackAdd() {
    addError = null;
    return async ({
      result,
      update
    }: {
      result: ActionResult;
      update: (opts?: { reset?: boolean }) => Promise<void>;
    }) => {
      if (result.type === 'failure') {
        addError = (result.data?.message as string | undefined) ?? 'Something went wrong.';
        return;
      }
      await update({ reset: true });
      if (result.type === 'success') {
        addOpen = false;
        toast.success('Offer added to your library.');
      }
    };
  }
</script>

<section class="flex flex-col gap-4">
  <div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
    <div>
      <h2 class={SECTION_TITLE}>Offer library</h2>
      <p class="mt-2 {SECTION_TEXT}">
        Offers a one-time campaign can attach. Your welcome and birthday offers aren't here; they
        live with their campaigns.
      </p>
    </div>

    <Dialog.Root
      bind:open={addOpen}
      onOpenChange={(open) => {
        if (open) addError = null;
      }}
    >
      <Dialog.Trigger>
        {#snippet child({ props })}
          <Button {...props} variant="ghost" size="cta-sm" class={CHARCOAL_BTN}>Add offer</Button>
        {/snippet}
      </Dialog.Trigger>
      <Dialog.Content class={DIALOG}>
        <Dialog.Header class={DIALOG_HEAD}>
          <Dialog.Title class={DIALOG_TITLE}>New offer</Dialog.Title>
          <Dialog.Description class={DIALOG_TEXT}>
            Any one-time campaign can attach it, as many times as you like.
          </Dialog.Description>
        </Dialog.Header>
        <form method="post" action="?/addTemplate" use:enhance={trackAdd}>
          <Field.FieldGroup>
            {#if addError}
              <Alert.Root variant="destructive">
                <CircleAlertIcon />
                <Alert.Description>{addError}</Alert.Description>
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
                <Field.FieldLabel for="templatePromoCode" class={LABEL}>
                  Promo code
                </Field.FieldLabel>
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
                Optional: where this offer's online link lands, such as the item's own page or a
                link that applies the discount. Leave it empty to use your ordering site.
              </Field.FieldDescription>
            </Field.Field>
          </Field.FieldGroup>
          <Dialog.Footer class="{DIALOG_FOOT} mt-6">
            <Dialog.Close>
              {#snippet child({ props })}
                <Button
                  {...props}
                  type="button"
                  variant="outline"
                  size="cta-sm"
                  class={OUTLINE_BTN}
                >
                  Cancel
                </Button>
              {/snippet}
            </Dialog.Close>
            <Button type="submit" variant="ghost" size="cta-sm" class={CHARCOAL_BTN}>
              Add offer
            </Button>
          </Dialog.Footer>
        </form>
      </Dialog.Content>
    </Dialog.Root>
  </div>

  {#if templates.length}
    <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {#each templates as t (t.id)}
        <div class="relative flex flex-col gap-2 rounded-2xl bg-card p-5 shadow-hard">
          <p class="pr-8 text-[15px] font-bold">{t.name}</p>
          <p class="text-sm leading-snug text-muted-foreground">{t.description}</p>
          {#if t.promoCode}
            <span class="{CODE_CHIP} self-start">{t.promoCode}</span>
          {:else}
            <span class="text-[13px] text-muted-foreground">No checkout code, link only</span>
          {/if}
          {#if t.orderingUrl}
            <p class="text-[13px] leading-snug text-muted-foreground">
              Opens {host(t.orderingUrl)}
            </p>
          {/if}

          <!-- The submit lives inside the dialog's own form: `AlertDialog.Content` is
               portalled to the end of the document, so a button in there is in no form that wraps it. -->
          <AlertDialog.Root
            open={confirming === t.id}
            onOpenChange={(open) => (confirming = open ? t.id : null)}
          >
            <AlertDialog.Trigger>
              {#snippet child({ props })}
                <Button
                  {...props}
                  variant="ghost"
                  size="icon"
                  class="absolute top-3 right-3 text-muted-foreground hover:text-destructive"
                  aria-label="Delete {t.name}"
                >
                  <XIcon />
                </Button>
              {/snippet}
            </AlertDialog.Trigger>
            <AlertDialog.Content class={DIALOG}>
              <AlertDialog.Header class={DIALOG_HEAD}>
                <AlertDialog.Title class={DIALOG_TITLE}>Delete “{t.name}”?</AlertDialog.Title>
                <AlertDialog.Description class={DIALOG_TEXT}>
                  It stops being available to attach to a one-time campaign. Offers already sent to
                  guests are unaffected and still work.
                </AlertDialog.Description>
              </AlertDialog.Header>
              <AlertDialog.Footer class={DIALOG_FOOT}>
                <AlertDialog.Cancel size="cta-sm" class={OUTLINE_BTN}>Keep it</AlertDialog.Cancel>
                <form
                  method="post"
                  action="?/removeTemplate"
                  use:enhance={track(`“${t.name}” deleted.`, true)}
                >
                  <input type="hidden" name="templateId" value={t.id} />
                  <AlertDialog.Action
                    type="submit"
                    variant="destructive"
                    size="cta-sm"
                    class="font-bold"
                  >
                    Delete it
                  </AlertDialog.Action>
                </form>
              </AlertDialog.Footer>
            </AlertDialog.Content>
          </AlertDialog.Root>
        </div>
      {/each}
    </div>
  {:else}
    <div class="flex flex-col items-center gap-3 px-6 py-10 text-center {CARD}">
      <span
        class="flex size-12 items-center justify-center rounded-xl bg-foreground text-background"
        aria-hidden="true"
      >
        <TicketIcon class="size-5" />
      </span>
      <p class="text-[15px] font-bold">No offers yet</p>
      <p class="max-w-md text-[15px] leading-relaxed text-muted-foreground">
        Add one to attach it to a one-time campaign: a free dessert, a second pizza, a drink on the
        house.
      </p>
    </div>
  {/if}
</section>

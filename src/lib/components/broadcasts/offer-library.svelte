<script lang="ts">
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import { Button } from '$lib/components/ui/button';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import TicketIcon from '@lucide/svelte/icons/ticket';
  import XIcon from '@lucide/svelte/icons/x';
  import LibraryOfferDialog from './library-offer-dialog.svelte';
  import {
    CARD,
    CHARCOAL_BTN,
    CODE_CHIP,
    DIALOG,
    DIALOG_FOOT,
    DIALOG_HEAD,
    DIALOG_TEXT,
    DIALOG_TITLE,
    OUTLINE_BTN,
    SECTION_TEXT,
    SECTION_TITLE
  } from './lamp';
  import { hostOf } from '$lib/utils';
  import type { SubmitFunction } from '@sveltejs/kit';

  interface Template {
    id: string;
    name: string;
    description: string;
    promoCode: string | null;
    /** This offer's own online destination; null means the restaurant's ordering page. */
    orderingUrl: string | null;
  }

  let { templates }: { templates: Template[] } = $props();

  // Which template's delete is being confirmed, by id: only one dialog can be open.
  let confirming = $state<string | null>(null);

  // Dismisses the confirmation as the request goes out: an `AlertDialog.Action`
  // given `type="submit"` no longer closes itself.
  function remove(name: string): SubmitFunction {
    return () => {
      confirming = null;
      return async ({ result, update }) => {
        await update({ reset: true });
        if (result.type === 'success') toast.success(`“${name}” deleted.`);
      };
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

    <LibraryOfferDialog
      description="Any one-time campaign can attach it, as many times as you like."
      link
      onadded={() => toast.success('Offer added to your library.')}
    >
      {#snippet trigger(props)}
        <Button {...props} variant="ghost" size="cta-sm" class={CHARCOAL_BTN}>Add offer</Button>
      {/snippet}
    </LibraryOfferDialog>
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
              Opens {hostOf(t.orderingUrl)}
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
                <form method="post" action="?/removeTemplate" use:enhance={remove(t.name)}>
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

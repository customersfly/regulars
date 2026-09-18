<script lang="ts">
  import type { Snippet } from 'svelte';
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import Notice from '$lib/components/admin/notice.svelte';
  import { INK_BUTTON, OUTLINE_BUTTON } from '$lib/components/admin/styles';
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import CheckIcon from '@lucide/svelte/icons/check';
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
  import CopyIcon from '@lucide/svelte/icons/copy';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import FileTextIcon from '@lucide/svelte/icons/file-text';
  import UploadIcon from '@lucide/svelte/icons/upload';
  import { zonedDateFormat } from '$lib/wall-clock';

  /**
   * A printable card and the recipe for making one, shared by the table card and
   * every partner code's window card. The page owns the `?/uploadPdf` and
   * `?/removePdf` actions; this owns the steps, the stored-file row and pending state.
   */
  let {
    title,
    description,
    fileLabel,
    prompt,
    pdf,
    pdfAccept,
    svgHref,
    pdfHref,
    timezone
  }: {
    title: string;
    description: Snippet;
    /** What the stored file is called on its row: "Table card", "Window card". */
    fileLabel: string;
    /** Null when there is no welcome offer to put on a card. */
    prompt: string | null;
    pdf: { uploaded: boolean; uploadedAt: Date | null };
    pdfAccept: string;
    /** The QR code SVG the agent places on the card. */
    svgHref: string;
    /** The stored card, as a download. */
    pdfHref: string;
    timezone: string;
  } = $props();

  let uploading = $state(false);
  let removing = $state(false);
  let removeOpen = $state(false);
  let copied = $state(false);
  let promptOpen = $state(false);

  // The file input is visually hidden, so the chosen file's name is what says something is staged.
  let fileInput: HTMLInputElement | null = $state(null);
  let fileName: string | null = $state(null);

  // `null` means "nobody has decided", which is what lets a fresh upload collapse the steps.
  let stepsOpen: boolean | null = $state(null);
  let showSteps = $derived(stepsOpen ?? !pdf.uploaded);

  // Pinned to the restaurant's zone so SSR and the browser agree on the day.
  let dateFormat = $derived(
    zonedDateFormat(timezone, { month: 'short', day: 'numeric', year: 'numeric' })
  );

  // Closes the remove dialog itself: an `AlertDialog.Action` given `type="submit"` no longer does.
  function track(which: 'upload' | 'remove') {
    if (which === 'upload') uploading = true;
    else {
      removing = true;
      removeOpen = false;
    }
    return async ({
      result,
      update
    }: {
      result: { type: string };
      update: (opts?: { reset?: boolean }) => Promise<void>;
    }) => {
      uploading = false;
      removing = false;
      if (result.type === 'success') fileName = null;
      await update({ reset: result.type === 'success' });
    };
  }

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(prompt ?? '');
    } catch {
      toast.error("Couldn't copy. Select the prompt and copy it by hand.");
      return;
    }
    copied = true;
    setTimeout(() => (copied = false), 2000);
    toast.success('Prompt copied.');
  }
</script>

<!-- One numbered step; the connector line belongs to the step above, so the last one trails none. -->
{#snippet step(n: number, last: boolean, stepTitle: string, hint: string, action: Snippet)}
  <li class="relative flex gap-4 {last ? '' : 'pb-6'}">
    {#if !last}
      <span class="absolute top-9 bottom-1 left-4 -ml-px w-px bg-background" aria-hidden="true"
      ></span>
    {/if}
    <span
      class="relative grid size-8 shrink-0 place-items-center rounded-full bg-foreground font-display text-sm text-background tabular-nums"
    >
      {n}
    </span>
    <div class="flex min-w-0 flex-1 flex-col gap-2.5 pt-0.5">
      <div>
        <p class="text-sm font-bold">{stepTitle}</p>
        <p class="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">{hint}</p>
      </div>
      {@render action()}
    </div>
  </li>
{/snippet}

<section class="rounded-3xl bg-card p-6 shadow-hard">
  <h2 class="text-xl font-bold">{title}</h2>
  <p class="mt-1.5 max-w-prose text-[13px] leading-relaxed text-muted-foreground">
    {@render description()}
  </p>
  <div class="mt-5 flex flex-col gap-6">
    {#if pdf.uploaded}
      <div class="flex flex-wrap items-center gap-4 rounded-xl bg-background p-4">
        <div class="grid size-12 shrink-0 place-items-center rounded-3xl bg-card">
          <FileTextIcon class="size-6" aria-hidden="true" />
        </div>
        <div class="min-w-40 flex-1">
          <p class="text-sm font-bold">{fileLabel}</p>
          <p class="text-[13px] text-muted-foreground">
            PDF, 5.5 × 8.5 in{pdf.uploadedAt
              ? ` · uploaded ${dateFormat.format(pdf.uploadedAt)}`
              : ''}
          </p>
        </div>
        <div class="flex items-center gap-2">
          <Button href={pdfHref} download variant="ghost" size="cta-sm" class={INK_BUTTON}>
            <DownloadIcon />
            Download PDF
          </Button>
          <!-- The form lives inside the dialog content: it is portalled, so a button in there
               is in no form that wraps the dialog. -->
          <AlertDialog.Root bind:open={removeOpen}>
            <AlertDialog.Trigger>
              {#snippet child({ props })}
                <Button
                  {...props}
                  variant="ghost"
                  size="cta-sm"
                  class="rounded-[0.875rem] font-bold"
                  disabled={uploading || removing}
                >
                  {#if removing}<Spinner />{/if}
                  Remove
                </Button>
              {/snippet}
            </AlertDialog.Trigger>
            <AlertDialog.Content>
              <AlertDialog.Header>
                <AlertDialog.Title>Remove the PDF?</AlertDialog.Title>
                <AlertDialog.Description>
                  The file is deleted and there is no undo. Getting it back means uploading it
                  again, or designing a new one. The QR code and its downloads are not affected.
                </AlertDialog.Description>
              </AlertDialog.Header>
              <AlertDialog.Footer>
                <AlertDialog.Cancel>Keep it</AlertDialog.Cancel>
                <form method="post" action="?/removePdf" use:enhance={() => track('remove')}>
                  <AlertDialog.Action type="submit" variant="destructive">
                    Remove PDF
                  </AlertDialog.Action>
                </form>
              </AlertDialog.Footer>
            </AlertDialog.Content>
          </AlertDialog.Root>
        </div>
      </div>
    {/if}

    {#if prompt === null}
      <!-- The signup page 500s without a welcome campaign; say why, offer nothing to copy. -->
      <Notice tone="alert">
        This restaurant has no welcome offer, so there is nothing to put on a card, and its signup
        page won't work until that's fixed. Save the offer on the restaurant page, then come back
        here.
      </Notice>
    {:else}
      {#if pdf.uploaded}
        <button
          type="button"
          onclick={() => (stepsOpen = !showSteps)}
          aria-expanded={showSteps}
          class="flex w-fit items-center gap-1.5 border-t border-background pt-5 text-sm font-bold text-muted-foreground hover:text-foreground"
        >
          <ChevronDownIcon class="size-4 transition-transform {showSteps ? '' : '-rotate-90'}" />
          Design a new card
        </button>
      {/if}

      {#if showSteps}
        <ol class="flex flex-col">
          {#snippet downloadStep()}
            <div class="flex flex-wrap gap-2">
              <Button
                href={svgHref}
                download
                variant="outline"
                size="cta-sm"
                class={OUTLINE_BUTTON}
              >
                <DownloadIcon />
                QR code SVG
              </Button>
            </div>
          {/snippet}
          {@render step(
            1,
            false,
            'Download the QR code',
            'The agent places this exact file on the card. It must not redraw or recolour it.',
            downloadStep
          )}

          {#snippet promptStep()}
            <div class="overflow-hidden rounded-xl bg-background">
              <div class="flex items-center justify-between gap-2 px-3 py-2">
                <span class="text-xs font-bold text-muted-foreground">Prompt</span>
                <Button variant="ghost" size="sm" class="rounded-lg font-bold" onclick={copyPrompt}>
                  {#if copied}
                    <CheckIcon />
                    Copied
                  {:else}
                    <CopyIcon />
                    Copy
                  {/if}
                </Button>
              </div>
              <pre
                class={[
                  'overflow-auto px-3 font-mono text-xs whitespace-pre-wrap',
                  promptOpen ? 'max-h-96' : 'max-h-16 overflow-hidden'
                ]}>{prompt}</pre>
              <button
                type="button"
                onclick={() => (promptOpen = !promptOpen)}
                aria-expanded={promptOpen}
                class="w-full px-3 py-2 text-left text-xs font-bold text-muted-foreground hover:text-foreground"
              >
                {promptOpen ? 'Show less' : 'Show the whole prompt'}
              </button>
            </div>
          {/snippet}
          {@render step(
            2,
            false,
            'Copy the prompt',
            'It names the offer, the address and the QR rules, and leaves the design to the agent.',
            promptStep
          )}

          {#snippet handOffStep()}
            <p class="text-xs text-muted-foreground">
              Attach the SVG, paste the prompt, and ask for a print-ready PDF.
            </p>
          {/snippet}
          {@render step(
            3,
            false,
            'Give both to an AI agent',
            'Claude, ChatGPT, or whatever you use. It returns the finished card.',
            handOffStep
          )}

          {#snippet uploadStep()}
            <form
              method="post"
              action="?/uploadPdf"
              enctype="multipart/form-data"
              use:enhance={() => track('upload')}
              class="flex flex-wrap items-center gap-2"
            >
              <label for="pdf" class="sr-only">PDF file</label>
              <input
                bind:this={fileInput}
                id="pdf"
                name="pdf"
                type="file"
                accept={pdfAccept}
                class="sr-only"
                onchange={(e) => (fileName = e.currentTarget.files?.[0]?.name ?? null)}
              />
              <Button
                type="button"
                variant="outline"
                size="cta-sm"
                class={OUTLINE_BUTTON}
                onclick={() => fileInput?.click()}
              >
                <UploadIcon />
                Choose PDF
              </Button>
              {#if fileName}
                <span class="max-w-56 truncate text-sm">{fileName}</span>
                <Button
                  type="submit"
                  variant="ghost"
                  size="cta-sm"
                  class={INK_BUTTON}
                  disabled={uploading || removing}
                >
                  {#if uploading}<Spinner />{/if}
                  {pdf.uploaded ? 'Replace card' : 'Upload card'}
                </Button>
              {:else}
                <span class="text-[13px] text-muted-foreground">
                  PDF, up to 10 MB.{pdf.uploaded ? ' Uploading replaces the stored card.' : ''}
                </span>
              {/if}
            </form>
          {/snippet}
          {@render step(
            4,
            true,
            'Upload the finished PDF',
            'Stored here, so anyone can reprint it later.',
            uploadStep
          )}
        </ol>
      {/if}
    {/if}
  </div>
</section>

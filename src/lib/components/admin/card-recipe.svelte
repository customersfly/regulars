<script lang="ts">
  import type { Snippet } from 'svelte';
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import { Button } from '$lib/components/ui/button';
  import { Separator } from '$lib/components/ui/separator';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Card from '$lib/components/ui/card';
  import CheckIcon from '@lucide/svelte/icons/check';
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CopyIcon from '@lucide/svelte/icons/copy';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import FileTextIcon from '@lucide/svelte/icons/file-text';
  import UploadIcon from '@lucide/svelte/icons/upload';
  import { zonedDateFormat } from '$lib/wall-clock';

  /**
   * A printable card, and the recipe for making one: download the QR, copy the
   * prompt, hand both to an AI agent, upload the PDF it returns (decisions.md
   * §41). The restaurant's own table card and every partner code's window card
   * are made the same way, so the recipe is written once, here — two copies of
   * a page that is mostly instructions is two sets of instructions to keep in
   * step.
   *
   * The page it sits on owns the two actions it posts to, `?/uploadPdf` and
   * `?/removePdf`, and the alerts their results raise; this owns the steps, the
   * stored-file row and their pending state.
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
    /** Null when there is no welcome offer to put on a card — the page says why. */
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

  // The file input is visually hidden behind a styled trigger, so the chosen
  // file's name is the only thing telling the admin something is staged.
  let fileInput: HTMLInputElement | null = $state(null);
  let fileName: string | null = $state(null);

  /**
   * The steps follow the stored PDF until the admin says otherwise: a card
   * already printed doesn't need the recipe under it, but the one time it does
   * — designing a replacement — is a click away. `null` means "nobody has
   * decided", which is what lets a fresh upload collapse them.
   */
  let stepsOpen: boolean | null = $state(null);
  let showSteps = $derived(stepsOpen ?? !pdf.uploaded);

  // Pinned to the restaurant's zone so SSR and the viewer's browser agree on
  // which day the PDF was uploaded.
  let dateFormat = $derived(
    zonedDateFormat(timezone, { month: 'short', day: 'numeric', year: 'numeric' })
  );

  /**
   * The remove confirmation is closed from here, as the request goes out:
   * `AlertDialog.Action` only dismisses the dialog while it *is* the button,
   * and given `type="submit"` inside the form it becomes the form's submitter
   * and that behaviour goes with it.
   */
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
      // The reset clears the input; the name shown beside it is ours to clear.
      if (result.type === 'success') fileName = null;
      await update({ reset: result.type === 'success' });
    };
  }

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(prompt ?? '');
    } catch {
      toast.error("Couldn't copy — select the prompt and copy it by hand.");
      return;
    }
    copied = true;
    setTimeout(() => (copied = false), 2000);
    toast.success('Prompt copied.');
  }
</script>

<!--
  One numbered step of the recipe. The connector line is drawn by the step above
  its own marker, so the last step doesn't trail one into empty space.
-->
{#snippet step(n: number, last: boolean, stepTitle: string, hint: string, action: Snippet)}
  <li class="relative flex gap-4 {last ? '' : 'pb-6'}">
    {#if !last}
      <span class="absolute top-9 bottom-1 left-4 -ml-px w-px bg-border" aria-hidden="true"></span>
    {/if}
    <span
      class="relative grid size-8 shrink-0 place-items-center rounded-full border bg-card text-sm font-medium tabular-nums"
    >
      {n}
    </span>
    <div class="flex min-w-0 flex-1 flex-col gap-2.5 pt-0.5">
      <div>
        <p class="text-sm font-medium">{stepTitle}</p>
        <p class="text-sm text-muted-foreground">{hint}</p>
      </div>
      {@render action()}
    </div>
  </li>
{/snippet}

<Card.Root>
  <Card.Header>
    <Card.Title>{title}</Card.Title>
    <Card.Description>{@render description()}</Card.Description>
  </Card.Header>
  <Card.Content class="flex flex-col gap-6">
    {#if pdf.uploaded}
      <div class="flex flex-wrap items-center gap-4 rounded-lg border bg-muted/40 p-4">
        <div class="grid size-12 shrink-0 place-items-center rounded-md border bg-card">
          <FileTextIcon class="size-6 text-primary-ink" />
        </div>
        <div class="min-w-40 flex-1">
          <p class="text-sm font-medium">{fileLabel}</p>
          <p class="text-xs text-muted-foreground">
            PDF, 5.5 × 8.5 in{pdf.uploadedAt
              ? ` · uploaded ${dateFormat.format(pdf.uploadedAt)}`
              : ''}
          </p>
        </div>
        <div class="flex items-center gap-2">
          <Button href={pdfHref} download>
            <DownloadIcon />
            Download PDF
          </Button>
          <!-- Removing deletes the only stored copy; it cannot be undone from
               here, so it asks first. The form lives inside the dialog's
               content: that is portalled to the end of the document, so a
               button in there is in no form that wraps the dialog. -->
          <AlertDialog.Root bind:open={removeOpen}>
            <AlertDialog.Trigger>
              {#snippet child({ props })}
                <Button {...props} variant="ghost" disabled={uploading || removing}>
                  {#if removing}<Spinner />{/if}
                  Remove
                </Button>
              {/snippet}
            </AlertDialog.Trigger>
            <AlertDialog.Content>
              <AlertDialog.Header>
                <AlertDialog.Title>Remove the PDF?</AlertDialog.Title>
                <AlertDialog.Description>
                  The file is deleted and there is no undo — getting it back means uploading it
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
      <!-- The signup page 500s without a welcome campaign, so a card printed
           now would advertise a gift nobody can claim. Say why, offer nothing
           to copy. -->
      <Alert.Root variant="destructive">
        <CircleAlertIcon />
        <Alert.Description>
          This restaurant has no welcome offer, so there is nothing to put on a card — and its
          signup page won't work until that's fixed. Save the offer on the restaurant page, then
          come back here.
        </Alert.Description>
      </Alert.Root>
    {:else}
      {#if pdf.uploaded}
        <Separator />
        <button
          type="button"
          onclick={() => (stepsOpen = !showSteps)}
          aria-expanded={showSteps}
          class="flex w-fit items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          <ChevronDownIcon class="size-4 transition-transform {showSteps ? '' : '-rotate-90'}" />
          Design a new card
        </button>
      {/if}

      {#if showSteps}
        <ol class="flex flex-col">
          {#snippet downloadStep()}
            <div class="flex flex-wrap gap-2">
              <Button href={svgHref} download variant="outline" size="sm">
                <DownloadIcon />
                QR code SVG
              </Button>
            </div>
          {/snippet}
          {@render step(
            1,
            false,
            'Download the QR code',
            'The agent places this exact file on the card — it must not redraw or recolour it.',
            downloadStep
          )}

          {#snippet promptStep()}
            <div class="overflow-hidden rounded-lg border">
              <div class="flex items-center justify-between gap-2 border-b bg-muted/50 px-3 py-2">
                <span class="text-xs font-medium text-muted-foreground">Prompt</span>
                <Button variant="ghost" size="sm" onclick={copyPrompt}>
                  {#if copied}
                    <CheckIcon />
                    Copied
                  {:else}
                    <CopyIcon />
                    Copy
                  {/if}
                </Button>
              </div>
              <!-- Three lines until asked: the prompt is copied, not read, and
                   left open it was the tallest thing on the page. -->
              <pre
                class={[
                  'overflow-auto p-3 font-mono text-xs whitespace-pre-wrap',
                  promptOpen ? 'max-h-96' : 'max-h-16 overflow-hidden'
                ]}>{prompt}</pre>
              <button
                type="button"
                onclick={() => (promptOpen = !promptOpen)}
                aria-expanded={promptOpen}
                class="w-full border-t bg-muted/30 px-3 py-1.5 text-left text-xs font-medium text-muted-foreground hover:text-foreground"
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
            'Claude, ChatGPT, or whatever you use — it returns the finished card.',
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
              <Button type="button" variant="outline" size="sm" onclick={() => fileInput?.click()}>
                <UploadIcon />
                Choose PDF
              </Button>
              {#if fileName}
                <span class="max-w-56 truncate text-sm">{fileName}</span>
                <Button type="submit" size="sm" disabled={uploading || removing}>
                  {#if uploading}<Spinner />{/if}
                  {pdf.uploaded ? 'Replace card' : 'Upload card'}
                </Button>
              {:else}
                <span class="text-xs text-muted-foreground">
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
  </Card.Content>
</Card.Root>

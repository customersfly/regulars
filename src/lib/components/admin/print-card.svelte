<script lang="ts">
  import type { Snippet } from 'svelte';
  import { toast } from 'svelte-sonner';
  import { zonedDateFormat } from '#lib/wall-clock.js';
  import CopyButton from './copy-button.svelte';
  import { formIssue } from './issues.js';
  import { removeCard, uploadCard } from './cards.remote';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import FileTextIcon from '@lucide/svelte/icons/file-text';
  import UploadIcon from '@lucide/svelte/icons/upload';

  /**
   * One signup code and its printable card, for the restaurant's tables and each partner's
   * window alike: the code and its downloads, the recipe for having an AI agent design the card,
   * and the stored PDF with its upload and removal.
   */
  let {
    restaurantId,
    timezone,
    print,
    fileLabel,
    codeHint,
    cardHint,
    downloads,
  }: {
    restaurantId: string;
    timezone: string;
    print: {
      card: { of: 'restaurant' | 'partner'; id: string };
      url: string;
      /** Server-rendered by `qrSvg`, which pins the code dark on white. */
      svg: string;
      pdf: { uploaded: boolean; uploadedAt: Date | null };
      /** Null when there is no welcome offer to put on a card. */
      prompt: string | null;
    };
    /** What the stored file is called: "Table card", "Window card". */
    fileLabel: string;
    codeHint: string;
    cardHint: string;
    downloads: { png: string; svg: string; pdf: string };
  } = $props();

  let upload = $derived(uploadCard.for(print.card.id));
  let remove = $derived(removeCard.for(print.card.id));
  let uploading = $derived(upload.pending > 0);
  let removing = $derived(remove.pending > 0);

  let removeOpen = $state(false);
  let promptOpen = $state(false);
  // The file input is visually hidden, so the chosen file's name is what says one is staged.
  let fileInput = $state<HTMLInputElement | null>(null);
  let fileName = $state<string | null>(null);
  // Null until someone decides, which lets a fresh upload fold the steps away.
  let stepsOpen = $state<boolean | null>(null);
  let showSteps = $derived(stepsOpen ?? !print.pdf.uploaded);

  let date = $derived(
    zonedDateFormat(timezone, { month: 'short', day: 'numeric', year: 'numeric' }),
  );

  /** Says how a form went; a success forgets the staged file. */
  async function settle(
    form: typeof upload | typeof remove,
    element: HTMLFormElement,
    submit: () => Promise<boolean>,
    done: string,
  ) {
    removeOpen = false;
    if (await submit()) {
      element.reset();
      fileName = null;
      stepsOpen = null;
      toast.success(done);
    } else {
      toast.error(formIssue(form) ?? 'That did not go through. Try again.');
    }
  }
</script>

{#snippet which(form: typeof upload | typeof remove)}
  <input {...form.fields.of.as('hidden', print.card.of)} />
  <input {...form.fields.restaurantId.as('hidden', restaurantId)} />
{/snippet}

{#snippet step(n: number, last: boolean, title: string, hint: string, body: Snippet)}
  <!-- The connector belongs to the step above, so the last one trails none. -->
  <li class={['relative flex gap-4', !last && 'pb-6']}>
    {#if !last}
      <span
        class="absolute top-9 bottom-1 left-4 -ml-px w-px bg-background"
        aria-hidden="true"
      ></span>
    {/if}
    <span
      class="relative grid size-8 shrink-0 place-items-center rounded-full bg-foreground font-display text-sm text-background tabular-nums"
      aria-hidden="true"
    >
      {n}
    </span>
    <div class="flex min-w-0 flex-1 flex-col gap-2.5 pt-0.5">
      <div>
        <p class="text-sm font-bold">{title}</p>
        <p class="mt-0.5 text-caption leading-relaxed text-muted-foreground">{hint}</p>
      </div>
      {@render body()}
    </div>
  </li>
{/snippet}

<Card.Root class="gap-0 p-6">
  <Card.Title>The QR code</Card.Title>
  <p class="mt-1.5 text-caption leading-relaxed text-muted-foreground">{codeHint}</p>
  <div class="mt-5 flex flex-wrap items-start gap-6">
    <!-- A printed code is black on white whatever the console's theme. -->
    <div class="w-44 shrink-0 rounded-xl bg-white p-3 ring-1 ring-border [&_svg]:size-full">
      {@html print.svg}
    </div>
    <div class="flex min-w-56 flex-1 flex-col gap-5">
      <div>
        <p class="text-sm font-semibold text-muted-foreground">Opens</p>
        <div class="mt-2 flex items-start gap-2">
          <code
            class="min-w-0 flex-1 rounded-xl bg-background px-3 py-2.5 font-mono text-caption break-all"
          >
            {print.url}
          </code>
          <CopyButton value={print.url} />
        </div>
      </div>
      <div class="flex flex-col gap-2 border-t border-background pt-4">
        <div class="flex flex-wrap gap-2">
          <Button href={downloads.svg} download variant="cta-outline" size="cta-sm">
            <DownloadIcon data-icon="inline-start" />
            SVG
          </Button>
          <Button href={downloads.png} download variant="cta-outline" size="cta-sm">
            <DownloadIcon data-icon="inline-start" />
            PNG
          </Button>
        </div>
        <p class="text-caption text-muted-foreground">
          SVG for sign printers and the card, PNG for everything else.
        </p>
      </div>
    </div>
  </div>
</Card.Root>

<Card.Root class="gap-0 p-6">
  <Card.Title>Printable {fileLabel.toLowerCase()}</Card.Title>
  <p class="mt-1.5 max-w-prose text-caption leading-relaxed text-muted-foreground">{cardHint}</p>

  <div class="mt-5 flex flex-col gap-6">
    {#if print.pdf.uploaded}
      <div class="flex flex-wrap items-center gap-4 rounded-xl bg-background p-4">
        <div class="grid size-12 shrink-0 place-items-center rounded-3xl bg-card">
          <FileTextIcon class="size-6" aria-hidden="true" />
        </div>
        <div class="min-w-40 flex-1">
          <p class="text-sm font-bold">{fileLabel}</p>
          <p class="text-caption text-muted-foreground">
            PDF, 5.5&nbsp;×&nbsp;8.5&nbsp;in{print.pdf.uploadedAt
              ? ` · uploaded ${date.format(print.pdf.uploadedAt)}`
              : ''}
          </p>
        </div>
        <div class="flex items-center gap-2">
          <Button href={downloads.pdf} download variant="cta-charcoal" size="cta-sm">
            <DownloadIcon data-icon="inline-start" />
            Download PDF
          </Button>
          <Button
            variant="ghost"
            size="cta-sm"
            class="font-bold"
            disabled={uploading || removing}
            onclick={() => (removeOpen = true)}
          >
            {#if removing}<Spinner data-icon="inline-start" />{/if}
            Remove
          </Button>
        </div>
      </div>
    {/if}

    {#if print.prompt === null}
      <Alert.Root variant="destructive">
        <CircleAlertIcon />
        <Alert.Description>
          This restaurant has no welcome offer, so there is nothing to put on a card. Add one in
          Owner view first.
        </Alert.Description>
      </Alert.Root>
    {:else}
      {#if print.pdf.uploaded}
        <button
          type="button"
          onclick={() => (stepsOpen = !showSteps)}
          aria-expanded={showSteps}
          class="flex w-fit items-center gap-1.5 border-t border-background pt-5 text-sm font-bold text-muted-foreground hover:text-foreground"
        >
          <ChevronDownIcon
            class={['size-4 transition-transform', !showSteps && '-rotate-90']}
            aria-hidden="true"
          />
          Design a new card
        </button>
      {/if}

      {#if showSteps}
        <ol class="flex flex-col">
          {#snippet svgDownload()}
            <Button
              href={downloads.svg}
              download
              variant="cta-outline"
              size="cta-sm"
              class="self-start"
            >
              <DownloadIcon data-icon="inline-start" />
              QR code SVG
            </Button>
          {/snippet}
          {@render step(
            1,
            false,
            'Download the QR code',
            'The agent places this exact file on the card. It must not redraw or recolour it.',
            svgDownload,
          )}

          {#snippet promptBox()}
            <div class="overflow-hidden rounded-xl bg-background">
              <div class="flex items-center justify-between gap-2 px-3 py-2">
                <span class="text-xs font-bold text-muted-foreground">Prompt</span>
                <CopyButton value={print.prompt ?? ''} what="prompt" />
              </div>
              <pre
                class={[
                  'overflow-auto px-3 font-mono text-xs whitespace-pre-wrap',
                  promptOpen ? 'max-h-96' : 'max-h-16 overflow-hidden',
                ]}
                >{print.prompt}</pre>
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
            promptBox,
          )}

          {#snippet handOff()}
            <p class="text-xs text-muted-foreground">
              Attach the SVG, paste the prompt, and ask for a print-ready PDF.
            </p>
          {/snippet}
          {@render step(
            3,
            false,
            'Give both to an AI agent',
            'Claude, ChatGPT, or whatever you use. It returns the finished card.',
            handOff,
          )}

          {#snippet uploadFile()}
            <form
              {...upload.enhance(({ element, submit }) =>
                settle(upload, element, submit, 'Card uploaded.'),
              )}
              enctype="multipart/form-data"
              class="flex flex-wrap items-center gap-2"
            >
              {@render which(upload)}
              <label for="pdf-{print.card.id}" class="sr-only">PDF file</label>
              <input
                bind:this={fileInput}
                id="pdf-{print.card.id}"
                name={upload.fields.pdf.as('file').name}
                type="file"
                accept="application/pdf,.pdf"
                class="sr-only"
                onchange={(e) => (fileName = e.currentTarget.files?.[0]?.name ?? null)}
              />
              <Button
                type="button"
                variant="cta-outline"
                size="cta-sm"
                onclick={() => fileInput?.click()}
              >
                <UploadIcon data-icon="inline-start" />
                Choose PDF
              </Button>
              {#if fileName}
                <span class="max-w-56 truncate text-sm">{fileName}</span>
                <Button
                  type="submit"
                  variant="cta-charcoal"
                  size="cta-sm"
                  pending={uploading}
                  disabled={removing}
                >
                  {#if uploading}<Spinner data-icon="inline-start" />{/if}
                  {print.pdf.uploaded ? 'Replace card' : 'Upload card'}
                </Button>
              {:else}
                <span class="text-caption text-muted-foreground">
                  PDF, up to 10&nbsp;MB.{print.pdf.uploaded
                    ? ' Uploading replaces the stored card.'
                    : ''}
                </span>
              {/if}
            </form>
          {/snippet}
          {@render step(
            4,
            true,
            'Upload the finished PDF',
            'Stored here, so anyone can reprint it later.',
            uploadFile,
          )}
        </ol>
      {/if}
    {/if}
  </div>
</Card.Root>

<!-- Outside the card: the dialog is portalled, and its form holds its own submit button. -->
<AlertDialog.Root bind:open={removeOpen}>
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>Remove the {fileLabel.toLowerCase()}?</AlertDialog.Title>
      <AlertDialog.Description>
        The file is deleted and there is no undo. Getting it back means uploading it again, or
        designing a new one. The QR code and its downloads are not affected.
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel>Keep it</AlertDialog.Cancel>
      <form
        {...remove.enhance(({ element, submit }) =>
          settle(remove, element, submit, 'Card removed.'),
        )}
      >
        {@render which(remove)}
        <AlertDialog.Action type="submit" variant="destructive">Remove the card</AlertDialog.Action>
      </form>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>

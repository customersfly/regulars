<script lang="ts" module>
  import type { RemoteFormField, RemoteFormInput } from '$app/server';
  import type { Keyed } from '#lib/remote-forms.js';

  /**
   * A card's remote form, keyed by the page to the card: the restaurant's `id`,
   * plus a partner's `key` when it is a window card. `key` is optional here so
   * the table card's forms, which have none, fit the same prop.
   */
  export type CardForm<Input extends RemoteFormInput, Output> = Keyed<Input, Output> & {
    fields: { key?: RemoteFormField<string> };
  };
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { toast } from 'svelte-sonner';
  import { formIssue, succeeded } from '#lib/remote-forms.js';
  import CopyButton from '#lib/components/copy-button.svelte';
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
  import { zonedDateFormat } from '#lib/wall-clock.js';

  /**
   * A printable card and the recipe for making one, for the table card and
   * every partner's window card. The page hands over its upload and remove
   * forms and the card's identity; this owns the steps, the stored-file row
   * and says how the forms went.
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
    timezone,
    upload,
    remove,
    identity
  }: {
    title: string;
    description: Snippet;
    /** What the stored file is called: "Table card", "Window card". */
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
    upload: CardForm<{ id: string; pdf?: File }, { uploaded: true }>;
    remove: CardForm<{ id: string }, { removed: true }>;
    /** The restaurant, and the partner for a window card: hidden fields on both forms. */
    identity: { id: string; key?: string };
  } = $props();

  let busy = $derived<'upload' | 'remove' | null>(
    upload.pending > 0 ? 'upload' : remove.pending > 0 ? 'remove' : null
  );
  let removeOpen = $state(false);
  let promptOpen = $state(false);

  // The file input is visually hidden, so the chosen file's name is what says something is staged.
  let fileInput: HTMLInputElement | null = $state(null);
  let fileName: string | null = $state(null);

  // `null` means nobody has decided, which is what lets a fresh upload fold the steps away.
  let stepsOpen: boolean | null = $state(null);
  let showSteps = $derived(stepsOpen ?? !pdf.uploaded);

  // Pinned to the restaurant's zone so SSR and the browser agree on the day.
  let dateFormat = $derived(
    zonedDateFormat(timezone, { month: 'short', day: 'numeric', year: 'numeric' })
  );

  /** What a form's refusal says, a problem with the file or with the request as a whole. */
  const refusal = (form: typeof upload | typeof remove) =>
    formIssue(form) ?? form.fields.allIssues()?.[0]?.message ?? 'That did not work.';

  // A submit that redirected (a lapsed session's login) answered neither way, so says nothing.
  const said = (ok: boolean, form: typeof upload | typeof remove, success: string) => {
    if (ok) {
      fileName = null;
      stepsOpen = null;
      toast.success(success);
    } else if (form.fields.allIssues()?.length) {
      toast.error(refusal(form));
    }
  };

  const onUpload: Parameters<typeof upload.enhance>[0] = async (form) => {
    const ok = await succeeded(form);
    // A stored card clears the chosen file, as a full post would.
    if (ok) form.element.reset();
    said(ok, upload, 'Card uploaded.');
  };

  const onRemove: Parameters<typeof remove.enhance>[0] = async (form) => {
    removeOpen = false;
    said(await succeeded(form), remove, 'Card removed.');
  };
</script>

<!-- One numbered step; the connector line belongs to the step above, so the last one trails none. -->
{#snippet step(n: number, last: boolean, stepTitle: string, hint: string, body: Snippet)}
  <li class={['relative flex gap-4', !last && 'pb-6']}>
    {#if !last}
      <span class="absolute top-9 bottom-1 left-4 -ml-px w-px bg-background" aria-hidden="true"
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
        <p class="text-sm font-bold">{stepTitle}</p>
        <p class="mt-0.5 text-caption leading-relaxed text-muted-foreground">{hint}</p>
      </div>
      {@render body()}
    </div>
  </li>
{/snippet}

<Card.Root class="gap-0 p-6">
  <Card.Title>{title}</Card.Title>
  <p class="mt-1.5 max-w-prose text-caption leading-relaxed text-muted-foreground">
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
          <p class="text-caption text-muted-foreground">
            PDF, 5.5&nbsp;×&nbsp;8.5&nbsp;in{pdf.uploadedAt
              ? ` · uploaded ${dateFormat.format(pdf.uploadedAt)}`
              : ''}
          </p>
        </div>
        <div class="flex items-center gap-2">
          <Button href={pdfHref} download variant="cta-charcoal" size="cta-sm">
            <DownloadIcon data-icon="inline-start" />
            Download PDF
          </Button>
          <Button
            variant="ghost"
            size="cta-sm"
            class="font-bold"
            disabled={busy !== null}
            onclick={() => (removeOpen = true)}
          >
            {#if busy === 'remove'}<Spinner data-icon="inline-start" />{/if}
            Remove
          </Button>
        </div>
      </div>
    {/if}

    {#if prompt === null}
      <!-- The signup page fails without a welcome offer, so there is nothing to print. -->
      <Alert.Root variant="destructive">
        <CircleAlertIcon />
        <Alert.Description>
          This restaurant has no welcome offer, so there is nothing to put on a card, and its signup
          page won’t work until that’s fixed.
        </Alert.Description>
      </Alert.Root>
    {:else}
      {#if pdf.uploaded}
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
          {#snippet download()}
            <Button href={svgHref} download variant="cta-outline" size="cta-sm" class="self-start">
              <DownloadIcon data-icon="inline-start" />
              QR code SVG
            </Button>
          {/snippet}
          {@render step(
            1,
            false,
            'Download the QR code',
            'The agent places this exact file on the card. It must not redraw or recolour it.',
            download
          )}

          {#snippet copy()}
            <div class="overflow-hidden rounded-xl bg-background">
              <div class="flex items-center justify-between gap-2 px-3 py-2">
                <span class="text-xs font-bold text-muted-foreground">Prompt</span>
                <CopyButton
                  value={prompt ?? ''}
                  what="prompt"
                  variant="ghost"
                  size="sm"
                  class="rounded-lg font-bold"
                />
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
            copy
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
            handOff
          )}

          {#snippet uploadStep()}
            <form
              {...upload.enhance(onUpload)}
              enctype="multipart/form-data"
              class="flex flex-wrap items-center gap-2"
            >
              <input {...upload.fields.id.as('hidden', identity.id)} />
              {#if identity.key !== undefined && upload.fields.key}
                <input {...upload.fields.key.as('hidden', identity.key)} />
              {/if}
              <label for="pdf" class="sr-only">PDF file</label>
              <input
                {...upload.fields.pdf.as('file')}
                bind:this={fileInput}
                id="pdf"
                accept={pdfAccept}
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
                  pending={busy === 'upload'}
                  disabled={busy !== null && busy !== 'upload'}
                >
                  {#if busy === 'upload'}<Spinner data-icon="inline-start" />{/if}
                  {pdf.uploaded ? 'Replace card' : 'Upload card'}
                </Button>
              {:else}
                <span class="text-caption text-muted-foreground">
                  PDF, up to 10&nbsp;MB.{pdf.uploaded ? ' Uploading replaces the stored card.' : ''}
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
      <form {...remove.enhance(onRemove)}>
        <input {...remove.fields.id.as('hidden', identity.id)} />
        {#if identity.key !== undefined && remove.fields.key}
          <input {...remove.fields.key.as('hidden', identity.key)} />
        {/if}
        <AlertDialog.Action type="submit" variant="destructive">Remove</AlertDialog.Action>
      </form>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>

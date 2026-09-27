<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { SubmitFunction } from '@sveltejs/kit';
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import CopyButton from '$lib/components/copy-button.svelte';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import { Input } from '$lib/components/ui/input';
  import { Spinner } from '$lib/components/ui/spinner';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import { zonedDateFormat } from '$lib/wall-clock';

  /**
   * A printable card and the recipe for making one, for the table card and
   * every partner's window card. The page owns the `?/uploadPdf` and
   * `?/removePdf` actions; this says how they went.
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
  } = $props();

  let busy = $state<'upload' | 'remove' | null>(null);
  let removeOpen = $state(false);

  let dateFormat = $derived(
    zonedDateFormat(timezone, { month: 'short', day: 'numeric', year: 'numeric' })
  );

  function track(which: 'upload' | 'remove'): SubmitFunction {
    return () => {
      busy = which;
      removeOpen = false;
      return async ({ result, update }) => {
        busy = null;
        await update();
        if (result.type === 'success') {
          toast.success(which === 'upload' ? 'Card uploaded.' : 'Card removed.');
        } else if (result.type === 'failure') {
          toast.error(result.data?.pdfMessage ?? 'That did not work.');
        }
      };
    };
  }
</script>

{#snippet step(n: number, stepTitle: string, body: Snippet)}
  <li class="flex gap-4">
    <span
      class="grid size-8 shrink-0 place-items-center rounded-full bg-foreground font-display text-sm text-background"
      aria-hidden="true"
    >
      {n}
    </span>
    <div class="flex min-w-0 flex-1 flex-col gap-2.5 pt-1">
      <p class="text-sm font-bold">{stepTitle}</p>
      {@render body()}
    </div>
  </li>
{/snippet}

<Card.Root>
  <Card.Header>
    <Card.Title class="text-lg font-bold">{title}</Card.Title>
    <Card.Description>{@render description()}</Card.Description>
  </Card.Header>
  <Card.Content class="flex flex-col gap-5">
    {#if pdf.uploaded}
      <div class="flex flex-wrap items-center gap-3 rounded-xl bg-background p-4">
        <div class="min-w-40 flex-1">
          <p class="text-sm font-bold">{fileLabel}</p>
          <p class="text-[13px] text-muted-foreground">
            PDF, 5.5 × 8.5 in{pdf.uploadedAt
              ? ` · uploaded ${dateFormat.format(pdf.uploadedAt)}`
              : ''}
          </p>
        </div>
        <Button href={pdfHref} download variant="cta-charcoal" size="cta-sm">
          <DownloadIcon data-icon="inline-start" />
          Download PDF
        </Button>
        <Button
          variant="ghost"
          size="cta-sm"
          disabled={busy !== null}
          onclick={() => (removeOpen = true)}
        >
          {#if busy === 'remove'}<Spinner data-icon="inline-start" />{/if}
          Remove
        </Button>
      </div>
    {/if}

    {#if prompt === null}
      <!-- The signup page fails without a welcome offer, so there is nothing to print. -->
      <Alert.Root variant="destructive">
        <CircleAlertIcon />
        <Alert.Description>
          This restaurant has no welcome offer, so there is nothing to put on a card, and its signup
          page won't work until that's fixed.
        </Alert.Description>
      </Alert.Root>
    {:else}
      <!-- Open until a card is stored; a fresh upload folds it away. -->
      <details open={!pdf.uploaded} class="group">
        <summary class="cursor-pointer text-sm font-bold group-open:mb-5">
          {pdf.uploaded ? 'Design a new card' : 'How to make the card'}
        </summary>
        <ol class="flex flex-col gap-6">
          {#snippet download()}
            <p class="text-[13px] text-muted-foreground">
              The agent places this exact file on the card and must not redraw or recolour it.
            </p>
            <Button href={svgHref} download variant="cta-outline" size="cta-sm" class="self-start">
              <DownloadIcon data-icon="inline-start" />
              QR code SVG
            </Button>
          {/snippet}
          {@render step(1, 'Download the QR code', download)}

          {#snippet copy()}
            <div class="flex flex-wrap items-start gap-2">
              <details class="min-w-0 flex-1 rounded-xl bg-background px-3 py-2.5">
                <summary class="cursor-pointer text-[13px] font-bold">Show the prompt</summary>
                <pre class="mt-2 font-mono text-xs whitespace-pre-wrap">{prompt}</pre>
              </details>
              <CopyButton value={prompt} what="prompt" />
            </div>
          {/snippet}
          {@render step(2, 'Copy the prompt', copy)}

          {#snippet handOff()}
            <p class="text-[13px] text-muted-foreground">
              Claude, ChatGPT or whatever you use: attach the SVG, paste the prompt and ask for a
              print-ready PDF.
            </p>
          {/snippet}
          {@render step(3, 'Give both to an AI agent', handOff)}

          {#snippet upload()}
            <form
              method="post"
              action="?/uploadPdf"
              enctype="multipart/form-data"
              use:enhance={track('upload')}
              class="flex flex-col gap-2"
            >
              <label for="pdf" class="sr-only">PDF file</label>
              <Input id="pdf" name="pdf" type="file" accept={pdfAccept} required />
              <p class="text-[13px] text-muted-foreground">
                PDF, up to 10 MB.{pdf.uploaded ? ' Replaces the stored card.' : ''}
              </p>
              <Button
                type="submit"
                variant="cta-charcoal"
                size="cta-sm"
                class="self-start"
                disabled={busy !== null}
              >
                {#if busy === 'upload'}<Spinner data-icon="inline-start" />{/if}
                {pdf.uploaded ? 'Replace card' : 'Upload card'}
              </Button>
            </form>
          {/snippet}
          {@render step(4, 'Upload the finished PDF', upload)}
        </ol>
      </details>
    {/if}
  </Card.Content>
</Card.Root>

<AlertDialog.Root bind:open={removeOpen}>
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>Remove the {fileLabel.toLowerCase()}?</AlertDialog.Title>
      <AlertDialog.Description>
        The file is deleted and there is no undo. The QR code and its downloads are not affected.
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel>Keep it</AlertDialog.Cancel>
      <form method="post" action="?/removePdf" use:enhance={track('remove')}>
        <AlertDialog.Action type="submit" variant="destructive">Remove</AlertDialog.Action>
      </form>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>

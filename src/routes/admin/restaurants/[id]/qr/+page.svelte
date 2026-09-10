<script lang="ts">
  import { page } from '$app/state';
  import type { Snippet } from 'svelte';
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import Seo from '$lib/components/seo.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import { Separator } from '$lib/components/ui/separator';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Card from '$lib/components/ui/card';
  import CheckIcon from '@lucide/svelte/icons/check';
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import CopyIcon from '@lucide/svelte/icons/copy';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import FileTextIcon from '@lucide/svelte/icons/file-text';
  import UploadIcon from '@lucide/svelte/icons/upload';
  import { zonedDateFormat } from '$lib/wall-clock';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let uploading = $state(false);
  let removing = $state(false);
  let removeOpen = $state(false);
  let copied = $state(false);
  let copiedUrl = $state(false);

  // The file input is visually hidden behind a styled trigger, so the chosen
  // file's name is the only thing telling the admin something is staged.
  let fileInput: HTMLInputElement | null = $state(null);
  let fileName: string | null = $state(null);

  /**
   * The steps follow the stored PDF until the admin says otherwise: a
   * restaurant with a card printed doesn't need the recipe under it, but the
   * one time it does — designing a replacement — is a click away. `null` means
   * "nobody has decided", which is what lets a fresh upload collapse them.
   */
  let stepsOpen: boolean | null = $state(null);
  let showSteps = $derived(stepsOpen ?? !data.pdf.uploaded);

  const base = $derived(`/admin/restaurants/${data.restaurant.id}/qr`);

  // Pinned to the restaurant's zone so SSR and the viewer's browser agree on
  // which day the PDF was uploaded.
  let dateFormat = $derived(
    zonedDateFormat(data.restaurant.timezone, { month: 'short', day: 'numeric', year: 'numeric' })
  );

  /**
   * The remove confirmation is closed from here, as the request goes out:
   * `AlertDialog.Action` only dismisses the dialog while it *is* the button,
   * and given `type="submit"` inside the form it becomes the form's submitter
   * and that behaviour goes with it (same as the logo removal on Settings).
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

  async function copy(text: string, done: (value: boolean) => void, label: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Denied or unfocused — the text is right there, so say so rather than
      // failing silently.
      toast.error(`Couldn't copy — select the ${label} and copy it by hand.`);
      return;
    }
    done(true);
    setTimeout(() => done(false), 2000);
    toast.success(`${label[0].toUpperCase()}${label.slice(1)} copied.`);
  }
</script>

<Seo title="Signup QR code" description="The code guests scan, and its printable PDF." noindex />

<!--
  One numbered step of the card recipe. The connector line is drawn by the step
  above its own marker, so the last step doesn't trail one into empty space.
-->
{#snippet step(n: number, last: boolean, title: string, hint: string, action: Snippet)}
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
        <p class="text-sm font-medium">{title}</p>
        <p class="text-sm text-muted-foreground">{hint}</p>
      </div>
      {@render action()}
    </div>
  </li>
{/snippet}

<div class="flex flex-col gap-6">
  <div class="flex flex-wrap items-start justify-between gap-3">
    <div>
      <h2 class="font-display text-2xl font-semibold">Signup QR code</h2>
      <p class="mt-1 text-sm text-muted-foreground">
        The code guests scan to join the VIP club, and the table card it gets printed on. A sign for
        a partner business gets its own code, on
        <a class="underline" href="/admin/restaurants/{page.params.id}/partners">Partner signs</a>.
      </p>
    </div>
    <Badge variant={data.pdf.uploaded ? 'secondary' : 'outline'} class="rounded-full">
      {data.pdf.uploaded ? 'Card ready to print' : 'No card yet'}
    </Badge>
  </div>

  {#if form && 'pdfSaved' in form}
    <Alert.Root>
      <CircleCheckIcon />
      <Alert.Description>PDF uploaded.</Alert.Description>
    </Alert.Root>
  {/if}
  {#if form && 'pdfRemoved' in form}
    <Alert.Root>
      <CircleCheckIcon />
      <Alert.Description>PDF removed.</Alert.Description>
    </Alert.Root>
  {/if}
  {#if form && 'pdfMessage' in form}
    <Alert.Root variant="destructive">
      <CircleAlertIcon />
      <Alert.Description>{form.pdfMessage}</Alert.Description>
    </Alert.Root>
  {/if}

  <!-- The printable card leads: it is the thing an admin comes here to get,
       and the QR code below is the ingredient it is made from. -->
  <Card.Root>
    <Card.Header>
      <Card.Title>Printable table card</Card.Title>
      <Card.Description>
        A half-Letter card (5.5 × 8.5 in) for the table, designed by whatever AI agent you use — the
        app doesn't generate PDFs itself — and kept here so it can be reprinted without redesigning
        it.
      </Card.Description>
    </Card.Header>
    <Card.Content class="flex flex-col gap-6">
      {#if data.pdf.uploaded}
        <div class="flex flex-wrap items-center gap-4 rounded-lg border bg-muted/40 p-4">
          <div class="grid size-12 shrink-0 place-items-center rounded-md border bg-card">
            <FileTextIcon class="size-6 text-primary-ink" />
          </div>
          <div class="min-w-40 flex-1">
            <p class="text-sm font-medium">Table card</p>
            <p class="text-xs text-muted-foreground">
              PDF, 5.5 × 8.5 in{data.pdf.uploadedAt
                ? ` · uploaded ${dateFormat.format(data.pdf.uploadedAt)}`
                : ''}
            </p>
          </div>
          <div class="flex items-center gap-2">
            <Button href="{base}/pdf" download>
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

      {#if data.prompt === null}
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
        {#if data.pdf.uploaded}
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
                <Button href="{base}/download" download variant="outline" size="sm">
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
                  <Button
                    variant="ghost"
                    size="sm"
                    onclick={() => copy(data.prompt ?? '', (v) => (copied = v), 'prompt')}
                  >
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
                  class="max-h-56 overflow-auto p-3 font-mono text-xs whitespace-pre-wrap">{data.prompt}</pre>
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
                  accept={data.pdfAccept}
                  class="sr-only"
                  onchange={(e) => (fileName = e.currentTarget.files?.[0]?.name ?? null)}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onclick={() => fileInput?.click()}
                >
                  <UploadIcon />
                  Choose PDF
                </Button>
                {#if fileName}
                  <span class="max-w-56 truncate text-sm">{fileName}</span>
                  <Button type="submit" size="sm" disabled={uploading || removing}>
                    {#if uploading}<Spinner />{/if}
                    {data.pdf.uploaded ? 'Replace card' : 'Upload card'}
                  </Button>
                {:else}
                  <span class="text-xs text-muted-foreground">
                    PDF, up to 10 MB.{data.pdf.uploaded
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
              uploadStep
            )}
          </ol>
        {/if}
      {/if}
    </Card.Content>
  </Card.Root>

  <!-- The code itself, second: it is what the card is built from, and the
       downloads a sign printer needs on their own. -->
  <Card.Root>
    <Card.Header>
      <Card.Title>The QR code</Card.Title>
      <Card.Description>
        It points at the signup page and never changes, so a code printed today keeps working.
      </Card.Description>
    </Card.Header>
    <Card.Content class="flex flex-wrap items-start gap-6">
      <div class="w-44 shrink-0 rounded-lg border bg-white p-3 [&_svg]:size-full">
        {@html data.qrSvg}
      </div>
      <div class="flex min-w-56 flex-1 flex-col gap-4">
        <div>
          <p class="text-xs font-medium tracking-wide text-muted-foreground uppercase">Opens</p>
          <div class="mt-1.5 flex items-start gap-1.5">
            <code class="min-w-0 flex-1 rounded bg-muted px-2 py-1.5 font-mono text-xs break-all">
              {data.signupUrl}
            </code>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Copy signup link"
              onclick={() => copy(data.signupUrl, (v) => (copiedUrl = v), 'link')}
            >
              {#if copiedUrl}<CheckIcon />{:else}<CopyIcon />{/if}
            </Button>
          </div>
        </div>
        <Separator />
        <div class="flex flex-col gap-2">
          <div class="flex flex-wrap gap-2">
            <Button href="{base}/download" download variant="outline" size="sm">
              <DownloadIcon />
              SVG
            </Button>
            <Button href="{base}/download?format=png" download variant="outline" size="sm">
              <DownloadIcon />
              PNG
            </Button>
          </div>
          <p class="text-xs text-muted-foreground">
            SVG for sign printers and the table card, PNG for everything else.
          </p>
        </div>
      </div>
    </Card.Content>
  </Card.Root>
</div>

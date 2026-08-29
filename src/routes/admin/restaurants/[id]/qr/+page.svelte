<script lang="ts">
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import BackLink from '$lib/components/admin/back-link.svelte';
  import Seo from '$lib/components/seo.svelte';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Card from '$lib/components/ui/card';
  import * as Field from '$lib/components/ui/field';
  import CheckIcon from '@lucide/svelte/icons/check';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import CopyIcon from '@lucide/svelte/icons/copy';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import { zonedDateFormat } from '$lib/wall-clock';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let uploading = $state(false);
  let removing = $state(false);
  let removeOpen = $state(false);
  let copied = $state(false);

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
      await update({ reset: result.type === 'success' });
    };
  }

  async function copyPrompt() {
    if (data.prompt === null) return;
    try {
      await navigator.clipboard.writeText(data.prompt);
    } catch {
      // Denied or unfocused — the text is right there, so say so rather than
      // failing silently.
      toast.error("Couldn't copy — select the prompt text and copy it by hand.");
      return;
    }
    copied = true;
    setTimeout(() => (copied = false), 2000);
    toast.success('Prompt copied.');
  }
</script>

<Seo title="Signup QR code" description="The code guests scan, and its printable PDF." noindex />

<div class="flex flex-col gap-6">
  <BackLink href="/admin/restaurants/{data.restaurant.id}" label={data.restaurant.name} />

  <Card.Root>
    <Card.Header>
      <Card.Title>Signup QR code</Card.Title>
      <Card.Description>
        Guests scan this to join the VIP club. It points at the signup page and never changes, so a
        code printed today keeps working.
        <span class="mt-1 block font-mono text-xs break-all">{data.signupUrl}</span>
      </Card.Description>
    </Card.Header>
    <Card.Content class="flex flex-wrap items-center gap-6">
      <div class="w-48 bg-white p-3 [&_svg]:size-full">
        {@html data.qrSvg}
      </div>
      <div class="flex flex-col items-start gap-2">
        <Button href="/admin/restaurants/{data.restaurant.id}/qr/download" download variant="outline">
          <DownloadIcon />
          Download SVG
        </Button>
        <Button
          href="/admin/restaurants/{data.restaurant.id}/qr/download?format=png"
          download
          variant="outline"
        >
          <DownloadIcon />
          Download PNG
        </Button>
        <p class="text-xs text-muted-foreground">SVG for sign printers, PNG for everything else.</p>
      </div>
    </Card.Content>
  </Card.Root>

  <Card.Root>
    <Card.Header>
      <Card.Title>Design a printable PDF</Card.Title>
      <Card.Description>
        A half-Letter table card (5.5 × 8.5 in), designed by whatever AI agent you use — the app
        doesn't generate PDFs itself.
      </Card.Description>
    </Card.Header>
    <Card.Content class="flex flex-col gap-4">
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
        <ol class="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Download the QR code SVG above.</li>
          <li>Copy this prompt.</li>
          <li>Give both to an AI agent (Claude, ChatGPT, …) and let it design the card.</li>
          <li>Upload the finished PDF below.</li>
        </ol>
        <div class="flex flex-col gap-2">
          <div>
            <Button variant="outline" size="sm" onclick={copyPrompt}>
              {#if copied}
                <CheckIcon />
                Copied
              {:else}
                <CopyIcon />
                Copy prompt
              {/if}
            </Button>
          </div>
          <pre
            class="max-h-64 overflow-auto rounded-md border bg-muted/50 p-4 font-mono text-xs whitespace-pre-wrap">{data.prompt}</pre>
        </div>
      {/if}
    </Card.Content>
  </Card.Root>

  <Card.Root>
    <Card.Header>
      <Card.Title>Printable PDF</Card.Title>
      <Card.Description>
        The finished card, kept here so it can be reprinted without redesigning it.
      </Card.Description>
    </Card.Header>
    <Card.Content class="flex flex-col gap-4">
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

      {#if data.pdf.uploaded}
        <div class="flex flex-wrap items-center gap-3">
          <p class="flex items-center gap-2 text-sm">
            <CircleCheckIcon class="size-4 text-primary-ink" />
            Uploaded{data.pdf.uploadedAt ? ` ${dateFormat.format(data.pdf.uploadedAt)}` : ''}
          </p>
          <Button
            href="/admin/restaurants/{data.restaurant.id}/qr/pdf"
            download
            variant="outline"
            size="sm"
          >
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
                <Button {...props} variant="ghost" size="sm" disabled={uploading || removing}>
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
      {/if}

      <form
        method="post"
        action="?/uploadPdf"
        enctype="multipart/form-data"
        use:enhance={() => track('upload')}
        class="flex flex-col gap-4"
      >
        <Field.Field>
          <Field.FieldLabel for="pdf">PDF file</Field.FieldLabel>
          <Input id="pdf" name="pdf" type="file" accept={data.pdfAccept} />
          <Field.FieldDescription>
            PDF, up to 10 MB.{data.pdf.uploaded ? ' Uploading replaces the current file.' : ''}
          </Field.FieldDescription>
        </Field.Field>
        <div>
          <Button type="submit" disabled={uploading || removing}>
            {#if uploading}
              <Spinner />
            {/if}
            {data.pdf.uploaded ? 'Replace PDF' : 'Upload PDF'}
          </Button>
        </div>
      </form>
    </Card.Content>
  </Card.Root>
</div>

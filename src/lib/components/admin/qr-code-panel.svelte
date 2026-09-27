<script lang="ts">
  import CopyButton from '$lib/components/copy-button.svelte';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import DownloadIcon from '@lucide/svelte/icons/download';

  /**
   * A signup QR code: the code, the URL it opens, and its downloads. Shared by
   * the restaurant's QR page and each partner code's.
   */
  let {
    qrSvg,
    signupUrl,
    downloadHref,
    description
  }: {
    /** Server-rendered by `qrSvg`, which pins the code dark on white. */
    qrSvg: string;
    signupUrl: string;
    /** The PNG download; `?format=svg` is the SVG. */
    downloadHref: string;
    description: string;
  } = $props();
</script>

<Card.Root>
  <Card.Header>
    <Card.Title class="text-lg font-bold">The QR code</Card.Title>
    <Card.Description>{description}</Card.Description>
  </Card.Header>
  <Card.Content class="flex flex-wrap items-start gap-6">
    <!-- A printed code is black on white whatever the console's theme. -->
    <div class="w-40 shrink-0 rounded-xl bg-white p-3 [&_svg]:size-full">
      {@html qrSvg}
    </div>
    <div class="flex min-w-56 flex-1 flex-col gap-4">
      <div class="flex items-start gap-2">
        <code
          class="min-w-0 flex-1 rounded-xl bg-background px-3 py-3 font-mono text-[13px] break-all"
        >
          {signupUrl}
        </code>
        <CopyButton value={signupUrl} />
      </div>
      <div class="flex flex-wrap gap-2">
        <Button href="{downloadHref}?format=svg" download variant="cta-outline" size="cta-sm">
          <DownloadIcon data-icon="inline-start" />
          SVG
        </Button>
        <Button href={downloadHref} download variant="cta-outline" size="cta-sm">
          <DownloadIcon data-icon="inline-start" />
          PNG
        </Button>
      </div>
      <p class="text-[13px] text-muted-foreground">
        SVG for sign printers and the card, PNG for everything else.
      </p>
    </div>
  </Card.Content>
</Card.Root>

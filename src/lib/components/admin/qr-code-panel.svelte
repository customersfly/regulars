<script lang="ts">
  import CopyButton from '#lib/components/copy-button.svelte';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import DownloadIcon from '@lucide/svelte/icons/download';

  /**
   * A signup QR code: the code, the URL it opens, and its downloads. Shared by
   * the restaurant's QR page and each partner code's.
   */
  let {
    qrSvg,
    signupUrl,
    downloadHref,
    description,
    hint
  }: {
    /** Server-rendered by `qrSvg`, which pins the code dark on white. */
    qrSvg: string;
    signupUrl: string;
    /** The PNG download; `?format=svg` is the SVG. */
    downloadHref: string;
    description: string;
    /** A line under the downloads, where there is something to say about them. */
    hint?: string;
  } = $props();
</script>

<Card.Root class="gap-0 p-6">
  <Card.Title>The QR code</Card.Title>
  <p class="mt-1.5 text-caption leading-relaxed text-muted-foreground">{description}</p>
  <div class="mt-5 flex flex-wrap items-start gap-6">
    <!-- A printed code is black on white whatever the console's theme. -->
    <div class="w-44 shrink-0 rounded-xl bg-white p-3 ring-1 ring-border [&_svg]:size-full">
      {@html qrSvg}
    </div>
    <div class="flex min-w-56 flex-1 flex-col gap-5">
      <div>
        <p class="text-sm font-semibold text-muted-foreground">Opens</p>
        <div class="mt-2 flex items-start gap-2">
          <code
            class="min-w-0 flex-1 rounded-xl bg-background px-3 py-2.5 font-mono text-caption break-all"
          >
            {signupUrl}
          </code>
          <CopyButton value={signupUrl} />
        </div>
      </div>
      <div class="flex flex-col gap-2 border-t border-background pt-4">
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
        {#if hint}
          <p class="text-caption text-muted-foreground">{hint}</p>
        {/if}
      </div>
    </div>
  </div>
</Card.Root>

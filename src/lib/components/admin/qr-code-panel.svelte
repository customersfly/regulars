<script lang="ts">
  import { OUTLINE_BUTTON } from '$lib/components/admin/styles';
  import CopyButton from '$lib/components/copy-button.svelte';
  import { Button } from '$lib/components/ui/button';
  import DownloadIcon from '@lucide/svelte/icons/download';

  /**
   * A signup QR code on its card: the code, the URL it opens, and its SVG and
   * PNG downloads. Shared by the restaurant's QR page and each partner code's.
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
    /** The download endpoint; `?format=png` is appended for the raster. */
    downloadHref: string;
    description: string;
    /** A line under the downloads, where there is something to say about them. */
    hint?: string;
  } = $props();
</script>

<section class="rounded-3xl bg-card p-6 shadow-hard">
  <h2 class="text-xl font-bold">The QR code</h2>
  <p class="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{description}</p>
  <div class="mt-5 flex flex-wrap items-start gap-6">
    <!-- A printed code is black on white whatever the console's theme. -->
    <div class="w-44 shrink-0 rounded-xl bg-white p-3 ring-1 ring-border [&_svg]:size-full">
      <!-- eslint-disable-next-line svelte/no-at-html-tags -->
      {@html qrSvg}
    </div>
    <div class="flex min-w-56 flex-1 flex-col gap-5">
      <div>
        <p class="text-sm font-semibold text-muted-foreground">Opens</p>
        <div class="mt-2 flex items-start gap-2">
          <code
            class="min-w-0 flex-1 rounded-xl bg-background px-3 py-2.5 font-mono text-[13px] break-all"
          >
            {signupUrl}
          </code>
          <CopyButton value={signupUrl} noun="link" />
        </div>
      </div>
      <div class="flex flex-col gap-2 border-t border-background pt-4">
        <div class="flex flex-wrap gap-2">
          <Button
            href={downloadHref}
            download
            variant="outline"
            size="cta-sm"
            class={OUTLINE_BUTTON}
          >
            <DownloadIcon />
            SVG
          </Button>
          <Button
            href="{downloadHref}?format=png"
            download
            variant="outline"
            size="cta-sm"
            class={OUTLINE_BUTTON}
          >
            <DownloadIcon />
            PNG
          </Button>
        </div>
        {#if hint}
          <p class="text-[13px] text-muted-foreground">{hint}</p>
        {/if}
      </div>
    </div>
  </div>
</section>

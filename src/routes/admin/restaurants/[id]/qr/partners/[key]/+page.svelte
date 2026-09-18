<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import CardRecipe from '$lib/components/admin/card-recipe.svelte';
  import Chip from '$lib/components/admin/chip.svelte';
  import CopyButton from '$lib/components/copy-button.svelte';
  import Notice from '$lib/components/admin/notice.svelte';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import { OUTLINE_BUTTON } from '$lib/components/admin/styles';
  import { Button } from '$lib/components/ui/button';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import type { ActionData, PageData } from './$types';

  // A sub-page of QR & print: no back link and no restaurant name of its own.
  let { data, form }: { data: PageData; form: ActionData } = $props();

  const base = $derived(`/admin/restaurants/${data.restaurant.id}/qr/partners/${data.partner.key}`);
  const num = new Intl.NumberFormat('en-US');
</script>

<Seo title="{data.partner.name} partner code" description="A partner's QR code and card." noindex />

<SectionHeading title={data.partner.name}>
  {#snippet description()}
    Partner code · {num.format(data.partner.signups)}
    {data.partner.signups === 1 ? 'signup' : 'signups'}, {num.format(data.partner.used)} used their gift{data
      .partner.retired
      ? ' · retired, still credited'
      : ''}.
  {/snippet}
  {#snippet actions()}
    <Chip class="shadow-hard">
      {data.pdf.uploaded ? 'Card ready to print' : 'No card yet'}
    </Chip>
  {/snippet}
</SectionHeading>

<div class="flex flex-col gap-4">
  {#if form && 'pdfSaved' in form}
    <Notice>PDF uploaded.</Notice>
  {/if}
  {#if form && 'pdfRemoved' in form}
    <Notice>PDF removed.</Notice>
  {/if}
  {#if form && 'pdfMessage' in form}
    <Notice tone="alert">{form.pdfMessage}</Notice>
  {/if}

  <!-- The code first and the card recipe after it: the same order the
       restaurant's own QR page uses, since the code is what an admin is most
       often asked for and the recipe is the long, occasional job. -->
  <section class="rounded-xl bg-card p-6 shadow-hard">
    <h2 class="text-xl font-bold">The QR code</h2>
    <p class="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
      The restaurant's signup page with this partner's key on the end. It never changes.
    </p>
    <div class="mt-5 flex flex-wrap items-start gap-6">
      <!-- A printed code is black on white whatever the console's theme. -->
      <div class="w-44 shrink-0 rounded-xl bg-white p-3 ring-1 ring-border [&_svg]:size-full">
        <!-- eslint-disable-next-line svelte/no-at-html-tags -->
        {@html data.qrSvg}
      </div>
      <div class="flex min-w-56 flex-1 flex-col gap-5">
        <div>
          <p class="text-sm font-semibold text-muted-foreground">Opens</p>
          <div class="mt-2 flex items-start gap-2">
            <code
              class="min-w-0 flex-1 rounded-xl bg-background px-3 py-2.5 font-mono text-[13px] break-all"
            >
              {data.signupUrl}
            </code>
            <CopyButton value={data.signupUrl} noun="link" />
          </div>
        </div>
        <div class="flex flex-wrap gap-2 border-t border-background pt-4">
          <Button
            href="{base}/download"
            download
            variant="outline"
            size="cta-sm"
            class={OUTLINE_BUTTON}
          >
            <DownloadIcon />
            SVG
          </Button>
          <Button
            href="{base}/download?format=png"
            download
            variant="outline"
            size="cta-sm"
            class={OUTLINE_BUTTON}
          >
            <DownloadIcon />
            PNG
          </Button>
        </div>
      </div>
    </div>
  </section>

  <CardRecipe
    title="Printable window card"
    fileLabel="Window card"
    prompt={data.prompt}
    pdf={data.pdf}
    pdfAccept={data.pdfAccept}
    svgHref="{base}/download"
    pdfHref="{base}/pdf"
    timezone={data.restaurant.timezone}
  >
    {#snippet description()}
      A half-Letter card (5.5 × 8.5 in) for {data.partner.name}'s window, made the same way as the
      table card. The prompt tells the agent where it hangs, and the code on it credits this
      partner.
    {/snippet}
  </CardRecipe>
</div>

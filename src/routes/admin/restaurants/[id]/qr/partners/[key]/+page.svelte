<script lang="ts">
  import { formatCount } from '$lib/format';
  import Seo from '$lib/components/seo.svelte';
  import CardRecipe from '$lib/components/admin/card-recipe.svelte';
  import Chip from '$lib/components/admin/chip.svelte';
  import Notice from '$lib/components/admin/notice.svelte';
  import QrCodePanel from '$lib/components/admin/qr-code-panel.svelte';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import type { ActionData, PageData } from './$types';

  // A sub-page of QR & print: no back link and no restaurant name of its own.
  let { data, form }: { data: PageData; form: ActionData } = $props();

  const base = $derived(`/admin/restaurants/${data.restaurant.id}/qr/partners/${data.partner.key}`);
</script>

<Seo title="{data.partner.name} partner code" description="A partner's QR code and card." noindex />

<SectionHeading title={data.partner.name}>
  {#snippet description()}
    Partner code · {formatCount(data.partner.signups)}
    {data.partner.signups === 1 ? 'signup' : 'signups'}, {formatCount(data.partner.used)} used their gift{data
      .partner.retired
      ? ' · retired, still credited'
      : ''}.
  {/snippet}
  {#snippet actions()}
    <Chip tone="ground">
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
  <QrCodePanel
    qrSvg={data.qrSvg}
    signupUrl={data.signupUrl}
    downloadHref="{base}/download"
    description="The restaurant's signup page with this partner's key on the end. It never changes."
  />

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

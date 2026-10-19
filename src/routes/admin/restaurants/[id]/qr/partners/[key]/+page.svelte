<script lang="ts">
  import { countOf, formatCount } from '#lib/format.js';
  import Seo from '#lib/components/seo.svelte';
  import CardRecipe from '#lib/components/admin/card-recipe.svelte';
  import QrCodePanel from '#lib/components/admin/qr-code-panel.svelte';
  import SectionHeading from '#lib/components/admin/section-heading.svelte';
  import { removePartnerCard, uploadPartnerCard } from '../../qr.remote';
  import type { PageData } from './$types';

  // A sub-page of QR & print: no back link and no restaurant name of its own.
  let { data }: { data: PageData } = $props();

  // The owner's endpoints, which admins reach too.
  let downloads = $derived(`/dashboard/${data.restaurant.slug}/qr/partners/${data.partner.key}`);
  // One instance per card: Kit keeps a form's issues for the visit, and another
  // partner's card opens on this same page.
  let card = $derived(`${data.restaurant.id}:${data.partner.key}`);
  let upload = $derived(uploadPartnerCard.for(card));
  let remove = $derived(removePartnerCard.for(card));
</script>

<Seo title="{data.partner.name} partner code" description="A partner’s QR code and card." noindex />

<SectionHeading title={data.partner.name}>
  {#snippet description()}
    Partner code · {countOf(data.partner.signups, 'signup')}, {formatCount(data.partner.used)} used their
    gift{data.partner.retired ? ' · retired, still credited' : ''}.
  {/snippet}
</SectionHeading>

<!-- The code first and the card recipe after it, as on the restaurant's own QR page. -->
<div class="flex flex-col gap-4">
  <QrCodePanel
    qrSvg={data.qrSvg}
    signupUrl={data.signupUrl}
    downloadHref={downloads}
    description="The restaurant’s signup page with this partner’s key on the end. It never changes."
  />

  <CardRecipe
    title="Printable window card"
    fileLabel="Window card"
    prompt={data.prompt}
    pdf={data.pdf}
    pdfAccept={data.pdfAccept}
    svgHref="{downloads}?format=svg"
    pdfHref="{downloads}/pdf"
    timezone={data.restaurant.timezone}
    {upload}
    {remove}
    identity={{ id: data.restaurant.id, key: data.partner.key }}
  >
    {#snippet description()}
      A 5.5&nbsp;×&nbsp;8.5&nbsp;in card for {data.partner.name}’s window, made the same way as the
      table card; the code on it credits this partner.
    {/snippet}
  </CardRecipe>
</div>

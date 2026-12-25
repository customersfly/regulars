<script lang="ts">
  import { page } from '$app/state';
  import { countOf } from '#lib/format.js';
  import Seo from '#lib/components/seo.svelte';
  import PrintCard from '#lib/components/admin/print-card.svelte';
  import SectionHeading from '#lib/components/admin/section-heading.svelte';
  import { getPartnerPrint } from '../../qr.remote';

  // A sub-page of QR & print: no back link and no restaurant name of its own.
  const data = $derived(await getPartnerPrint({ id: page.params.id!, key: page.params.key! }));
  let p = $derived(data.partner);
  let base = $derived(`/admin/restaurants/${data.restaurant.id}/qr`);
  let query = $derived(`partner=${encodeURIComponent(p.key)}`);
</script>

<Seo title="{p.name} partner code" description="A partner’s QR code and card." noindex />

<SectionHeading title={p.name}>
  {#snippet description()}
    Partner code · {countOf(p.signups, 'signup')}{p.retired ? ' · retired, still credited' : ''}.
  {/snippet}
</SectionHeading>

<div class="flex flex-col gap-4">
  <PrintCard
    restaurantId={data.restaurant.id}
    timezone={data.restaurant.timezone}
    print={data.print}
    fileLabel="Window card"
    codeHint="The restaurant’s signup page with this partner’s key on the end. It never changes."
    cardHint="A 5.5 × 8.5 in card for {p.name}’s window, made the same way as the table card; the code on it credits this partner."
    downloads={{
      png: `${base}/download?${query}`,
      svg: `${base}/download?format=svg&${query}`,
      pdf: `${base}/card?${query}`,
    }}
  />
</div>

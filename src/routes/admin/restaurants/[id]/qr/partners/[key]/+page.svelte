<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import CardRecipe from '$lib/components/admin/card-recipe.svelte';
  import CopyButton from '$lib/components/copy-button.svelte';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import { Separator } from '$lib/components/ui/separator';
  import * as Alert from '$lib/components/ui/alert';
  import * as Card from '$lib/components/ui/card';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import type { ActionData, PageData } from './$types';

  /**
   * One partner code: its figures, its printable window card, and the code
   * itself. A sub-page of QR & print, which the restaurant's rail keeps lit — so,
   * like the five pages the rail names, it carries no back link and no
   * restaurant name of its own (decisions.md §44).
   */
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
    <Badge variant={data.pdf.uploaded ? 'secondary' : 'outline'} class="rounded-full">
      {data.pdf.uploaded ? 'Card ready to print' : 'No card yet'}
    </Badge>
  {/snippet}
</SectionHeading>

<div class="flex flex-col gap-6">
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

  <!-- The code first and the card recipe after it — the same order the
       restaurant's own QR page uses, since the code is what an admin is most
       often asked for and the recipe is the long, occasional job. -->
  <Card.Root>
    <Card.Header>
      <Card.Title>The QR code</Card.Title>
      <Card.Description>
        The restaurant's signup page with this partner's key on the end. It never changes.
      </Card.Description>
    </Card.Header>
    <Card.Content class="flex flex-wrap items-start gap-6">
      <div class="w-44 shrink-0 rounded-lg border bg-white p-3 [&_svg]:size-full">
        <!-- eslint-disable-next-line svelte/no-at-html-tags -->
        {@html data.qrSvg}
      </div>
      <div class="flex min-w-56 flex-1 flex-col gap-4">
        <div>
          <p class="text-sm font-medium text-muted-foreground">Opens</p>
          <div class="mt-1.5 flex items-start gap-1.5">
            <code class="min-w-0 flex-1 rounded bg-muted px-2 py-1.5 font-mono text-xs break-all">
              {data.signupUrl}
            </code>
            <CopyButton value={data.signupUrl} noun="link" />
          </div>
        </div>
        <Separator />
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
      </div>
    </Card.Content>
  </Card.Root>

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

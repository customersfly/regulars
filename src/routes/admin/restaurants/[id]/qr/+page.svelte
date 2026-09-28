<script lang="ts">
  import { DIRECT_SOURCE } from '$lib/constants';
  import { countOf, formatCount } from '$lib/format';
  import type { SubmitFunction } from '@sveltejs/kit';
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import Seo from '$lib/components/seo.svelte';
  import CardRecipe from '$lib/components/admin/card-recipe.svelte';
  import CopyButton from '$lib/components/copy-button.svelte';
  import QrCodePanel from '$lib/components/admin/qr-code-panel.svelte';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import * as Alert from '$lib/components/ui/alert';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import * as Dialog from '$lib/components/ui/dialog';
  import * as Field from '$lib/components/ui/field';
  import { Input } from '$lib/components/ui/input';
  import { Spinner } from '$lib/components/ui/spinner';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import SignpostIcon from '@lucide/svelte/icons/signpost';
  import { signupPath } from '$lib/guest-links';
  import { slugify } from '$lib/slugify';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  let base = $derived(`/admin/restaurants/${data.restaurant.id}/qr`);
  // The owner's endpoints, which admins reach too.
  let downloads = $derived(`/dashboard/${data.restaurant.slug}/qr`);

  let addOpen = $state(false);
  // Local, not `form`: the retire actions fail with a message too, and a reopened dialog starts clean.
  let addError = $state<string | null>(null);
  let adding = $state(false);

  // The key follows the name until an admin types one themselves.
  let name = $state('');
  let typedKey = $state<string | null>(null);
  let key = $derived(typedKey ?? slugify(name));

  const add: SubmitFunction = () => {
    adding = true;
    return async ({ result, update }) => {
      adding = false;
      await update({ reset: false });
      // A refused key keeps the dialog open with its message.
      addError = result.type === 'failure' ? (result.data?.partnerMessage ?? null) : null;
      if (result.type === 'success') {
        addOpen = false;
        toast.success(`${result.data?.partnerAdded ?? 'The partner'} has its own code now.`);
        name = '';
        typedKey = null;
      }
    };
  };

  const retire: SubmitFunction = () => {
    return async ({ result, update }) => {
      await update();
      if (result.type === 'success' && result.data?.partnerRetired) {
        toast.success(`${result.data.partnerRetired} is retired. Its code still credits it.`);
      } else if (result.type === 'success' && result.data?.partnerRestored) {
        toast.success(`${result.data.partnerRestored} is live again.`);
      } else if (result.type === 'failure') {
        toast.error(result.data?.partnerMessage ?? "Couldn't change that partner.");
      }
    };
  };
</script>

{#snippet sourceLine(label: string, counts: { signups: number; used: number })}
  <p class="text-sm text-muted-foreground">
    <span class="font-bold text-foreground">{label}</span>:
    {countOf(counts.signups, 'signup')}, {formatCount(counts.used)} used their gift.
  </p>
{/snippet}

<Seo title="Signup QR code" description="The code guests scan, and its printable card." noindex />

<SectionHeading title="Signup QR code">
  {#snippet description()}
    The code guests scan to join the VIP club, the table card it gets printed on, and a code of its
    own for each partner business that puts one in its window.
  {/snippet}
  {#snippet actions()}
    <Badge variant="ground">{data.pdf.uploaded ? 'Card ready to print' : 'No card yet'}</Badge>
  {/snippet}
</SectionHeading>

<div class="flex flex-col gap-6">
  <QrCodePanel
    qrSvg={data.qrSvg}
    signupUrl={data.signupUrl}
    downloadHref={downloads}
    description="It points at the signup page and never changes, so a code printed today keeps working."
    hint="SVG for sign printers and the table card, PNG for everything else."
  />

  <CardRecipe
    title="Printable table card"
    fileLabel="Table card"
    prompt={data.prompt}
    pdf={data.pdf}
    pdfAccept={data.pdfAccept}
    svgHref="{downloads}?format=svg"
    pdfHref="{downloads}/pdf"
    timezone={data.restaurant.timezone}
  >
    {#snippet description()}
      A half-Letter card (5.5 × 8.5 in) for the table, designed by whatever AI agent you use (the
      app doesn't generate PDFs itself) and kept here so it can be reprinted without redesigning it.
    {/snippet}
  </CardRecipe>

  <Card.Root class="gap-0 p-6">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="text-xl font-bold">Partner codes</h2>
        <p class="mt-1.5 max-w-prose text-caption leading-relaxed text-muted-foreground">
          The same signup page and the same welcome offers, with a key on the end, so every guest
          who joins from a partner's window is credited to that partner. The key is printed, so it
          cannot be changed once a code is made.
        </p>
      </div>
      <Button variant="cta-charcoal" size="cta-sm" onclick={() => (addOpen = true)}>
        <PlusIcon data-icon="inline-start" />
        Add a partner
      </Button>
    </div>

    <div class="mt-5 flex flex-col gap-4">
      {#if data.partners.length || data.referred}
        <div>
          {@render sourceLine(DIRECT_SOURCE, data.direct)}
          {#if data.referred}{@render sourceLine('Referrals', data.referred)}{/if}
        </div>
      {/if}

      {#if data.partners.length}
        <ul class="flex flex-col gap-3">
          {#each data.partners as partner (partner.key)}
            <li
              class={[
                'flex flex-col gap-4 rounded-xl bg-background p-4 sm:flex-row sm:items-start',
                partner.retired && 'opacity-70'
              ]}
            >
              <div
                class="mx-auto size-24 shrink-0 rounded-lg bg-white p-1.5 sm:mx-0 [&_svg]:size-full"
              >
                {@html partner.qrSvg}
              </div>

              <div class="flex min-w-0 flex-1 flex-col gap-2">
                <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <h3 class="text-lg font-bold">{partner.name}</h3>
                  {#if partner.retired}
                    <Badge size="sm" variant="off" class="bg-card">Retired</Badge>
                  {/if}
                  <Badge size="sm" class="bg-card">
                    {partner.hasCard ? 'Card ready' : 'No card yet'}
                  </Badge>
                </div>

                <div class="flex flex-wrap items-center gap-2">
                  <code
                    class="min-w-0 truncate rounded-lg bg-card px-2.5 py-1.5 font-mono text-caption"
                    >{partner.url}</code
                  >
                  <CopyButton value={partner.url} />
                </div>

                <p class="text-sm tabular-nums">
                  <span class="font-bold">{formatCount(partner.signups)}</span>
                  {partner.signups === 1 ? 'signup' : 'signups'} ·
                  <span class="font-bold">{formatCount(partner.used)}</span> used their gift
                </p>

                <div class="mt-1 flex flex-wrap items-center gap-2">
                  <Button href="{base}/partners/{partner.key}" variant="cta-charcoal" size="cta-sm">
                    Card and code<span class="sr-only">: {partner.name}</span>
                    <ArrowRightIcon data-icon="inline-end" />
                  </Button>
                  <!-- Retired, not deleted, and reversible, so no confirmation. -->
                  <form
                    method="post"
                    action={partner.retired ? '?/restorePartner' : '?/retirePartner'}
                    use:enhance={retire}
                  >
                    <input type="hidden" name="key" value={partner.key} />
                    <Button type="submit" variant="ghost" size="cta-sm" class="font-bold">
                      {partner.retired ? 'Restore' : 'Retire'}<span class="sr-only"
                        >: {partner.name}</span
                      >
                    </Button>
                  </form>
                </div>
              </div>
            </li>
          {/each}
        </ul>
      {:else}
        <div
          class="flex flex-col items-center gap-2 rounded-xl bg-background px-6 py-8 text-center"
        >
          <SignpostIcon class="size-6 text-muted-foreground" aria-hidden="true" />
          <p class="text-sm font-bold">No partner codes yet</p>
          <p class="max-w-md text-caption leading-relaxed text-muted-foreground">
            {data.referred ? '' : "Every guest so far joined from this restaurant's own code."} Add a
            partner when a local business agrees to put a card in its window.
          </p>
        </div>
      {/if}
    </div>
  </Card.Root>
</div>

<Dialog.Root bind:open={addOpen} onOpenChange={() => (addError = null)}>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>Add a partner code</Dialog.Title>
      <Dialog.Description>
        A code for one business's window. Guests who scan it get the same welcome offers, credited
        to the partner.
      </Dialog.Description>
    </Dialog.Header>
    <!-- Inside the portalled content, so the submit button belongs to this form. -->
    <form method="post" action="?/addPartner" use:enhance={add}>
      <Field.FieldGroup>
        <Field.Field>
          <Field.FieldLabel for="partner-name">Partner business</Field.FieldLabel>
          <Input
            id="partner-name"
            name="name"
            bind:value={name}
            placeholder="Main Street Barber"
            required
          />
          <Field.FieldDescription
            >What you and the owner see. Guests never do.</Field.FieldDescription
          >
        </Field.Field>
        <Field.Field>
          <Field.FieldLabel for="partner-key">Code name</Field.FieldLabel>
          <Input
            id="partner-key"
            name="key"
            bind:value={() => key, (typed) => (typedKey = typed)}
            placeholder="main-street-barber"
            required
          />
          <Field.FieldDescription>
            The code opens <code class="break-all"
              >{signupPath(data.restaurant.slug)}?via={key || '…'}</code
            >, and cannot change once printed.
          </Field.FieldDescription>
        </Field.Field>
        {#if addError}
          <Alert.Root variant="destructive">
            <CircleAlertIcon />
            <Alert.Description>{addError}</Alert.Description>
          </Alert.Root>
        {/if}
        <Button type="submit" variant="cta" size="cta-sm" disabled={adding}>
          {#if adding}<Spinner data-icon="inline-start" />{/if}
          Create code
        </Button>
      </Field.FieldGroup>
    </form>
  </Dialog.Content>
</Dialog.Root>

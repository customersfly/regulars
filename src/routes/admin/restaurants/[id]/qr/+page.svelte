<script lang="ts">
  import { DIRECT_SOURCE } from '$lib/constants';
  import { countOf, formatCount } from '$lib/format';
  import type { SubmitFunction } from '@sveltejs/kit';
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import Seo from '$lib/components/seo.svelte';
  import CardRecipe from '$lib/components/admin/card-recipe.svelte';
  import QrCodePanel from '$lib/components/admin/qr-code-panel.svelte';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import * as Alert from '$lib/components/ui/alert';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import * as Dialog from '$lib/components/ui/dialog';
  import * as Empty from '$lib/components/ui/empty';
  import * as Field from '$lib/components/ui/field';
  import { Input } from '$lib/components/ui/input';
  import { Spinner } from '$lib/components/ui/spinner';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import PlusIcon from '@lucide/svelte/icons/plus';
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
    {countOf(counts.signups, 'signup')}, {formatCount(counts.used)} used their gift
  </p>
{/snippet}

<Seo title="Signup QR code" description="The code guests scan, and its printable card." noindex />

<SectionHeading title="QR & print">
  {#snippet description()}
    The code guests scan to join, the table card it is printed on, and a code for each partner
    business with a card in its window.
  {/snippet}
</SectionHeading>

<div class="flex flex-col gap-4">
  <QrCodePanel
    qrSvg={data.qrSvg}
    signupUrl={data.signupUrl}
    downloadHref={downloads}
    description="It points at the signup page and never changes, so a code printed today keeps working."
  />

  <CardRecipe
    title="Table card"
    fileLabel="Table card"
    prompt={data.prompt}
    pdf={data.pdf}
    pdfAccept={data.pdfAccept}
    svgHref="{downloads}?format=svg"
    pdfHref="{downloads}/pdf"
    timezone={data.restaurant.timezone}
  >
    {#snippet description()}
      A half-Letter card (5.5 × 8.5 in) for the table, designed by an AI agent and kept here for
      reprints.
    {/snippet}
  </CardRecipe>

  <Card.Root>
    <Card.Header>
      <Card.Title class="text-lg font-bold">Partner codes</Card.Title>
      <Card.Description>
        The same signup page with a key on the end, so guests who join from a partner's window are
        credited to it. The key is printed, so it never changes.
      </Card.Description>
    </Card.Header>
    <Card.Content class="flex flex-col gap-4">
      {#if data.partners.length || data.referred}
        <div>
          {@render sourceLine(DIRECT_SOURCE, data.direct)}
          {#if data.referred}{@render sourceLine('Referrals', data.referred)}{/if}
        </div>
      {/if}

      {#if data.partners.length}
        <ul class="flex flex-col divide-y divide-background">
          {#each data.partners as partner (partner.key)}
            <li
              class={[
                'flex flex-wrap items-center gap-4 py-3.5 first:pt-0 last:pb-0',
                partner.retired && 'opacity-70'
              ]}
            >
              <div class="size-16 shrink-0 rounded-lg bg-white p-1 [&_svg]:size-full">
                {@html partner.qrSvg}
              </div>
              <div class="flex min-w-0 flex-1 basis-48 flex-col gap-1">
                <p class="flex flex-wrap items-center gap-2">
                  <span class="font-bold">{partner.name}</span>
                  {#if partner.retired}<Badge size="sm" variant="off">Retired</Badge>{/if}
                </p>
                <p class="truncate font-mono text-[13px] text-muted-foreground">{partner.url}</p>
                <p class="text-[13px] text-muted-foreground">
                  {countOf(partner.signups, 'signup')}, {formatCount(partner.used)} used their gift{partner.hasCard
                    ? ''
                    : ' · no card yet'}
                </p>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <Button href="{base}/partners/{partner.key}" variant="cta-outline" size="cta-sm">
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
                  <Button type="submit" variant="ghost" size="cta-sm">
                    {partner.retired ? 'Restore' : 'Retire'}<span class="sr-only"
                      >: {partner.name}</span
                    >
                  </Button>
                </form>
              </div>
            </li>
          {/each}
        </ul>
      {:else}
        <Empty.Root>
          <Empty.Header>
            <Empty.Title>No partner codes yet</Empty.Title>
            <Empty.Description>
              Add one when a local business agrees to put a card in its window.
            </Empty.Description>
          </Empty.Header>
        </Empty.Root>
      {/if}
      <Button
        variant="cta-charcoal"
        size="cta-sm"
        class="self-start"
        onclick={() => (addOpen = true)}
      >
        <PlusIcon data-icon="inline-start" />
        Add a partner
      </Button>
    </Card.Content>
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

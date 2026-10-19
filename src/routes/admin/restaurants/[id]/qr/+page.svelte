<script lang="ts">
  import { DIRECT_SOURCE } from '#lib/constants.js';
  import { countOf, formatCount } from '#lib/format.js';
  import { toast } from 'svelte-sonner';
  import { formIssue, bound, succeeded } from '#lib/remote-forms.js';
  import Seo from '#lib/components/seo.svelte';
  import CardRecipe from '#lib/components/admin/card-recipe.svelte';
  import CopyButton from '#lib/components/copy-button.svelte';
  import QrCodePanel from '#lib/components/admin/qr-code-panel.svelte';
  import SectionHeading from '#lib/components/admin/section-heading.svelte';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import { Badge } from '#lib/components/ui/badge/index.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as Dialog from '#lib/components/ui/dialog/index.js';
  import * as Empty from '#lib/components/ui/empty/index.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import { Input } from '#lib/components/ui/input/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import SignpostIcon from '@lucide/svelte/icons/signpost';
  import { signupPath } from '#lib/guest-links.js';
  import { slugify } from '#lib/slugify.js';
  import {
    addPartner,
    removeTableCard,
    retireOrRestorePartner,
    uploadTableCard
  } from './qr.remote';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  let base = $derived(`/admin/restaurants/${data.restaurant.id}/qr`);
  // The owner's endpoints, which admins reach too.
  let downloads = $derived(`/dashboard/${data.restaurant.slug}/qr`);

  // One instance of each form per restaurant: Kit keeps a form's issues and
  // result for the visit, and another restaurant opens on this same page.
  let uploadCard = $derived(uploadTableCard.for(data.restaurant.id));
  let removeCard = $derived(removeTableCard.for(data.restaurant.id));

  let addOpen = $state(false);
  // A fresh instance of the form each time the dialog opens or closes, so a
  // reopened dialog starts clean. (The hidden `id` field still names the restaurant.)
  let opened = $state(0);
  let add = $derived(addPartner.for(`${data.restaurant.id}:${opened}`));
  // A refused key keeps the dialog open with its message; the first problem is the one shown.
  let addError = $derived(add.fields.allIssues()?.[0]?.message ?? null);

  // The key follows the name until an admin types one themselves.
  let name = $state('');
  let typedKey = $state<string | null>(null);
  let key = $derived(typedKey ?? slugify(name));

  const onAdd: Parameters<typeof add.enhance>[0] = async (form) => {
    if (await succeeded(form)) {
      addOpen = false;
      toast.success(`${form.result?.partnerAdded ?? 'The partner'} has its own code now.`);
      name = '';
      typedKey = null;
    }
  };

  const onChange: Parameters<typeof retireOrRestorePartner.enhance>[0] = async (form) => {
    // A redirect (a lapsed session's login) resolves true with no result, and says nothing.
    if (!(await form.submit())) {
      toast.error(formIssue(form) ?? 'Couldn’t change that partner.');
    } else if (form.result?.partnerRetired) {
      toast.success(`${form.result.partnerRetired} is retired. Its code still credits it.`);
    } else if (form.result?.partnerRestored) {
      toast.success(`${form.result.partnerRestored} is live again.`);
    }
  };
</script>

{#snippet sourceLine(label: string, counts: { signups: number; used: number })}
  <p class="text-sm text-muted-foreground">
    <span class="font-bold text-foreground">{label}</span>:
    {countOf(counts.signups, 'signup')}, {formatCount(counts.used)} used their gift.
  </p>
{/snippet}

<Seo title="QR & print" description="The code guests scan, and its printable card." noindex />

<!-- Named like its tab. Whether the card is ready is the card recipe's own stored-file row. -->
<SectionHeading title="QR & print">
  {#snippet description()}
    The code guests scan, its table card, and a code for each partner.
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
    upload={uploadCard}
    remove={removeCard}
    identity={{ id: data.restaurant.id }}
  >
    {#snippet description()}
      A 5.5&nbsp;×&nbsp;8.5&nbsp;in card for the table. Make it with any AI agent, then keep the PDF
      here for reprints.
    {/snippet}
  </CardRecipe>

  <Card.Root class="gap-0 p-6">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <Card.Title>Partner codes</Card.Title>
        <p
          class="mt-1.5 max-w-prose text-caption leading-relaxed text-pretty text-muted-foreground"
        >
          The same signup page with a key on the end, so every guest who joins from a partner’s
          window is credited to that partner.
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
            {@const change = retireOrRestorePartner.for(`${data.restaurant.id}:${partner.key}`)}
            <li class="flex flex-col gap-4 rounded-xl bg-background p-4 sm:flex-row sm:items-start">
              <div
                class="mx-auto size-24 shrink-0 rounded-lg bg-white p-1.5 sm:mx-0 [&_svg]:size-full"
              >
                {@html partner.qrSvg}
              </div>

              <div class="flex min-w-0 flex-1 flex-col gap-2">
                <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <h3 class="text-lg font-bold">{partner.name}</h3>
                  {#if partner.retired}
                    <Badge size="sm" variant="muted">Retired</Badge>
                  {/if}
                  <Badge size="sm" variant="ground">
                    {partner.hasCard ? 'Card ready' : 'No card yet'}
                  </Badge>
                </div>

                <!-- The key alone; Copy takes the whole address, which the partner page shows. -->
                <div class="flex flex-wrap items-center gap-2">
                  <code
                    class="min-w-0 truncate rounded-lg bg-card px-2.5 py-1.5 font-mono text-caption"
                    >?via={partner.key}</code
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
                  <form {...change.enhance(onChange)}>
                    <input {...change.fields.id.as('hidden', data.restaurant.id)} />
                    <input {...change.fields.key.as('hidden', partner.key)} />
                    <Button
                      {...change.fields.change.as('submit', partner.retired ? 'restore' : 'retire')}
                      variant="ghost"
                      size="cta-sm"
                      class="font-bold"
                    >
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
        <Empty.Root>
          <Empty.Header>
            <Empty.Media variant="icon"><SignpostIcon aria-hidden="true" /></Empty.Media>
            <Empty.Title>No partner codes yet</Empty.Title>
            <Empty.Description>
              {data.referred ? '' : 'Every guest so far joined from this restaurant’s own code.'} Add
              a partner when a local business agrees to put a card in its window.
            </Empty.Description>
          </Empty.Header>
        </Empty.Root>
      {/if}
    </div>
  </Card.Root>
</div>

<Dialog.Root bind:open={addOpen} onOpenChange={() => (opened += 1)}>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>Add a partner code</Dialog.Title>
      <Dialog.Description>
        A code for one business’s window. Guests who scan it get the same welcome offers, credited
        to the partner.
      </Dialog.Description>
    </Dialog.Header>
    <!-- Inside the portalled content, so the submit button belongs to this form. -->
    <form {...add.enhance(onAdd)}>
      <input {...add.fields.id.as('hidden', data.restaurant.id)} />
      <Field.FieldGroup>
        <Field.Field>
          <Field.FieldLabel for="partner-name">Partner business</Field.FieldLabel>
          <Input
            {...bound(add.fields.name.as('text'))}
            id="partner-name"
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
            {...bound(add.fields.key.as('text'))}
            id="partner-key"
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
        <Button type="submit" variant="cta" size="cta-sm" pending={add.pending > 0}>
          {#if add.pending > 0}<Spinner data-icon="inline-start" />{/if}
          Create code
        </Button>
      </Field.FieldGroup>
    </form>
  </Dialog.Content>
</Dialog.Root>

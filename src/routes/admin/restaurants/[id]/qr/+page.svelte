<script lang="ts">
  import { DIRECT_SOURCE } from '#lib/constants.js';
  import { countOf, formatCount } from '#lib/format.js';
  import type { RemoteFormField } from '$app/server';
  import { toast } from 'svelte-sonner';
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
  import { formIssue, succeeded } from '#lib/remote-forms.js';
  import { slugify } from '#lib/slugify.js';
  import { addPartner, removePdf, restorePartner, retirePartner, uploadPdf } from './qr.remote';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  let base = $derived(`/admin/restaurants/${data.restaurant.id}/qr`);
  // The owner's endpoints, which admins reach too.
  let downloads = $derived(`/dashboard/${data.restaurant.slug}/qr`);

  // Keyed to the restaurant, since Kit keeps a form's state for the whole visit.
  let forms = $derived({
    upload: uploadPdf.for(data.restaurant.id),
    remove: removePdf.for(data.restaurant.id),
    add: addPartner.for(data.restaurant.id)
  });

  let addOpen = $state(false);
  // Local, not the form's issues: a reopened dialog starts clean.
  let addError = $state<string | null>(null);

  // The key follows the name until an admin types one themselves.
  let name = $state('');
  let typedKey = $state<string | null>(null);
  let key = $derived(typedKey ?? slugify(name));

  /** A bound input takes the field's name and invalid state from `.as()`, not its value. */
  function named(field: RemoteFormField<string>) {
    const attributes = field.as('text');
    return { name: attributes.name, 'aria-invalid': attributes['aria-invalid'] };
  }

  const add: Parameters<typeof addPartner.enhance>[0] = async (form) => {
    // A refused key keeps the dialog open with its message.
    if (!(await succeeded(form))) {
      addError = form.fields.allIssues()?.[0]?.message ?? null;
      return;
    }
    addError = null;
    addOpen = false;
    toast.success(`${form.result?.added ?? 'The partner'} has its own code now.`);
    name = '';
    typedKey = null;
  };

  const toggled: Parameters<typeof retirePartner.enhance>[0] = async (form) => {
    if (!(await succeeded(form))) {
      const issue = formIssue(form);
      if (issue) toast.error(issue);
    } else if (form.result) {
      const { name, retired } = form.result;
      toast.success(
        retired ? `${name} is retired. Its code still credits it.` : `${name} is live again.`
      );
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
    upload={forms.upload}
    remove={forms.remove}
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
            {@const toggle = (partner.retired ? restorePartner : retirePartner).for(partner.key)}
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
                  <form {...toggle.enhance(toggled)}>
                    <input {...toggle.fields.key.as('hidden', partner.key)} />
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

<Dialog.Root bind:open={addOpen} onOpenChange={() => (addError = null)}>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>Add a partner code</Dialog.Title>
      <Dialog.Description>
        A code for one business’s window. Guests who scan it get the same welcome offers, credited
        to the partner.
      </Dialog.Description>
    </Dialog.Header>
    <!-- Inside the portalled content, so the submit button belongs to this form. -->
    <form {...forms.add.enhance(add)}>
      <Field.FieldGroup>
        <Field.Field>
          <Field.FieldLabel for="partner-name">Partner business</Field.FieldLabel>
          <Input
            id="partner-name"
            {...named(forms.add.fields.name)}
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
            {...named(forms.add.fields.key)}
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
        <Button type="submit" variant="cta" size="cta-sm" pending={forms.add.pending > 0}>
          {#if forms.add.pending > 0}<Spinner data-icon="inline-start" />{/if}
          Create code
        </Button>
      </Field.FieldGroup>
    </form>
  </Dialog.Content>
</Dialog.Root>

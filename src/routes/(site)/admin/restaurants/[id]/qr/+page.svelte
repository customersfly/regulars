<script lang="ts">
  import { page } from '$app/state';
  import { toast } from 'svelte-sonner';
  import { countOf, formatCount } from '#lib/format.js';
  import { signupPath } from '#lib/guest-links.js';
  import { slugify } from '#lib/slugify.js';
  import Seo from '#lib/components/seo.svelte';
  import CopyButton from '#lib/components/admin/copy-button.svelte';
  import { fieldIssues, fieldName, formIssue } from '#lib/components/admin/issues.js';
  import PrintCard from '#lib/components/admin/print-card.svelte';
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
  import { addPartner, getPrint, retirePartner } from './qr.remote';

  const data = $derived(await getPrint(page.params.id!));
  let r = $derived(data.restaurant);
  let base = $derived(`/admin/restaurants/${r.id}/qr`);

  // Keyed to the restaurant, since Kit keeps a form's state for the whole visit.
  let add = $derived(addPartner.for(r.id));

  let addOpen = $state(false);
  // The key follows the name until one is typed; an emptied box follows it again.
  let name = $state('');
  let typedKey = $state<string | null>(null);
  let key = $derived(typedKey ?? slugify(name));
  let addErrors = $derived(fieldIssues(add));

  /** Back to an empty dialog: the typed fields and the form's own issues. */
  function clearAdd() {
    name = '';
    typedKey = null;
    add.element?.reset();
  }
</script>

<Seo title="QR & print" description="The code guests scan, and its printable card." noindex />

<SectionHeading title="QR & print">
  {#snippet description()}
    The code guests scan, its table card, and a code for each partner.
  {/snippet}
</SectionHeading>

<div class="flex flex-col gap-6">
  <PrintCard
    restaurantId={r.id}
    timezone={r.timezone}
    print={data.print}
    fileLabel="Table card"
    codeHint="It points at the signup page and never changes, so a code printed today keeps working."
    cardHint="A 5.5 × 8.5 in card for the table. Make it with any AI agent, then keep the PDF here for reprints."
    downloads={{ png: `${base}/download`, svg: `${base}/download?format=svg`, pdf: `${base}/card` }}
  />

  <Card.Root class="gap-0 p-6">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <Card.Title>Partner codes</Card.Title>
        <p
          class="mt-1.5 max-w-prose text-caption leading-relaxed text-pretty text-muted-foreground"
        >
          The same signup page with a key on the end, so every guest who joins from a partner’s
          window is credited to that partner. A key the restaurant does not have joins as direct.
        </p>
      </div>
      <Button variant="cta-charcoal" size="cta-sm" onclick={() => (addOpen = true)}>
        <PlusIcon data-icon="inline-start" />
        Add a partner
      </Button>
    </div>

    <div class="mt-5">
      {#if data.partners.length}
        <ul class="flex flex-col gap-3">
          {#each data.partners as partner (partner.id)}
            {const toggle = $derived(retirePartner.for(partner.id))}
            <li class="flex flex-col gap-4 rounded-xl bg-background p-4 sm:flex-row sm:items-start">
              <div
                class="mx-auto size-24 shrink-0 rounded-lg bg-white p-1.5 sm:mx-0 [&_svg]:size-full"
              >
                {@html partner.svg}
              </div>
              <div class="flex min-w-0 flex-1 flex-col gap-2">
                <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <h3 class="text-lg font-bold">{partner.name}</h3>
                  {#if partner.retired}<Badge size="sm" variant="muted">Retired</Badge>{/if}
                  <Badge size="sm" variant="ground">
                    {partner.hasCard ? 'Card ready' : 'No card yet'}
                  </Badge>
                </div>
                <!-- The key alone; Copy takes the whole address. -->
                <div class="flex flex-wrap items-center gap-2">
                  <code
                    class="min-w-0 truncate rounded-lg bg-card px-2.5 py-1.5 font-mono text-caption"
                  >
                    ?via={partner.key}
                  </code>
                  <CopyButton value={partner.url} />
                </div>
                <p class="text-sm tabular-nums">
                  <span class="font-bold">{formatCount(partner.signups)}</span>
                  {partner.signups === 1 ? 'signup' : 'signups'}
                </p>
                <div class="mt-1 flex flex-wrap items-center gap-2">
                  <Button href="{base}/partners/{partner.key}" variant="cta-charcoal" size="cta-sm">
                    Card and code<span class="sr-only">: {partner.name}</span>
                    <ArrowRightIcon data-icon="inline-end" />
                  </Button>
                  <!-- Retired, not deleted, and reversible, so no confirmation. -->
                  <form
                    {...toggle.enhance(async ({ submit }) => {
                      if (!(await submit())) {
                        toast.error(formIssue(toggle) ?? 'That did not go through. Try again.');
                      } else if (toggle.result) {
                        const { name: partnerName, retired } = toggle.result;
                        toast.success(
                          retired
                            ? `${partnerName} is retired. Its code still credits it.`
                            : `${partnerName} is live again.`,
                        );
                      }
                    })}
                  >
                    <input {...toggle.fields.restaurantId.as('hidden', r.id)} />
                    <input {...toggle.fields.retired.as('hidden', String(!partner.retired))} />
                    <Button type="submit" variant="ghost" size="cta-sm" class="font-bold">
                      {partner.retired ? 'Restore' : 'Retire'}<span class="sr-only">
                        : {partner.name}
                      </span>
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
              Every guest so far joined from this restaurant’s own code. Add a partner when a local
              business agrees to put a card in its window.
            </Empty.Description>
          </Empty.Header>
        </Empty.Root>
      {/if}
    </div>
  </Card.Root>
</div>

<Dialog.Root bind:open={addOpen} onOpenChange={(opened) => !opened && clearAdd()}>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>Add a partner code</Dialog.Title>
      <Dialog.Description>
        A code for one business’s window. Guests who scan it get the same welcome offer, credited to
        the partner.
      </Dialog.Description>
    </Dialog.Header>
    <form
      novalidate
      {...add.enhance(async ({ submit }) => {
        // A refused key keeps the dialog open with its message.
        if (!(await submit())) return;
        const added = add.result?.name;
        clearAdd();
        addOpen = false;
        toast.success(`${added ?? 'The partner'} has its own code now.`);
      })}
    >
      <Field.FieldGroup>
        <Field.Field>
          <Field.FieldLabel for="partner-name">Partner business</Field.FieldLabel>
          <Input
            id="partner-name"
            name={fieldName(add, 'name')}
            bind:value={name}
            placeholder="Main Street Barber"
            required
            aria-invalid={addErrors.name ? true : undefined}
          />
          {#if addErrors.name}<Field.FieldError>{addErrors.name}</Field.FieldError>{/if}
          <Field.FieldDescription>
            What you and the owner see. Guests never do.
          </Field.FieldDescription>
        </Field.Field>
        <Field.Field>
          <Field.FieldLabel for="partner-key">Code name</Field.FieldLabel>
          <Input
            id="partner-key"
            name={fieldName(add, 'key')}
            bind:value={() => key, (typed) => (typedKey = typed || null)}
            placeholder="main-street-barber"
            required
            autocapitalize="off"
            spellcheck={false}
            aria-invalid={addErrors.key ? true : undefined}
          />
          {#if addErrors.key}<Field.FieldError>{addErrors.key}</Field.FieldError>{/if}
          <Field.FieldDescription>
            The code opens <code class="break-all">{signupPath(r.slug)}?via={key || '…'}</code>, and
            cannot change once printed.
          </Field.FieldDescription>
        </Field.Field>
        {#if formIssue(add)}
          <Alert.Root variant="destructive">
            <CircleAlertIcon />
            <Alert.Description>{formIssue(add)}</Alert.Description>
          </Alert.Root>
        {/if}
        <Button type="submit" variant="cta" size="cta-sm" pending={add.pending > 0}>
          {#if add.pending > 0}<Spinner data-icon="inline-start" />{/if}
          Create the code
        </Button>
      </Field.FieldGroup>
    </form>
  </Dialog.Content>
</Dialog.Root>

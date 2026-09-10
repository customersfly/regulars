<script lang="ts">
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import Seo from '$lib/components/seo.svelte';
  import CopyButton from '$lib/components/copy-button.svelte';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Textarea } from '$lib/components/ui/textarea';
  import * as Alert from '$lib/components/ui/alert';
  import * as Field from '$lib/components/ui/field';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
  import SignpostIcon from '@lucide/svelte/icons/signpost';
  import { slugify } from '$lib/slugify';
  import { toast } from 'svelte-sonner';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let base = $derived(`/admin/restaurants/${page.params.id}`);
  let message = $derived(form && 'message' in form ? form.message : null);
  let values = $derived(form && 'values' in form ? form.values : null);

  // The key follows the name until an admin edits it themselves, the same
  // pattern the restaurant form's slug uses — and stops following the moment
  // they touch it, because a suggestion that overwrites a deliberate choice is
  // worse than no suggestion.
  let name = $state('');
  let key = $state('');
  let keyTouched = $state(false);
  $effect(() => {
    if (!keyTouched) key = slugify(name);
  });

  const num = new Intl.NumberFormat('en-US');
  const pct = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 0 });

  // Which count the rate is over, so the caption is the figure's own working —
  // the same three-way split the owner's campaign cards make.
  let counted = $derived(
    data.redemption === 'both'
      ? { key: 'used' as const, word: 'used' }
      : data.redemption === 'in-store'
        ? { key: 'redeemed' as const, word: 'redeemed' }
        : { key: 'clicked' as const, word: 'clicked' }
  );
</script>

<Seo title="Partner signs" description="Signup pages for partner businesses." noindex />

<SectionHeading title="Partner signs">
  {#snippet description()}
    {#if data.partners.length === 0}
      A sign in a local business's window gets its own signup page and its own offer, so this
      restaurant can see which partner brought which guests.
    {:else}
      {data.partners.length}
      {data.partners.length === 1 ? 'sign' : 'signs'}, each with its own page, its own offer and its
      own figures. The owner edits what a sign says on their Campaigns page.
    {/if}
  {/snippet}
</SectionHeading>

{#if message}
  <Alert.Root variant="destructive" class="mb-5">
    <CircleAlertIcon />
    <Alert.Description>{message}</Alert.Description>
  </Alert.Root>
{/if}

<div class="flex flex-col gap-6">
  {#if data.partners.length > 0}
    <ul class="flex flex-col gap-3">
      {#each data.partners as partner (partner.key)}
        <li class="flex flex-col gap-4 rounded-2xl border bg-card p-4 sm:flex-row sm:items-start">
          <!-- The code itself, on the white backing `qrSvg` leans on. -->
          <div class="mx-auto size-28 shrink-0 rounded-lg bg-white p-1.5 sm:mx-0">
            <!-- eslint-disable-next-line svelte/no-at-html-tags -->
            {@html partner.qr}
          </div>

          <div class="flex min-w-0 flex-1 flex-col gap-2">
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h3 class="font-display text-lg font-semibold tracking-tight">{partner.name}</h3>
              <span
                class="rounded-full px-2 py-0.5 text-xs font-medium {partner.status === 'active'
                  ? 'bg-primary/20 text-primary-ink'
                  : 'bg-muted text-muted-foreground'}"
              >
                {partner.status === 'active' ? 'Live' : 'Off'}
              </span>
            </div>

            <p class="text-sm text-muted-foreground">{partner.description}</p>

            <div class="flex flex-wrap items-center gap-2">
              <code class="min-w-0 truncate rounded bg-muted px-2 py-1 text-xs">{partner.url}</code>
              <CopyButton value={partner.url} noun="sign address" />
              <Button
                href={partner.url}
                target="_blank"
                rel="noopener"
                variant="ghost"
                size="sm"
                class="rounded-full"
              >
                Open
                <ExternalLinkIcon />
              </Button>
            </div>

            <p class="text-sm tabular-nums">
              <span class="font-medium">{num.format(partner.totals.issued)}</span>
              {partner.totals.issued === 1 ? 'signup' : 'signups'} ·
              <span class="font-medium">{num.format(partner.totals[counted.key])}</span>
              {counted.word} ·
              <span class="font-medium"
                >{partner.totals.rate === null ? '—' : pct.format(partner.totals.rate)}</span
              >
            </p>

            <div class="mt-1 flex flex-wrap items-center gap-2">
              <Button
                href="{base}/partners/{partner.key}/qr"
                variant="outline"
                size="sm"
                class="rounded-full"
              >
                <DownloadIcon />
                SVG
              </Button>
              <Button
                href="{base}/partners/{partner.key}/qr?format=png"
                variant="outline"
                size="sm"
                class="rounded-full"
              >
                <DownloadIcon />
                PNG
              </Button>
              <!-- Off is not delete: the printed sign keeps working and its
                   guests land on the ordinary signup page. -->
              <form
                method="post"
                action="?/toggle"
                use:enhance={() =>
                  async ({ result, update }) => {
                    if (result.type === 'success' && result.data) {
                      const { toggled, active } = result.data as {
                        toggled: string;
                        active: boolean;
                      };
                      toast.success(
                        active
                          ? `${toggled} is live again.`
                          : `${toggled} is off — its sign now leads to the ordinary signup page.`
                      );
                    }
                    await update();
                  }}
              >
                <input type="hidden" name="key" value={partner.key} />
                <Button type="submit" variant="ghost" size="sm" class="rounded-full">
                  {partner.status === 'active' ? 'Switch off' : 'Switch on'}
                </Button>
              </form>
            </div>
          </div>
        </li>
      {/each}
    </ul>
  {/if}

  <section class="rounded-2xl border bg-card p-5">
    <div class="mb-4 flex items-center gap-2">
      <SignpostIcon class="size-5 text-muted-foreground" />
      <h2 class="font-display text-lg font-semibold tracking-tight">Add a sign</h2>
    </div>

    {#if data.welcomeDescription === null}
      <p class="text-sm text-muted-foreground">
        This restaurant has no welcome offer yet, so there is nothing for a sign to hand out. Add
        one on its <a class="underline" href={base}>settings page</a> first.
      </p>
    {:else}
      <form
        method="post"
        action="?/create"
        use:enhance={() =>
          async ({ result, update }) => {
            if (result.type === 'success' && result.data) {
              const { created } = result.data as { created: string };
              toast.success(`${created} is live. Send the printer its code.`);
              name = '';
              key = '';
              keyTouched = false;
            }
            await update({ reset: false });
          }}
        class="flex flex-col gap-4"
      >
        <div class="grid gap-4 sm:grid-cols-2">
          <Field.Field>
            <Field.FieldLabel for="partner-name">Partner business</Field.FieldLabel>
            <Input
              id="partner-name"
              name="name"
              bind:value={name}
              placeholder="Main Street Barber"
              required
            />
            <Field.FieldDescription>The name a guest reads on the signup page.</Field.FieldDescription>
          </Field.Field>

          <Field.Field>
            <Field.FieldLabel for="partner-key">Sign address</Field.FieldLabel>
            <Input
              id="partner-key"
              name="key"
              bind:value={key}
              oninput={() => (keyTouched = true)}
              placeholder="main-street-barber"
              required
            />
            <Field.FieldDescription>
              The code points at <code>/{'{slug}'}/vip/{key || '…'}</code>. It is printed on the
              sign, so it cannot be changed afterwards.
            </Field.FieldDescription>
          </Field.Field>
        </div>

        <Field.Field>
          <Field.FieldLabel for="partner-description">Offer</Field.FieldLabel>
          <Textarea
            id="partner-description"
            name="description"
            rows={2}
            value={values?.description ?? data.welcomeDescription}
            required
          />
          <Field.FieldDescription>
            Shown to guests verbatim, and sent in their welcome message. Prefilled with this
            restaurant's own welcome offer.
          </Field.FieldDescription>
        </Field.Field>

        <div class="grid gap-4 sm:grid-cols-2">
          <Field.Field>
            <Field.FieldLabel for="partner-promo">Promo code (optional)</Field.FieldLabel>
            <Input
              id="partner-promo"
              name="promoCode"
              value={values?.promoCode ?? ''}
              placeholder="BARBER"
            />
            <Field.FieldDescription>
              A code of its own is what makes a sign's guests visible in the till.
            </Field.FieldDescription>
          </Field.Field>

          <Field.Field>
            <Field.FieldLabel for="partner-link">Link (optional)</Field.FieldLabel>
            <Input
              id="partner-link"
              name="orderingUrl"
              value={values?.orderingUrl ?? ''}
              placeholder="https://…"
            />
            <Field.FieldDescription>
              Where this offer's online door lands. Empty means the restaurant's ordering page.
            </Field.FieldDescription>
          </Field.Field>
        </div>

        <div>
          <Button type="submit" class="rounded-full">Create sign</Button>
        </div>
      </form>
    {/if}
  </section>
</div>

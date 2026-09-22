<script lang="ts">
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import Seo from '$lib/components/seo.svelte';
  import CardRecipe from '$lib/components/admin/card-recipe.svelte';
  import Chip from '$lib/components/admin/chip.svelte';
  import Notice from '$lib/components/admin/notice.svelte';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import { INK_BUTTON, OUTLINE_BUTTON } from '$lib/components/admin/styles';
  import CopyButton from '$lib/components/copy-button.svelte';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Field from '$lib/components/ui/field';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import SignpostIcon from '@lucide/svelte/icons/signpost';
  import { slugify } from '$lib/slugify';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  const base = $derived(`/admin/restaurants/${data.restaurant.id}/qr`);
  const num = new Intl.NumberFormat('en-US');

  let addOpen = $state(false);
  let adding = $state(false);

  // The key follows the name until an admin edits it themselves.
  let name = $state('');
  let key = $state('');
  let keyTouched = $state(false);
  $effect(() => {
    if (!keyTouched) key = slugify(name);
  });

  let partnerMessage = $derived(form && 'partnerMessage' in form ? form.partnerMessage : null);

  function trackAdd() {
    adding = true;
    return async ({
      result,
      update
    }: {
      result: { type: string; data?: Record<string, unknown> };
      update: (opts?: { reset?: boolean }) => Promise<void>;
    }) => {
      adding = false;
      if (result.type === 'success') {
        // Closed on success only: a refused key keeps the dialog open with the message.
        addOpen = false;
        toast.success(`${result.data?.partnerAdded ?? 'The partner'} has its own code now.`);
        name = '';
        key = '';
        keyTouched = false;
      }
      await update({ reset: false });
    };
  }

  function trackRetire() {
    return async ({
      result,
      update
    }: {
      result: { type: string; data?: Record<string, unknown> };
      update: () => Promise<void>;
    }) => {
      if (result.type === 'success' && result.data) {
        if (result.data.partnerRetired) {
          toast.success(
            `${result.data.partnerRetired} is retired. Its code still credits it if the sign is still up.`
          );
        } else if (result.data.partnerRestored) {
          toast.success(`${result.data.partnerRestored} is live again.`);
        }
      }
      await update();
    };
  }
</script>

<Seo title="Signup QR code" description="The code guests scan, and its printable PDF." noindex />

<div class="flex flex-col gap-6">
  <SectionHeading title="Signup QR code">
    {#snippet description()}
      The code guests scan to join the VIP club, the table card it gets printed on, and a code of
      its own for each partner business that puts one in its window.
    {/snippet}
    {#snippet actions()}
      <Chip tone="ground">
        {data.pdf.uploaded ? 'Card ready to print' : 'No card yet'}
      </Chip>
    {/snippet}
  </SectionHeading>

  {#if form && 'pdfSaved' in form}
    <Notice>PDF uploaded.</Notice>
  {/if}
  {#if form && 'pdfRemoved' in form}
    <Notice>PDF removed.</Notice>
  {/if}
  {#if form && 'pdfMessage' in form}
    <Notice tone="alert">{form.pdfMessage}</Notice>
  {/if}

  <section class="rounded-3xl bg-card p-6 shadow-hard">
    <h2 class="text-xl font-bold">The QR code</h2>
    <p class="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
      It points at the signup page and never changes, so a code printed today keeps working.
    </p>
    <div class="mt-5 flex flex-wrap items-start gap-6">
      <!-- A printed code is black on white whatever the console's theme. -->
      <div class="w-44 shrink-0 rounded-xl bg-white p-3 ring-1 ring-border [&_svg]:size-full">
        <!-- eslint-disable-next-line svelte/no-at-html-tags -->
        {@html data.qrSvg}
      </div>
      <div class="flex min-w-56 flex-1 flex-col gap-5">
        <div>
          <p class="text-sm font-semibold text-muted-foreground">Opens</p>
          <div class="mt-2 flex items-start gap-2">
            <code
              class="min-w-0 flex-1 rounded-xl bg-background px-3 py-2.5 font-mono text-[13px] break-all"
            >
              {data.signupUrl}
            </code>
            <CopyButton value={data.signupUrl} noun="link" />
          </div>
        </div>
        <div class="flex flex-col gap-2 border-t border-background pt-4">
          <div class="flex flex-wrap gap-2">
            <Button
              href="{base}/download"
              download
              variant="outline"
              size="cta-sm"
              class={OUTLINE_BUTTON}
            >
              <DownloadIcon />
              SVG
            </Button>
            <Button
              href="{base}/download?format=png"
              download
              variant="outline"
              size="cta-sm"
              class={OUTLINE_BUTTON}
            >
              <DownloadIcon />
              PNG
            </Button>
          </div>
          <p class="text-[13px] text-muted-foreground">
            SVG for sign printers and the table card, PNG for everything else.
          </p>
        </div>
      </div>
    </div>
  </section>

  <CardRecipe
    title="Printable table card"
    fileLabel="Table card"
    prompt={data.prompt}
    pdf={data.pdf}
    pdfAccept={data.pdfAccept}
    svgHref="{base}/download"
    pdfHref="{base}/pdf"
    timezone={data.restaurant.timezone}
  >
    {#snippet description()}
      A half-Letter card (5.5 × 8.5 in) for the table, designed by whatever AI agent you use (the
      app doesn't generate PDFs itself) and kept here so it can be reprinted without redesigning it.
    {/snippet}
  </CardRecipe>

  <section class="rounded-3xl bg-card p-6 shadow-hard">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="text-xl font-bold">Partner codes</h2>
        <p class="mt-1.5 max-w-prose text-[13px] leading-relaxed text-muted-foreground">
          The same signup page and the same welcome offers, with a key on the end, so every guest
          who joins from a partner's window is credited to that partner. The key is printed, so it
          cannot be changed once a code is made.
        </p>
      </div>
      <div>
        <AlertDialog.Root bind:open={addOpen}>
          <AlertDialog.Trigger>
            {#snippet child({ props })}
              <Button {...props} variant="ghost" size="cta-sm" class={INK_BUTTON}>
                <PlusIcon />
                Add a partner
              </Button>
            {/snippet}
          </AlertDialog.Trigger>
          <AlertDialog.Content>
            <!-- Content is portalled, so a submit button in here belongs to no form outside it. -->
            <form method="post" action="?/addPartner" use:enhance={trackAdd} class="contents">
              <AlertDialog.Header>
                <AlertDialog.Title>Add a partner code</AlertDialog.Title>
                <AlertDialog.Description>
                  A code for one business's window. Guests who scan it join this restaurant's list
                  with the same welcome offers, credited to the partner.
                </AlertDialog.Description>
              </AlertDialog.Header>

              <div class="flex flex-col gap-4">
                <Field.Field>
                  <Field.FieldLabel for="partner-name">Partner business</Field.FieldLabel>
                  <Input
                    id="partner-name"
                    name="name"
                    bind:value={name}
                    placeholder="Main Street Barber"
                    required
                  />
                  <Field.FieldDescription>
                    What you and the owner see. Guests never do.
                  </Field.FieldDescription>
                </Field.Field>
                <Field.Field>
                  <Field.FieldLabel for="partner-key">Code name</Field.FieldLabel>
                  <Input
                    id="partner-key"
                    name="key"
                    bind:value={key}
                    oninput={() => (keyTouched = true)}
                    placeholder="main-street-barber"
                    required
                  />
                  <Field.FieldDescription>
                    The code opens <code>/{data.restaurant.slug}/vip?via={key || '…'}</code>.
                    Printed, so it cannot be changed later.
                  </Field.FieldDescription>
                </Field.Field>

                {#if partnerMessage}
                  <Notice tone="alert">{partnerMessage}</Notice>
                {/if}
              </div>

              <AlertDialog.Footer>
                <AlertDialog.Cancel type="button">Cancel</AlertDialog.Cancel>
                <Button type="submit" variant="cta" size="cta-sm" disabled={adding}>
                  {#if adding}<Spinner />{/if}
                  Create code
                </Button>
              </AlertDialog.Footer>
            </form>
          </AlertDialog.Content>
        </AlertDialog.Root>
      </div>
    </div>
    <div class="mt-5 flex flex-col gap-4">
      {#if data.partners.length === 0}
        <div
          class="flex flex-col items-center gap-2 rounded-xl bg-background px-6 py-8 text-center"
        >
          <SignpostIcon class="size-6 text-muted-foreground" aria-hidden="true" />
          <p class="text-sm font-bold">No partner codes yet</p>
          <p class="max-w-md text-[13px] leading-relaxed text-muted-foreground">
            Every guest so far joined from this restaurant's own code. Add a partner when a local
            business agrees to put a card in its window.
          </p>
        </div>
      {:else}
        <p class="text-sm text-muted-foreground">
          <span class="font-bold text-foreground">Table card / direct</span>:
          {num.format(data.direct.signups)}
          {data.direct.signups === 1 ? 'signup' : 'signups'}, {num.format(data.direct.used)} used their
          gift.
        </p>
        {#if data.referred}
          <p class="text-sm text-muted-foreground">
            <span class="font-bold text-foreground">Referrals</span>:
            {num.format(data.referred.signups)}
            {data.referred.signups === 1 ? 'signup' : 'signups'}, {num.format(data.referred.used)} used
            their gift.
          </p>
        {/if}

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
                <!-- eslint-disable-next-line svelte/no-at-html-tags -->
                {@html partner.qrSvg}
              </div>

              <div class="flex min-w-0 flex-1 flex-col gap-2">
                <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <h3 class="text-lg font-bold">{partner.name}</h3>
                  {#if partner.retired}
                    <Chip size="sm" class="bg-card text-muted-foreground">Retired</Chip>
                  {/if}
                  <Chip size="sm" class="bg-card">
                    {partner.pdfReady ? 'Card ready' : 'No card yet'}
                  </Chip>
                </div>

                <div class="flex flex-wrap items-center gap-2">
                  <code
                    class="min-w-0 truncate rounded-lg bg-card px-2.5 py-1.5 font-mono text-[13px]"
                    >{partner.url}</code
                  >
                  <CopyButton value={partner.url} noun="link" />
                </div>

                <p class="text-sm tabular-nums">
                  <span class="font-bold">{num.format(partner.signups)}</span>
                  {partner.signups === 1 ? 'signup' : 'signups'} ·
                  <span class="font-bold">{num.format(partner.used)}</span> used their gift
                </p>

                <div class="mt-1 flex flex-wrap items-center gap-2">
                  <Button
                    href="{base}/partners/{partner.key}"
                    variant="ghost"
                    size="cta-sm"
                    class={INK_BUTTON}
                  >
                    Card and code
                    <ArrowRightIcon />
                  </Button>
                  <Button
                    href="{base}/partners/{partner.key}/download"
                    download
                    variant="outline"
                    size="cta-sm"
                    class="{OUTLINE_BUTTON} bg-card"
                  >
                    <DownloadIcon />
                    SVG
                  </Button>
                  <Button
                    href="{base}/partners/{partner.key}/download?format=png"
                    download
                    variant="outline"
                    size="cta-sm"
                    class="{OUTLINE_BUTTON} bg-card"
                  >
                    <DownloadIcon />
                    PNG
                  </Button>
                  <!-- Retired, not deleted, and reversible, so no confirmation. -->
                  <form
                    method="post"
                    action={partner.retired ? '?/restorePartner' : '?/retirePartner'}
                    use:enhance={trackRetire}
                  >
                    <input type="hidden" name="key" value={partner.key} />
                    <Button
                      type="submit"
                      variant="ghost"
                      size="cta-sm"
                      class="rounded-[0.875rem] font-bold"
                    >
                      {partner.retired ? 'Restore' : 'Retire'}
                    </Button>
                  </form>
                </div>
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  </section>
</div>

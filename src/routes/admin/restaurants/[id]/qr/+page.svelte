<script lang="ts">
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import Seo from '$lib/components/seo.svelte';
  import CardRecipe from '$lib/components/admin/card-recipe.svelte';
  import CopyButton from '$lib/components/copy-button.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Separator } from '$lib/components/ui/separator';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Card from '$lib/components/ui/card';
  import * as Field from '$lib/components/ui/field';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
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
        // Closed from here, on success only: a refused key keeps the dialog
        // open with the message in it, beside the field that caused it.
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
  <div class="flex flex-wrap items-start justify-between gap-3">
    <div>
      <h2 class="font-display text-2xl font-semibold">Signup QR code</h2>
      <p class="mt-1 text-sm text-muted-foreground">
        The code guests scan to join the VIP club, the table card it gets printed on, and a code of
        its own for each partner business that puts one in its window.
      </p>
    </div>
    <Badge variant={data.pdf.uploaded ? 'secondary' : 'outline'} class="rounded-full">
      {data.pdf.uploaded ? 'Card ready to print' : 'No card yet'}
    </Badge>
  </div>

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

  <!-- The printable card leads: it is the thing an admin comes here to get,
       and the QR code below is the ingredient it is made from. -->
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
      A half-Letter card (5.5 × 8.5 in) for the table, designed by whatever AI agent you use — the
      app doesn't generate PDFs itself — and kept here so it can be reprinted without redesigning
      it.
    {/snippet}
  </CardRecipe>

  <!-- The code itself, second: it is what the card is built from, and the
       downloads a sign printer needs on their own. -->
  <Card.Root>
    <Card.Header>
      <Card.Title>The QR code</Card.Title>
      <Card.Description>
        It points at the signup page and never changes, so a code printed today keeps working.
      </Card.Description>
    </Card.Header>
    <Card.Content class="flex flex-wrap items-start gap-6">
      <div class="w-44 shrink-0 rounded-lg border bg-white p-3 [&_svg]:size-full">
        <!-- eslint-disable-next-line svelte/no-at-html-tags -->
        {@html data.qrSvg}
      </div>
      <div class="flex min-w-56 flex-1 flex-col gap-4">
        <div>
          <p class="text-xs font-medium tracking-wide text-muted-foreground uppercase">Opens</p>
          <div class="mt-1.5 flex items-start gap-1.5">
            <code class="min-w-0 flex-1 rounded bg-muted px-2 py-1.5 font-mono text-xs break-all">
              {data.signupUrl}
            </code>
            <CopyButton value={data.signupUrl} noun="link" />
          </div>
        </div>
        <Separator />
        <div class="flex flex-col gap-2">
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
          <p class="text-xs text-muted-foreground">
            SVG for sign printers and the table card, PNG for everything else.
          </p>
        </div>
      </div>
    </Card.Content>
  </Card.Root>

  <!-- Partner codes, last: each is this same code with a key on the end, made
       and printed the same way, so it reads as a variation on what is above. -->
  <Card.Root>
    <Card.Header>
      <Card.Title>Partner codes</Card.Title>
      <Card.Description>
        The same signup page and the same welcome offers, with a key on the end, so every guest who
        joins from a partner's window is credited to that partner. The key is printed, so it cannot
        be changed once a code is made.
      </Card.Description>
      <Card.Action>
        <AlertDialog.Root bind:open={addOpen}>
          <AlertDialog.Trigger>
            {#snippet child({ props })}
              <Button {...props} size="sm" class="rounded-full">
                <PlusIcon />
                Add a partner
              </Button>
            {/snippet}
          </AlertDialog.Trigger>
          <AlertDialog.Content>
            <!-- The form is inside Content, which is portalled to the end of the
                 document: a submit button in here belongs to no form that wraps
                 the dialog. -->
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
                  <Alert.Root variant="destructive">
                    <CircleAlertIcon />
                    <Alert.Description>{partnerMessage}</Alert.Description>
                  </Alert.Root>
                {/if}
              </div>

              <AlertDialog.Footer>
                <AlertDialog.Cancel type="button">Cancel</AlertDialog.Cancel>
                <Button type="submit" disabled={adding}>
                  {#if adding}<Spinner />{/if}
                  Create code
                </Button>
              </AlertDialog.Footer>
            </form>
          </AlertDialog.Content>
        </AlertDialog.Root>
      </Card.Action>
    </Card.Header>
    <Card.Content class="flex flex-col gap-4">
      {#if data.partners.length === 0}
        <div
          class="flex flex-col items-center gap-2 rounded-lg border border-dashed px-6 py-8 text-center"
        >
          <SignpostIcon class="size-6 text-muted-foreground" />
          <p class="text-sm font-medium">No partner codes yet</p>
          <p class="max-w-md text-sm text-muted-foreground">
            Every guest so far joined from this restaurant's own code. Add a partner when a local
            business agrees to put a card in its window.
          </p>
        </div>
      {:else}
        <p class="text-sm text-muted-foreground">
          <span class="font-medium text-foreground">Table card / direct</span> —
          {num.format(data.direct.signups)}
          {data.direct.signups === 1 ? 'signup' : 'signups'}, {num.format(data.direct.used)} used their
          gift.
        </p>

        <ul class="flex flex-col gap-3">
          {#each data.partners as partner (partner.key)}
            <li
              class={[
                'flex flex-col gap-4 rounded-xl border p-4 sm:flex-row sm:items-start',
                partner.retired && 'bg-muted/40'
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
                  <h3 class="font-display text-lg font-semibold tracking-tight">{partner.name}</h3>
                  {#if partner.retired}
                    <Badge variant="outline" class="rounded-full">Retired</Badge>
                  {/if}
                  <Badge variant={partner.pdfReady ? 'secondary' : 'outline'} class="rounded-full">
                    {partner.pdfReady ? 'Card ready' : 'No card yet'}
                  </Badge>
                </div>

                <div class="flex flex-wrap items-center gap-2">
                  <code class="min-w-0 truncate rounded bg-muted px-2 py-1 font-mono text-xs"
                    >{partner.url}</code
                  >
                  <CopyButton value={partner.url} noun="link" />
                </div>

                <p class="text-sm tabular-nums">
                  <span class="font-medium">{num.format(partner.signups)}</span>
                  {partner.signups === 1 ? 'signup' : 'signups'} ·
                  <span class="font-medium">{num.format(partner.used)}</span> used their gift
                </p>

                <div class="mt-1 flex flex-wrap items-center gap-2">
                  <Button href="{base}/partners/{partner.key}" size="sm" class="rounded-full">
                    Card and code
                    <ArrowRightIcon />
                  </Button>
                  <Button
                    href="{base}/partners/{partner.key}/download"
                    download
                    variant="outline"
                    size="sm"
                    class="rounded-full"
                  >
                    <DownloadIcon />
                    SVG
                  </Button>
                  <Button
                    href="{base}/partners/{partner.key}/download?format=png"
                    download
                    variant="outline"
                    size="sm"
                    class="rounded-full"
                  >
                    <DownloadIcon />
                    PNG
                  </Button>
                  <!-- Retired, not deleted, and reversible — so no confirmation.
                       The code keeps crediting the partner either way. -->
                  <form
                    method="post"
                    action={partner.retired ? '?/restorePartner' : '?/retirePartner'}
                    use:enhance={trackRetire}
                  >
                    <input type="hidden" name="key" value={partner.key} />
                    <Button type="submit" variant="ghost" size="sm" class="rounded-full">
                      {partner.retired ? 'Restore' : 'Retire'}
                    </Button>
                  </form>
                </div>
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    </Card.Content>
  </Card.Root>
</div>

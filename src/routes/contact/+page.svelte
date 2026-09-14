<script lang="ts">
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import Seo from '$lib/components/seo.svelte';
  import { CONTACT_EMAIL } from '$lib/constants';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Textarea } from '$lib/components/ui/textarea';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Field from '$lib/components/ui/field';
  import * as Alert from '$lib/components/ui/alert';
  import { reveal } from '$lib/actions/reveal';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import CheckIcon from '@lucide/svelte/icons/check';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CopyIcon from '@lucide/svelte/icons/copy';
  import MailIcon from '@lucide/svelte/icons/mail';
  import SendIcon from '@lucide/svelte/icons/send';
  import type { ActionData } from './$types';

  let { form }: { form: ActionData } = $props();

  const MESSAGE_MAX = 4000;

  // What happens after Send, in the order it happens. Nothing here is
  // automated — no autoresponder, no sequence — which is exactly why the last
  // step is worth printing: it is a person, and it is the same person who would
  // set the restaurant up.
  const next = [
    {
      title: 'It lands in our inbox',
      copy: 'The message goes straight to the CustomersFly team — no ticket queue, no chatbot in front of it.'
    },
    {
      title: 'A person writes back',
      copy: 'Replying to your message reaches you at the address you leave here. Nothing else is sent to you.'
    },
    {
      title: 'If it fits, we set it up',
      copy: 'Every account is one we create by hand: your offer, your codes, your printed table cards.'
    }
  ];

  let submitting = $state(false);
  let copied = $state(false);
  let typed = $state(0);

  // The success panel is driven by local state as well as the action result:
  // `applyAction` nulls `form` for a tick, and a panel that reads it alone
  // flickers back to the form on the way in.
  let done = $state<string | null>(null);
  let sent = $derived(done ?? (form && 'sent' in form ? (form.name ?? '') : null));
  let failure = $derived(form && 'error' in form ? form : null);

  function track() {
    submitting = true;
    return async ({
      result,
      update
    }: {
      result: { type: string; data?: Record<string, unknown> };
      update: (opts?: { reset?: boolean }) => Promise<void>;
    }) => {
      submitting = false;
      if (result.type === 'success') done = String(result.data?.name ?? '');
      await update();
      // Take the reader to the field the refusal is about — on a phone the
      // message and the field used to be a screen apart.
      const field = result.type === 'failure' ? result.data?.field : null;
      if (typeof field === 'string') document.getElementById(`contact-${field}`)?.focus();
    };
  }

  const errorFor = (field: string) => (failure?.field === field ? failure.error : null);

  async function copyEmail() {
    try {
      await navigator.clipboard.writeText(CONTACT_EMAIL);
    } catch {
      // Denied or unfocused. The address is printed right beside the button, so
      // say that rather than failing silently.
      toast.error('Copy was blocked — select the address and copy it by hand.');
      return;
    }
    copied = true;
    setTimeout(() => (copied = false), 2000);
    toast.success('Address copied.');
  }
</script>

<Seo
  title="Contact"
  description="Talk to the people who build CustomersFly. Tell us about your restaurant and we'll tell you honestly whether the repeat-customer system is worth your time."
/>

<!--
  The address as a torn ticket stub — the same paper idiom as the demo band and
  the printed table card. The notch circles are painted in the page background
  and hung half outside the panel, so the panel's `overflow-hidden` clips each
  to the half that lands inside; that is what cuts the hole.
-->
{#snippet emailStub()}
  <div
    class="grain relative overflow-hidden rounded-3xl border border-primary-ink/25 bg-accent/60 p-6 sm:p-7"
  >
    <div
      class="absolute top-1/2 -left-3 size-6 -translate-y-1/2 rounded-full bg-card"
      aria-hidden="true"
    ></div>
    <div
      class="absolute top-1/2 -right-3 size-6 -translate-y-1/2 rounded-full bg-card"
      aria-hidden="true"
    ></div>

    <p class="text-[0.7rem] font-semibold tracking-[0.2em] text-primary-ink uppercase">
      Or write to us directly
    </p>
    <div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-3">
      <a
        class="font-display text-xl font-semibold tracking-tight break-all underline decoration-primary decoration-2 underline-offset-4 transition-colors hover:text-primary-ink sm:text-2xl"
        href="mailto:{CONTACT_EMAIL}"
      >
        {CONTACT_EMAIL}
      </a>
      <Button
        variant="outline"
        size="sm"
        class="rounded-full bg-card/70"
        onclick={copyEmail}
        aria-label="Copy {CONTACT_EMAIL} to the clipboard"
      >
        {#if copied}
          <CheckIcon class="text-primary-ink" />
          Copied
        {:else}
          <CopyIcon />
          Copy
        {/if}
      </Button>
    </div>
    <p class="mt-3 text-sm leading-relaxed text-muted-foreground">
      Same inbox as the form. Belmont, Massachusetts — happy to come to you if you are nearby.
    </p>
  </div>
{/snippet}

<!-- ── Hero ─────────────────────────────────────────────────────────────── -->
<section class="grain relative overflow-hidden border-b bg-card px-4 sm:px-6">
  <div
    class="pointer-events-none absolute -top-56 left-1/2 h-96 w-240 -translate-x-1/2 rounded-full bg-primary/15 blur-3xl"
    aria-hidden="true"
  ></div>

  <!-- The address rides in the hero rather than under the form: half the people
       who open a contact page want to write from their own mail client, and
       making them scroll past a form to find the address is the one thing a
       contact page can get wrong. -->
  <div
    class="relative mx-auto grid w-full max-w-6xl items-end gap-12 py-16 sm:py-24 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]"
  >
    <div>
      <div use:reveal class="flex items-center gap-3">
        <span class="h-px w-10 bg-primary-ink/50" aria-hidden="true"></span>
        <p class="text-[0.7rem] font-semibold tracking-[0.22em] text-primary-ink uppercase">
          Contact
        </p>
      </div>

      <h1
        use:reveal={60}
        class="mt-6 max-w-4xl font-display text-[clamp(2.6rem,7vw,5rem)] leading-[1.02] font-semibold tracking-tight text-balance"
      >
        Talk to the people who'd <span class="text-primary-ink italic">set it up</span>.
      </h1>

      <p use:reveal={120} class="mt-7 max-w-2xl text-lg leading-relaxed text-pretty sm:text-xl">
        Nobody signs themselves up for CustomersFly — every account is one we build by hand for one
        restaurant. So the first step is a conversation. Tell us about the place and we'll tell you,
        plainly, whether this is worth your time.
      </p>

      <div use:reveal={180} class="mt-9 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
        <a
          class="group inline-flex items-center gap-2 font-medium text-muted-foreground transition-colors hover:text-foreground"
          href="/demo"
        >
          <span class="size-1.5 rounded-full bg-primary-ink" aria-hidden="true"></span>
          Rather look before you write? Try the live demo
          <ArrowRightIcon
            class="size-4 transition-transform duration-300 group-hover:translate-x-0.5"
          />
        </a>
        <a
          class="inline-flex items-center gap-2 font-medium text-muted-foreground transition-colors hover:text-foreground"
          href="/login"
        >
          <span class="size-1.5 rounded-full bg-border" aria-hidden="true"></span>
          Already a client? Log in
        </a>
      </div>
    </div>

    <!-- Tilted a degree and a half, because it is a piece of paper. -->
    <div use:reveal={240} class="lg:-rotate-[1.5deg]">
      {@render emailStub()}
    </div>
  </div>
</section>

<!-- ── The form, and everything that answers "who reads this?" ──────────── -->
<section class="px-4 py-16 sm:px-6 sm:py-24">
  <div
    class="mx-auto grid w-full max-w-6xl gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-14"
  >
    <!-- Left rail. Sticky from lg, where the form is tall enough to scroll
         past it. -->
    <div use:reveal class="flex flex-col gap-8 lg:sticky lg:top-24 lg:self-start">
      <div>
        <h2 class="font-display text-2xl font-semibold tracking-tight">What happens next</h2>
        <ol class="mt-6 flex flex-col">
          {#each next as { title, copy }, i (title)}
            <li class="relative flex gap-4 border-t py-5 last:border-b">
              <span
                class="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full border border-primary-ink/25 bg-accent/60 font-display text-sm font-semibold text-primary-ink tabular-nums"
              >
                {i + 1}
              </span>
              <div class="min-w-0">
                <p class="font-semibold">{title}</p>
                <p class="mt-1 text-sm leading-relaxed text-muted-foreground">{copy}</p>
              </div>
            </li>
          {/each}
        </ol>
      </div>

      <p class="text-sm leading-relaxed text-muted-foreground">
        Prefer the phone? Leave a number and we'll call — the form is just the quickest way to reach
        us with the restaurant's name attached.
      </p>
    </div>

    <!-- Right: the message itself, drawn as a pad of order tickets. -->
    <div use:reveal={100} class="relative">
      <!-- A sheet peeking out behind the panel. Inert decoration: it says
           "pad of order tickets" and carries nothing to read. -->
      <div
        class="pointer-events-none absolute inset-x-5 -top-3 h-12 rounded-t-[1.75rem] border border-b-0 bg-muted/60"
        aria-hidden="true"
      ></div>

      <div
        class="grain relative overflow-hidden rounded-[2rem] border bg-card shadow-xl shadow-foreground/5"
      >
        <div
          class="flex items-center justify-between gap-4 border-b border-dashed px-6 py-4 sm:px-8"
        >
          <p
            class="font-mono text-[0.7rem] font-semibold tracking-[0.18em] text-muted-foreground uppercase"
          >
            {sent === null ? 'New message' : 'Sent'}
          </p>
          <span class="flex items-center gap-2 text-[0.7rem] font-medium text-muted-foreground">
            {#if sent === null}
              <MailIcon class="size-3.5" />
              Goes to a person
            {:else}
              <CheckIcon class="size-3.5 text-primary-ink" />
              On its way
            {/if}
          </span>
        </div>

        <div class="p-6 sm:p-8">
          {#if sent !== null}
            <!-- Success. Deliberately not a toast that scrolls away: it is the
                 only receipt there is, since nothing is emailed back. -->
            <div class="flex flex-col items-start">
              <span
                class="grid size-12 place-items-center rounded-full border border-primary-ink/30 bg-accent/60 text-primary-ink"
              >
                <SendIcon class="size-5" />
              </span>
              <h2 class="mt-5 font-display text-3xl font-semibold tracking-tight text-balance">
                {sent ? `Thanks, ${sent}.` : 'Thanks.'} It's in.
              </h2>
              <p class="mt-3 text-base leading-relaxed text-muted-foreground">
                Your message is in the CustomersFly inbox and a reply will come from a person, to
                the address you gave us. We don't send an automatic confirmation — this page is it.
              </p>

              <div class="mt-7 flex flex-wrap items-center gap-3">
                <Button href="/demo" class="rounded-full">
                  Try the live demo
                  <ArrowRightIcon />
                </Button>
                <Button variant="outline" class="rounded-full" onclick={copyEmail}>
                  {#if copied}
                    <CheckIcon class="text-primary-ink" />
                    Copied
                  {:else}
                    <CopyIcon />
                    Copy our address
                  {/if}
                </Button>
              </div>

              <p class="mt-6 text-sm text-muted-foreground">
                Forgot something? Send it to
                <a
                  class="font-medium underline decoration-primary decoration-2 underline-offset-4"
                  href="mailto:{CONTACT_EMAIL}">{CONTACT_EMAIL}</a
                > and it lands in the same place.
              </p>
            </div>
          {:else}
            <form method="post" use:enhance={track}>
              <!-- Honeypot: off-screen rather than `hidden`, since a great many
                   bots skip inputs the page has display:none'd. Never focusable
                   and never announced; anything in it filled every field on the
                   page, and the action answers those with the success they are
                   looking for and sends nothing. -->
              <div class="absolute -left-[9999px] w-px" aria-hidden="true">
                <label for="contact-website">Website</label>
                <input
                  id="contact-website"
                  name="website"
                  type="text"
                  tabindex="-1"
                  autocomplete="off"
                />
              </div>

              <Field.FieldGroup>
                <div class="grid gap-4 sm:grid-cols-2">
                  <Field.Field data-invalid={errorFor('name') ? true : undefined}>
                    <Field.FieldLabel for="contact-name">Your name</Field.FieldLabel>
                    <Input
                      id="contact-name"
                      name="name"
                      autocomplete="name"
                      required
                      aria-invalid={errorFor('name') ? 'true' : undefined}
                      aria-describedby={errorFor('name') ? 'contact-name-error' : undefined}
                      value={failure?.name ?? ''}
                    />
                    {#if errorFor('name')}
                      <Field.FieldError id="contact-name-error">{errorFor('name')}</Field.FieldError>
                    {/if}
                  </Field.Field>
                  <Field.Field data-invalid={errorFor('email') ? true : undefined}>
                    <Field.FieldLabel for="contact-email">Email</Field.FieldLabel>
                    <Input
                      id="contact-email"
                      name="email"
                      type="email"
                      autocomplete="email"
                      required
                      aria-invalid={errorFor('email') ? 'true' : undefined}
                      aria-describedby={errorFor('email') ? 'contact-email-error' : undefined}
                      value={failure?.email ?? ''}
                    />
                    {#if errorFor('email')}
                      <Field.FieldError id="contact-email-error">{errorFor('email')}</Field.FieldError
                      >
                    {/if}
                  </Field.Field>
                </div>

                <div class="grid gap-4 sm:grid-cols-2">
                  <Field.Field>
                    <Field.FieldLabel for="contact-restaurant">
                      Restaurant <span class="font-normal text-muted-foreground">(optional)</span>
                    </Field.FieldLabel>
                    <Input
                      id="contact-restaurant"
                      name="restaurant"
                      autocomplete="organization"
                      value={failure?.restaurant ?? ''}
                    />
                  </Field.Field>
                  <Field.Field>
                    <Field.FieldLabel for="contact-phone">
                      Phone <span class="font-normal text-muted-foreground">(optional)</span>
                    </Field.FieldLabel>
                    <Input
                      id="contact-phone"
                      name="phone"
                      type="tel"
                      autocomplete="tel"
                      value={failure?.phone ?? ''}
                    />
                    <Field.FieldDescription>
                      Only if you'd rather we called. Nothing here is texted.
                    </Field.FieldDescription>
                  </Field.Field>
                </div>

                <Field.Field data-invalid={errorFor('message') ? true : undefined}>
                  <Field.FieldLabel for="contact-message">What can we help with?</Field.FieldLabel>
                  <Textarea
                    id="contact-message"
                    name="message"
                    rows={6}
                    class="min-h-44"
                    required
                    maxlength={MESSAGE_MAX}
                    placeholder="The kind of place you run, how guests order today, and what you're hoping to fix."
                    aria-invalid={errorFor('message') ? 'true' : undefined}
                    aria-describedby={errorFor('message') ? 'contact-message-error' : undefined}
                    value={failure?.message ?? ''}
                    oninput={(e) => (typed = e.currentTarget.value.length)}
                  />
                  {#if errorFor('message')}
                    <Field.FieldError id="contact-message-error"
                      >{errorFor('message')}</Field.FieldError
                    >
                  {/if}
                  {#if typed > MESSAGE_MAX - 500}
                    <Field.FieldDescription>
                      {MESSAGE_MAX - typed} characters left.
                    </Field.FieldDescription>
                  {/if}
                </Field.Field>

                <!-- Only refusals about the whole message sit here; one about a
                     field is shown under that field. -->
                {#if failure?.error && !failure.field}
                  <Alert.Root variant="destructive">
                    <CircleAlertIcon />
                    <Alert.Description>{failure.error}</Alert.Description>
                  </Alert.Root>
                {/if}

                <div
                  class="flex flex-col gap-4 border-t border-dashed pt-6 sm:flex-row sm:items-center sm:justify-between"
                >
                  <p class="max-w-xs text-sm leading-relaxed text-muted-foreground">
                    No list, no drip sequence — your address is used to answer you and nothing else.
                  </p>
                  <Button
                    type="submit"
                    size="lg"
                    class="rounded-full max-sm:w-full"
                    disabled={submitting}
                  >
                    {#if submitting}
                      <Spinner />
                    {:else}
                      <SendIcon />
                    {/if}
                    Send the message
                  </Button>
                </div>
              </Field.FieldGroup>
            </form>
          {/if}
        </div>
      </div>

      <p class="mt-5 px-1 text-sm leading-relaxed text-muted-foreground">
        We're a small team in Belmont, Massachusetts. Read the
        <a class="underline underline-offset-2 hover:text-foreground" href="/privacy">
          privacy policy
        </a>
        for what happens to anything you send us.
        <a
          class="group inline-flex items-center gap-1 whitespace-nowrap underline underline-offset-2 hover:text-foreground"
          href="/#how-it-works"
        >
          How it works
          <ArrowUpRightIcon class="size-3.5" />
        </a>
      </p>
    </div>
  </div>
</section>

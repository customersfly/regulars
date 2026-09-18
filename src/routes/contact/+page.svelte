<script lang="ts">
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/seo.svelte';
  import { CONTACT_EMAIL } from '$lib/constants';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Textarea } from '$lib/components/ui/textarea';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Field from '$lib/components/ui/field';
  import * as Alert from '$lib/components/ui/alert';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CheckIcon from '@lucide/svelte/icons/check';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import MailIcon from '@lucide/svelte/icons/mail';
  import SendIcon from '@lucide/svelte/icons/send';
  import type { ActionData } from './$types';

  let { form }: { form: ActionData } = $props();

  const MESSAGE_MAX = 4000;

  // The Lamp field, a step down from the card it sits in rather than up from the
  // ground. `input.svelte` is the app's 32px field and is shared with every
  // other surface, so the marketing measurements are applied here instead.
  const FIELD =
    'min-h-12 rounded-xl border-2 border-background bg-background px-4 text-base md:text-[0.9375rem]';

  // What happens after Send. Nothing here is automated: no autoresponder, no sequence.
  const next = [
    {
      title: 'It lands in our inbox',
      copy: 'The message goes straight to the CustomersFly team: no ticket queue, no chatbot in front of it.'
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
  let typed = $state(0);

  // Local state as well as `form`: `applyAction` nulls `form` for a tick and the panel would flicker.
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
      // Focus the field the refusal is about.
      const field = result.type === 'failure' ? result.data?.field : null;
      if (typeof field === 'string') document.getElementById(`contact-${field}`)?.focus();
    };
  }

  const errorFor = (field: string) => (failure?.field === field ? failure.error : null);
</script>

<Seo
  title="Contact"
  description="Talk to the people who build CustomersFly. Tell us about your restaurant and we'll tell you honestly whether the repeat-customer system is worth your time."
/>

<section class="px-4 pt-8 pb-16 sm:px-6 sm:pb-20 lg:px-10">
  <div
    class="mx-auto grid w-full max-w-7xl items-start gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-14"
  >
    <div class="flex flex-col gap-7">
      <h1 class="font-display text-[clamp(2.5rem,6vw,4.5rem)] leading-[0.9] text-balance">
        Talk to the people who'd set it up.
      </h1>

      <p class="max-w-[44ch] text-lg leading-relaxed text-pretty text-muted-foreground">
        Nobody signs themselves up for CustomersFly. Every account is one we build by hand for one
        restaurant. So the first step is a conversation. Tell us about the place and we'll tell you,
        plainly, whether this is worth your time.
      </p>

      <!-- The address on the charcoal block, with the one flat disc in the
           corner the text is padded clear of. -->
      <div
        class="relative flex flex-col gap-2 overflow-hidden rounded-3xl bg-foreground px-6 pt-13 pb-6 text-background sm:py-5.5"
      >
        <!-- Narrow, the address needs the whole measure, so the block opens
             below the disc rather than beside it. -->
        <div
          class="pointer-events-none absolute -top-12 -right-12 size-28 rounded-full bg-primary sm:size-40"
          aria-hidden="true"
        ></div>
        <p class="relative text-[0.8125rem] font-bold">Or write to us directly</p>
        <a
          class="relative w-fit font-display text-2xl break-words sm:pr-24 sm:text-[1.75rem]"
          href="mailto:{CONTACT_EMAIL}"
        >
          {CONTACT_EMAIL}
        </a>
        <p class="relative text-[0.8125rem] leading-relaxed opacity-85">
          Same inbox as the form. Belmont, Massachusetts. Happy to come to you if you are nearby.
        </p>
      </div>

      <div>
        <h2 class="text-xl leading-[1.05] font-bold tracking-tight">What happens next</h2>
        <ol class="mt-1 flex flex-col">
          {#each next as { title, copy }, i (title)}
            <li class="grid grid-cols-[2.75rem_minmax(0,1fr)] gap-3.5 border-t border-border py-4">
              <span class="font-display text-[1.75rem] leading-none">{i + 1}</span>
              <div class="min-w-0">
                <p class="font-bold">{title}</p>
                <p class="mt-1 text-[0.8125rem] leading-relaxed text-muted-foreground">{copy}</p>
              </div>
            </li>
          {/each}
        </ol>
      </div>
    </div>

    <div class="flex flex-col gap-4">
      <div class="flex flex-col gap-4 rounded-3xl bg-card p-6 shadow-hard sm:p-7">
        <div
          class="flex items-center justify-between gap-4 border-b-2 border-dashed border-border pb-3 text-[0.8125rem] font-bold text-muted-foreground"
        >
          <p>{sent === null ? 'New message' : 'Sent'}</p>
          <span class="flex items-center gap-2">
            {#if sent === null}
              <MailIcon class="size-3.5" />
              Goes to a person
            {:else}
              <CheckIcon class="size-3.5" />
              On its way
            {/if}
          </span>
        </div>

        {#if sent !== null}
          <!-- Not a toast: this is the only receipt there is, since nothing is emailed back. -->
          <div class="flex flex-col items-start gap-4 py-2">
            <span class="grid size-12 place-items-center rounded-full bg-primary">
              <SendIcon class="size-5 text-primary-foreground" />
            </span>
            <h2 class="font-display text-3xl text-balance">
              {sent ? `Thanks, ${sent}.` : 'Thanks.'} It's in.
            </h2>
            <p class="leading-relaxed text-pretty text-muted-foreground">
              Your message is in the CustomersFly inbox and a reply will come from a person, to the
              address you gave us. We don't send an automatic confirmation. This page is it.
            </p>
            <p class="text-sm leading-relaxed text-muted-foreground">
              Forgot something? Send it to
              <a class="font-medium text-primary-ink" href="mailto:{CONTACT_EMAIL}">
                {CONTACT_EMAIL}
              </a>
              and it lands in the same place.
            </p>
            <Button href="/demo" variant="cta" size="cta-sm" class="mt-1">
              Try the live demo
              <ArrowRightIcon />
            </Button>
          </div>
        {:else}
          <form method="post" use:enhance={track}>
            <!-- Honeypot: off-screen rather than `hidden`, since many bots skip display:none inputs.
                 The action answers a filled one with success and sends nothing. -->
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
              <div class="grid gap-3.5 sm:grid-cols-2">
                <Field.Field data-invalid={errorFor('name') ? true : undefined}>
                  <Field.FieldLabel for="contact-name">Your name</Field.FieldLabel>
                  <Input
                    id="contact-name"
                    name="name"
                    class={FIELD}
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
                    class={FIELD}
                    autocomplete="email"
                    required
                    aria-invalid={errorFor('email') ? 'true' : undefined}
                    aria-describedby={errorFor('email') ? 'contact-email-error' : undefined}
                    value={failure?.email ?? ''}
                  />
                  {#if errorFor('email')}
                    <Field.FieldError id="contact-email-error">
                      {errorFor('email')}
                    </Field.FieldError>
                  {/if}
                </Field.Field>
              </div>

              <div class="grid gap-3.5 sm:grid-cols-2">
                <Field.Field>
                  <Field.FieldLabel for="contact-restaurant">
                    Restaurant <span class="font-normal text-muted-foreground">(optional)</span>
                  </Field.FieldLabel>
                  <Input
                    id="contact-restaurant"
                    name="restaurant"
                    class={FIELD}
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
                    class={FIELD}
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
                  class="{FIELD} min-h-44 py-3"
                  required
                  maxlength={MESSAGE_MAX}
                  placeholder="The kind of place you run, how guests order today, and what you're hoping to fix."
                  aria-invalid={errorFor('message') ? 'true' : undefined}
                  aria-describedby={errorFor('message') ? 'contact-message-error' : undefined}
                  value={failure?.message ?? ''}
                  oninput={(e) => (typed = e.currentTarget.value.length)}
                />
                {#if errorFor('message')}
                  <Field.FieldError id="contact-message-error">
                    {errorFor('message')}
                  </Field.FieldError>
                {/if}
                {#if typed > MESSAGE_MAX - 500}
                  <Field.FieldDescription>
                    {MESSAGE_MAX - typed} characters left.
                  </Field.FieldDescription>
                {/if}
              </Field.Field>

              <!-- Only refusals about the whole message; one about a field is shown under it. -->
              {#if failure?.error && !failure.field}
                <Alert.Root variant="destructive">
                  <CircleAlertIcon />
                  <Alert.Description>{failure.error}</Alert.Description>
                </Alert.Root>
              {/if}

              <div
                class="flex flex-col gap-4 border-t-2 border-dashed border-border pt-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <p class="max-w-xs text-[0.8125rem] leading-relaxed text-muted-foreground">
                  No list, no drip sequence. Your address is used to answer you and nothing else.
                </p>
                <Button
                  type="submit"
                  variant="cta"
                  size="cta-sm"
                  class="max-sm:w-full"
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

      <p class="px-1 text-sm leading-relaxed text-muted-foreground">
        Read the
        <a class="text-primary-ink" href="/privacy">privacy policy</a>
        for what happens to anything you send us.
      </p>
    </div>
  </div>
</section>

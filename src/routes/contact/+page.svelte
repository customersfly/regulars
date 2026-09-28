<script lang="ts">
  import { enhance } from '$app/forms';
  import { tick } from 'svelte';
  import Seo from '$lib/components/seo.svelte';
  import { CONTACT_EMAIL, CONTACT_MESSAGE_MAX } from '$lib/constants';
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
  import type { SubmitFunction } from '@sveltejs/kit';
  import type { ActionData } from './$types';

  let { form }: { form: ActionData } = $props();

  // What happens after Send. Nothing here is automated: no autoresponder, no sequence.
  const next = [
    {
      title: 'It lands in our inbox',
      copy: 'The message goes straight to the CustomersFly team: no ticket queue, no chatbot in front of it.'
    },
    {
      title: 'A person writes back',
      copy: 'Replying to your message reaches you at the address you leave here.'
    },
    {
      title: 'If it fits, we set it up',
      copy: 'Your offer, your codes, your printed table cards.'
    }
  ];

  let submitting = $state(false);
  let typed = $state(0);

  /** The fields the action can refuse. */
  type Wrong = 'name' | 'email' | 'restaurant' | 'phone' | 'message';

  // The receipt greets by first name; the form keeps whatever was typed.
  let sent = $derived(form && 'sent' in form ? (form.name?.split(/\s+/)[0] ?? '') : null);
  let failure = $derived(form && 'errors' in form ? form : null);
  let errors = $derived<Partial<Record<Wrong, string>>>(failure?.errors ?? {});
  let errorCount = $derived(Object.keys(errors).length);

  const COUNT_WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five'];

  const track: SubmitFunction = () => {
    submitting = true;
    return async ({ result, update }) => {
      submitting = false;
      // The page loads nothing, so there is nothing to invalidate.
      await update({ invalidateAll: false });
      await tick();
      // Focus follows the result: the receipt, the summary of several wrong
      // fields, or the one field that is wrong. A refusal about the whole
      // message is an alert beside the button focus is already on.
      if (result.type === 'success') {
        document.getElementById('contact-sent')?.focus();
      } else if (result.type === 'failure') {
        const wrong = Object.keys(result.data?.errors ?? {});
        if (wrong.length > 1) document.getElementById('contact-summary')?.focus();
        else if (wrong.length === 1) document.getElementById(`contact-${wrong[0]}`)?.focus();
      }
    };
  };

  // `true` or absent, as `data-invalid` and `aria-invalid` want it.
  const invalid = (field: Wrong) => (errors[field] ? true : undefined);
</script>

<Seo
  title="Contact"
  description="Talk to the people who build CustomersFly. Tell us about your restaurant and we’ll tell you honestly whether the repeat-customer system is worth your time."
/>

<!-- One grid, three blocks, in reading order: the intro, the form, then the
     address and what happens next. Wide, the form takes the right column
     beside both; below `lg` it comes straight after the intro, so a phone
     reaches the first field without scrolling past the rest. -->
<section class="px-4 pt-8 pb-16 sm:px-6 sm:pb-20 lg:px-10">
  <div
    class="mx-auto grid w-full max-w-7xl grid-cols-[minmax(0,1fr)] items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-14 lg:gap-y-7"
  >
    <div class="flex flex-col gap-5 lg:col-start-1 lg:row-start-1 lg:gap-7">
      <h1 class="font-display text-[clamp(2.5rem,6vw,4.5rem)] leading-[0.9] text-balance">
        Talk to the people who’d set it up.
      </h1>

      <p class="max-w-[44ch] text-lg leading-relaxed text-pretty text-muted-foreground">
        Nobody signs themselves up for CustomersFly. Every account is one we build by hand for one
        restaurant. So the first step is a conversation. Tell us about the place and we’ll tell you,
        plainly, whether this is worth your time.
      </p>
    </div>

    <div class="flex flex-col gap-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
      <div class="flex flex-col gap-4 rounded-3xl bg-card p-5 shadow-hard sm:p-7">
        <div
          class="flex items-center justify-between gap-4 border-b-2 border-dashed border-border pb-3 text-caption font-bold text-muted-foreground"
        >
          <p>{sent === null ? 'New message' : 'Sent'}</p>
          <span class="flex items-center gap-2">
            {#if sent === null}
              <MailIcon class="size-3.5" aria-hidden="true" />
              Goes to a person
            {:else}
              <CheckIcon class="size-3.5" aria-hidden="true" />
              On its way
            {/if}
          </span>
        </div>

        {#if sent !== null}
          <!-- Not a toast: this is the only receipt there is, since nothing is emailed back.
               Its heading takes focus when the form is swapped for it. -->
          <div class="flex flex-col items-start gap-4 py-2">
            <span class="grid size-12 place-items-center rounded-full bg-primary">
              <SendIcon class="size-5 text-primary-foreground" aria-hidden="true" />
            </span>
            <h2
              id="contact-sent"
              tabindex="-1"
              class="font-display text-3xl text-balance outline-none"
            >
              {sent ? `Thanks, ${sent}.` : 'Thanks.'} It’s in.
            </h2>
            <p class="leading-relaxed text-pretty text-muted-foreground">
              Your message is in the CustomersFly inbox and a reply will come from a person, to the
              address you gave us. We don’t send an automatic confirmation. This page is it.
            </p>
            <p class="text-sm leading-relaxed text-muted-foreground">
              Forgot something? Send it to
              <a
                class="font-medium text-primary-ink underline underline-offset-4"
                href="mailto:{CONTACT_EMAIL}">{CONTACT_EMAIL}</a
              >
              and it lands in the same place.
            </p>
            <Button href="/demo" variant="cta" size="cta-sm" class="mt-1">
              Try the demo
              <ArrowRightIcon />
            </Button>
          </div>
        {:else}
          <!-- `novalidate`: the action checks every field at once and says what
               is wrong with each, where the browser would stop at the first. -->
          <form method="post" novalidate use:enhance={track}>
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
              {#if errorCount > 1}
                <!-- GOV.UK's error summary: focused on the failed send, one link per field. -->
                <Alert.Root variant="destructive" id="contact-summary" tabindex={-1}>
                  <CircleAlertIcon />
                  <Alert.Title class="font-bold"
                    >{COUNT_WORDS[errorCount]} things to fix</Alert.Title
                  >
                  <Alert.Description>
                    <ul class="flex flex-col gap-1">
                      {#each Object.entries(errors) as [field, message] (field)}
                        <li>
                          <a class="underline underline-offset-4" href="#contact-{field}"
                            >{message}</a
                          >
                        </li>
                      {/each}
                    </ul>
                  </Alert.Description>
                </Alert.Root>
              {/if}

              <div class="grid gap-3.5 sm:grid-cols-2">
                <Field.Field data-invalid={invalid('name')}>
                  <Field.FieldLabel for="contact-name">Name</Field.FieldLabel>
                  <Input
                    id="contact-name"
                    name="name"
                    autocomplete="name"
                    required
                    aria-invalid={invalid('name')}
                    aria-describedby={errors.name ? 'contact-name-error' : undefined}
                    value={failure?.name ?? ''}
                  />
                  {#if errors.name}<Field.FieldError id="contact-name-error"
                      >{errors.name}</Field.FieldError
                    >{/if}
                </Field.Field>
                <Field.Field data-invalid={invalid('email')}>
                  <Field.FieldLabel for="contact-email">Email</Field.FieldLabel>
                  <Input
                    id="contact-email"
                    name="email"
                    type="email"
                    autocomplete="email"
                    required
                    aria-invalid={invalid('email')}
                    aria-describedby={errors.email ? 'contact-email-error' : undefined}
                    value={failure?.email ?? ''}
                  />
                  {#if errors.email}<Field.FieldError id="contact-email-error"
                      >{errors.email}</Field.FieldError
                    >{/if}
                </Field.Field>
              </div>

              <div class="grid gap-3.5 sm:grid-cols-2">
                <Field.Field data-invalid={invalid('restaurant')}>
                  <Field.FieldLabel for="contact-restaurant">
                    Restaurant <span class="font-normal text-muted-foreground">(optional)</span>
                  </Field.FieldLabel>
                  <Input
                    id="contact-restaurant"
                    name="restaurant"
                    autocomplete="organization"
                    aria-invalid={invalid('restaurant')}
                    aria-describedby={errors.restaurant ? 'contact-restaurant-error' : undefined}
                    value={failure?.restaurant ?? ''}
                  />
                  {#if errors.restaurant}<Field.FieldError id="contact-restaurant-error"
                      >{errors.restaurant}</Field.FieldError
                    >{/if}
                </Field.Field>
                <Field.Field data-invalid={invalid('phone')}>
                  <Field.FieldLabel for="contact-phone">
                    Phone <span class="font-normal text-muted-foreground">(optional)</span>
                  </Field.FieldLabel>
                  <Input
                    id="contact-phone"
                    name="phone"
                    type="tel"
                    autocomplete="tel"
                    aria-invalid={invalid('phone')}
                    aria-describedby={errors.phone ? 'contact-phone-error' : undefined}
                    value={failure?.phone ?? ''}
                  />
                  {#if errors.phone}<Field.FieldError id="contact-phone-error"
                      >{errors.phone}</Field.FieldError
                    >{/if}
                  <Field.FieldDescription>
                    Only if you’d rather we called. Nothing here is texted.
                  </Field.FieldDescription>
                </Field.Field>
              </div>

              <Field.Field data-invalid={invalid('message')}>
                <Field.FieldLabel for="contact-message">What can we help with?</Field.FieldLabel>
                <Textarea
                  id="contact-message"
                  name="message"
                  rows={6}
                  class="min-h-44"
                  required
                  maxlength={CONTACT_MESSAGE_MAX}
                  placeholder="The kind of place you run, how guests order today, and what you’re hoping to fix."
                  aria-invalid={invalid('message')}
                  aria-describedby={errors.message ? 'contact-message-error' : undefined}
                  value={failure?.message ?? ''}
                  oninput={(e) => (typed = e.currentTarget.value.length)}
                />
                {#if errors.message}<Field.FieldError id="contact-message-error"
                    >{errors.message}</Field.FieldError
                  >{/if}
                {#if typed > CONTACT_MESSAGE_MAX - 500}
                  <Field.FieldDescription class="tabular-nums">
                    {CONTACT_MESSAGE_MAX - typed} characters left.
                  </Field.FieldDescription>
                {/if}
              </Field.Field>

              <!-- Only refusals about the whole message; one about a field is shown under it. -->
              {#if failure?.error}
                <Alert.Root variant="destructive">
                  <CircleAlertIcon />
                  <Alert.Description>{failure.error}</Alert.Description>
                </Alert.Root>
              {/if}

              <div class="flex border-t-2 border-dashed border-border pt-4 sm:justify-end">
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

      <p class="px-1 text-sm leading-relaxed text-pretty text-muted-foreground">
        Your message comes to us by email, and your address is used to answer you and nothing else.
      </p>
    </div>

    <div class="flex flex-col gap-7 lg:col-start-1 lg:row-start-2">
      <!-- The address on the charcoal block, with the one flat disc in the
           corner. Narrow, the block opens below the disc; from `sm` every line
           is padded clear of it. -->
      <div
        class="relative flex flex-col gap-2 overflow-hidden rounded-3xl bg-foreground px-6 pt-13 pb-6 text-background sm:py-5.5"
      >
        <div
          class="pointer-events-none absolute -top-12 -right-12 size-28 rounded-full bg-primary sm:size-40"
          aria-hidden="true"
        ></div>
        <p class="relative text-caption font-bold sm:pr-32">Or write to us directly</p>
        <a
          class="relative w-fit font-display text-xl underline decoration-2 underline-offset-[5px] sm:text-[1.75rem]"
          href="mailto:{CONTACT_EMAIL}"
        >
          {CONTACT_EMAIL}
        </a>
        <p class="relative text-caption leading-relaxed text-pretty opacity-85 sm:pr-32">
          Same inbox as the form. Belmont, Massachusetts. Happy to come to you if you are nearby.
        </p>
      </div>

      <div>
        <h2 class="text-xl leading-[1.05] font-bold tracking-tight">What happens next</h2>
        <ol class="mt-1 flex flex-col">
          {#each next as { title, copy }, i (title)}
            <li class="grid grid-cols-[2.75rem_minmax(0,1fr)] gap-3.5 border-t border-border py-4">
              <span class="font-display text-[1.75rem] leading-none" aria-hidden="true"
                >{i + 1}</span
              >
              <div class="min-w-0">
                <p class="font-bold">{title}</p>
                <p class="mt-1 text-caption leading-relaxed text-muted-foreground">{copy}</p>
              </div>
            </li>
          {/each}
        </ol>
      </div>
    </div>
  </div>
</section>

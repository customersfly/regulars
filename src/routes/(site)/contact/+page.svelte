<script lang="ts">
  import { tick } from 'svelte';
  import { brand } from '#lib/brand.js';
  import Seo from '#lib/components/seo.svelte';
  import { Button } from '#lib/components/ui/button/index.js';
  import { Input } from '#lib/components/ui/input/index.js';
  import { Textarea } from '#lib/components/ui/textarea/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import { ErrorSummary } from '#lib/components/ui/error-summary/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CheckIcon from '@lucide/svelte/icons/check';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import MailIcon from '@lucide/svelte/icons/mail';
  import SendIcon from '@lucide/svelte/icons/send';
  import { sendMessage } from './contact.remote';

  // What happens after Send. Nothing here is automated: no autoresponder, no sequence.
  const next = [
    {
      title: 'It lands in an inbox',
      copy: 'The message goes by email to the people who run this site. No ticket queue, no chatbot in front of it.',
    },
    {
      title: 'A person writes back',
      copy: 'Replying reaches you at the address you leave here.',
    },
    {
      title: 'We work out the next step',
      copy: 'Running it for your restaurant, changing it to fit, or pointing you at the right part of the code.',
    },
  ];

  const MESSAGE_MAX = 5000;

  // An instance released when the page is left, so a second visit starts with a fresh form.
  const contact = sendMessage.for('contact');
  const { fields } = contact;

  /** The fields the form can refuse, in the order it shows them. */
  const WRONG = ['name', 'email', 'restaurant', 'phone', 'message'] as const;
  type Wrong = (typeof WRONG)[number];

  // The receipt greets by first name.
  const sent = $derived(contact.result?.sent ? (contact.result.name.split(/\s+/)[0] ?? '') : null);
  // A refusal about the whole message (a limit or a failed send) has an empty path.
  const refusal = $derived(
    fields.allIssues()?.find((issue) => issue.path.length === 0)?.message ?? null,
  );
  // `[control id, message]` in form order, as the summary lists them.
  const summary = $derived(
    WRONG.flatMap((field) => {
      const message = fields[field].issues()?.[0]?.message;
      return message ? [[`contact-${field}`, message] as const] : [];
    }),
  );
  const typed = $derived(fields.message.value()?.length ?? 0);

  const invalid = (field: Wrong) => (fields[field].issues() ? true : undefined);
</script>

<Seo
  title="Contact"
  description="Talk to the people who run {brand.name}: about running it for your restaurant, setting it up, or building something with it."
/>

<!-- One grid, three blocks in reading order: the intro, the form, then the address and what
     happens next. Below `lg` the form follows the intro, so a phone reaches the first field
     without scrolling past the rest. -->
<section class="px-4 pt-8 pb-16 sm:px-6 sm:pb-20 lg:px-10">
  <div
    class="mx-auto grid w-full max-w-7xl grid-cols-[minmax(0,1fr)] items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-14 lg:gap-y-7"
  >
    <div class="flex flex-col gap-5 lg:col-start-1 lg:row-start-1 lg:gap-7">
      <h1 class="font-display text-[clamp(2.5rem,6vw,4.5rem)] leading-[0.9] text-balance">
        Talk to us.
      </h1>
      <p class="max-w-[44ch] text-lg leading-relaxed text-pretty text-muted-foreground">
        Thinking of running it for your restaurant, want a hand setting it up, or want the people
        behind it to build something for you? Tell us about the place and a person will write back.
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
          <!-- The only receipt there is, since nothing is emailed back. Its heading takes focus. -->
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
              Your message is in our inbox and a reply will come from a person, to the address you
              gave. There’s no automatic confirmation. This page is it.
            </p>
            <p class="text-sm leading-relaxed text-muted-foreground">
              Forgot something? Send it to
              <a
                class="font-medium text-primary-ink underline underline-offset-4"
                href="mailto:{brand.contactEmail}"
              >
                {brand.contactEmail}
              </a>
              and it lands in the same place.
            </p>
            <Button href="/demo" variant="cta" size="cta-sm" class="mt-1">
              Try the demo
              <ArrowRightIcon />
            </Button>
          </div>
        {:else}
          <!-- `novalidate`: the server checks every field at once and names each problem,
               where the browser would stop at the first. -->
          <form
            {...contact.enhance(async ({ submit }) => {
              const ok = await submit();
              await tick();
              // Focus follows the result: the receipt, the summary of several problems, or the
              // one field that is wrong. A whole-form refusal sits beside the focused button.
              if (ok) document.getElementById('contact-sent')?.focus();
              else if (summary.length > 1) document.getElementById('contact-summary')?.focus();
              else if (summary.length === 1) document.getElementById(summary[0][0])?.focus();
            })}
            novalidate
          >
            <!-- Honeypot: off-screen rather than `hidden`, which many bots skip. -->
            <div class="absolute -left-[9999px] w-px" aria-hidden="true">
              <label for="contact-website">Website</label>
              <input
                {...fields.website.as('text')}
                id="contact-website"
                tabindex="-1"
                autocomplete="off"
              />
            </div>

            <Field.Group>
              <!-- Shown from two problems; one is said beside its field, which takes focus. -->
              <ErrorSummary errors={summary} id="contact-summary" />

              <div class="grid gap-3.5 sm:grid-cols-2">
                <Field.Field data-invalid={invalid('name')}>
                  <Field.Label for="contact-name">Name</Field.Label>
                  <Input
                    {...fields.name.as('text')}
                    id="contact-name"
                    autocomplete="name"
                    required
                  />
                  <Field.Error errors={fields.name.issues()} />
                </Field.Field>
                <Field.Field data-invalid={invalid('email')}>
                  <Field.Label for="contact-email">Email</Field.Label>
                  <Input
                    {...fields.email.as('email')}
                    id="contact-email"
                    autocomplete="email"
                    required
                  />
                  <Field.Error errors={fields.email.issues()} />
                </Field.Field>
              </div>

              <div class="grid gap-3.5 sm:grid-cols-2">
                <Field.Field data-invalid={invalid('restaurant')}>
                  <Field.Label for="contact-restaurant">
                    Restaurant <span class="font-normal text-muted-foreground">(optional)</span>
                  </Field.Label>
                  <Input
                    {...fields.restaurant.as('text')}
                    id="contact-restaurant"
                    autocomplete="organization"
                  />
                  <Field.Error errors={fields.restaurant.issues()} />
                </Field.Field>
                <Field.Field data-invalid={invalid('phone')}>
                  <Field.Label for="contact-phone">
                    Phone <span class="font-normal text-muted-foreground">(optional)</span>
                  </Field.Label>
                  <Input {...fields.phone.as('tel')} id="contact-phone" autocomplete="tel" />
                  <Field.Error errors={fields.phone.issues()} />
                  <Field.Description>Only if you’d rather we called.</Field.Description>
                </Field.Field>
              </div>

              <Field.Field data-invalid={invalid('message')}>
                <Field.Label for="contact-message">What can we help with?</Field.Label>
                <Textarea
                  {...fields.message.as('text')}
                  id="contact-message"
                  rows={6}
                  class="min-h-44"
                  required
                  maxlength={MESSAGE_MAX}
                  placeholder="The kind of place you run, how guests order today, and what you’d like help with."
                />
                <Field.Error errors={fields.message.issues()} />
                {#if typed > MESSAGE_MAX - 500}
                  <Field.Description class="tabular-nums">
                    {MESSAGE_MAX - typed} characters left.
                  </Field.Description>
                {/if}
              </Field.Field>

              {#if refusal}
                <Alert.Root variant="destructive">
                  <CircleAlertIcon />
                  <Alert.Description>{refusal}</Alert.Description>
                </Alert.Root>
              {/if}

              <div class="flex border-t-2 border-dashed border-border pt-4 sm:justify-end">
                <Button
                  type="submit"
                  variant="cta"
                  size="cta-sm"
                  class="max-sm:w-full"
                  pending={contact.pending > 0}
                >
                  {#if contact.pending > 0}
                    <Spinner />
                  {:else}
                    <SendIcon />
                  {/if}
                  Send the message
                </Button>
              </div>
            </Field.Group>
          </form>
        {/if}
      </div>

      <p class="px-1 text-sm leading-relaxed text-pretty text-muted-foreground">
        Your message comes to us by email, and your address is used to answer you and nothing else.
        Read the
        <a class="font-medium text-foreground underline underline-offset-4" href="/privacy">
          privacy policy
        </a>.
      </p>
    </div>

    <div class="flex flex-col gap-7 lg:col-start-1 lg:row-start-2">
      <!-- The address on a charcoal block with the one flat disc in the corner. -->
      <div
        class="relative flex flex-col gap-2 overflow-hidden rounded-3xl bg-foreground px-6 pt-13 pb-6 text-background sm:py-5.5"
      >
        <div
          class="pointer-events-none absolute -top-12 -right-12 size-28 rounded-full bg-primary sm:size-40"
          aria-hidden="true"
        ></div>
        <p class="relative text-caption font-bold sm:pr-32">Or write to us directly</p>
        <a
          class="relative w-fit font-display text-xl break-all underline decoration-2 underline-offset-[5px] sm:text-[1.75rem]"
          href="mailto:{brand.contactEmail}"
        >
          {brand.contactEmail}
        </a>
        <p class="relative text-caption leading-relaxed text-pretty opacity-85 sm:pr-32">
          Same inbox as the form. {brand.town}.
        </p>
      </div>

      <div>
        <h2 class="text-xl leading-[1.05] font-bold tracking-tight">What happens next</h2>
        <ol class="mt-1 flex flex-col">
          {#each next as { title, copy }, i (title)}
            <li class="grid grid-cols-[2.75rem_minmax(0,1fr)] gap-3.5 border-t border-border py-4">
              <span class="font-display text-[1.75rem] leading-none" aria-hidden="true">
                {i + 1}
              </span>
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

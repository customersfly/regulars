<script lang="ts">
  import { countOf, formatPhone } from '#lib/format.js';
  import { offerPath, signupPath } from '#lib/guest-links.js';
  import { DEMO_SLUG } from '#lib/demo.js';
  import { numberWord } from '#lib/offer-text.js';
  import { BIRTHDAY_SEND_HOUR, STAGE_TIMING } from '#lib/stages.js';
  import { clockHour, DAY_MS } from '#lib/wall-clock.js';
  import Seo from '#lib/components/seo.svelte';
  import DemoStepper from '#lib/components/demo/demo-stepper.svelte';
  import MailFrame from '#lib/components/demo/mail-frame.svelte';
  import PhoneText from '#lib/components/demo/phone-text.svelte';
  import { STEPS_DONE } from '#lib/components/demo/steps.js';
  import { Badge } from '#lib/components/ui/badge/index.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CheckIcon from '@lucide/svelte/icons/check';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import MailIcon from '@lucide/svelte/icons/mail';
  import type { SendState } from '#lib/server/demo.js';

  let { data } = $props();

  // When each later message goes and what it waits for, in the stage rules' own terms.
  const LATER = {
    reminder: {
      title: 'The nudge',
      when: `${numberWord(STAGE_TIMING.reminder.opens / DAY_MS, { capital: true })} days later`,
      condition: 'Only while the gift is still unused. One reminder, never two.',
      noText:
        'By email alone: texts for the reminder start switched off, since it is a second message nobody asked for and each text costs money.',
    },
    'review-request': {
      title: 'The review request',
      when: 'A day or two after the gift is used',
      condition: 'Timed from the visit, not the signup, so the ask lands after the meal.',
      noText: 'By email alone: texts for this message are switched off.',
    },
    birthday: {
      title: 'The birthday treat',
      when: `On their birthday, from ${clockHour(BIRTHDAY_SEND_HOUR)}`,
      condition: 'Only for guests who gave a birthday, and once a year.',
      noText: 'By email alone: texts for this message are switched off.',
    },
  } as const;

  const SENT: Record<SendState, string> = {
    sent: 'Sent to',
    failed: 'Could not be sent to',
    unsent: 'Not sent to',
  };

  // Either channel counts; the lines under the badge say which.
  let arrived = $derived(data.delivery?.email === 'sent' || data.delivery?.sms === 'sent');

  let next = $derived(
    data.progress === 'used'
      ? { href: '/demo/dashboard', label: 'See the owner’s dashboard', gift: false }
      : data.token
        ? { href: offerPath(data.token), label: 'Open your gift', gift: true }
        : { href: signupPath(DEMO_SLUG), label: 'Join as the guest', gift: false },
  );
</script>

<Seo
  title="The welcome · demo"
  description="The welcome email and text a guest gets on joining, and the messages that follow."
  noindex
/>

<DemoStepper current="welcome" done={STEPS_DONE[data.progress]} token={data.token} next />

{#snippet sendLine(state: SendState, where: string)}
  <li class="flex items-start gap-2">
    {#if state === 'sent'}
      <CheckIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
    {:else}
      <CircleAlertIcon class="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
    {/if}
    <span class="min-w-0 break-words">{SENT[state]} {where}</span>
  </li>
{/snippet}

<!-- The text beside a message's email, or why it has none. -->
{#snippet textLeg(sms: typeof data.welcome.sms, without: string, live = false)}
  {#if sms}
    <PhoneText
      from={data.restaurantName}
      body={sms.body}
      caption="{countOf(sms.segments, 'segment')}, {sms.body.length} characters"
      {live}
    />
  {:else}
    <p
      class="rounded-3xl border-2 border-dashed border-border px-4 py-5 text-caption leading-relaxed text-pretty text-muted-foreground"
    >
      {without}
    </p>
  {/if}
{/snippet}

<div class="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
  <h1 class="font-display text-[clamp(2.25rem,5.5vw,4rem)] leading-[0.9] text-balance">
    {#if !data.name}
      The welcome, as a guest gets it.
    {:else if arrived}
      Your welcome, as it arrived.
    {:else}
      Your welcome, as it would arrive.
    {/if}
  </h1>
  <p class="mt-5 max-w-2xl text-lg leading-relaxed text-pretty text-muted-foreground">
    {#if data.name && !arrived}
      It could not be sent to you this time, {data.name}. This is what {data.restaurantName} would
      have sent, word for word, and what a real guest would get after it. Nobody at the restaurant
      writes, schedules or remembers any of it.
    {:else if data.name}
      This is what {data.restaurantName} sent you, {data.name}, word for word, and what a real guest
      would get after it. Nobody at the restaurant writes, schedules or remembers any of it.
    {:else}
      This is what {data.restaurantName} sends a guest who joins, word for word. Join and these
      become yours, with your own link inside.
    {/if}
  </p>

  <section
    class="mt-10 grid grid-cols-[minmax(0,1fr)] gap-6 border-t-2 border-border pt-7 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] lg:gap-8"
    aria-labelledby="welcome-heading"
  >
    <div class="flex flex-col items-start gap-2.5">
      <p class="text-caption text-muted-foreground">The moment they join</p>
      <h2 id="welcome-heading" class="text-2xl font-bold tracking-tight">The welcome</h2>
      {#if data.delivery}
        {#if arrived}
          <Badge variant="ink">Really sent</Badge>
        {:else}
          <Badge variant="ground">Not sent</Badge>
        {/if}
        <ul class="flex flex-col gap-1.5 text-caption leading-relaxed">
          {@render sendLine(data.delivery.email, data.delivery.to)}
          {#if data.welcome.sms}
            {@render sendLine(data.delivery.sms, formatPhone(data.delivery.phone))}
          {/if}
        </ul>
      {:else}
        <Badge variant="ground">Sample</Badge>
        <p class="text-caption leading-relaxed text-pretty text-muted-foreground">
          Written to a sample guest. Join and it is sent to you.
        </p>
      {/if}
    </div>

    <div
      class="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:items-start"
    >
      {@render textLeg(
        data.welcome.sms,
        'Texts are switched off for the welcome, so it goes by email alone.',
        Boolean(data.token),
      )}
      <MailFrame
        from={data.restaurantName}
        subject={data.welcome.email.subject}
        html={data.welcome.email.html}
      />
    </div>
  </section>

  <h2 class="mt-14 font-display text-[clamp(1.75rem,4vw,2.5rem)] leading-[0.95] text-balance">
    What a real guest gets later.
  </h2>
  <p class="mt-3 max-w-2xl leading-relaxed text-pretty text-muted-foreground">
    The demo sends the welcome and nothing else. These are the same templates, filled in for you, so
    you can read them without waiting for them.
  </p>

  <ol class="mt-6">
    {#each data.later as { kind, preview } (kind)}
      {const stage = $derived(LATER[kind])}
      <li
        class="grid grid-cols-[minmax(0,1fr)] gap-6 border-t-2 border-border py-7 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] lg:gap-8"
      >
        <div class="flex flex-col items-start gap-2.5">
          <p class="text-caption text-muted-foreground">{stage.when}</p>
          <h3 class="text-2xl font-bold tracking-tight">{stage.title}</h3>
          <Badge variant="ground">Preview, never sent here</Badge>
          <p class="text-caption leading-relaxed text-pretty text-muted-foreground">
            {stage.condition}
          </p>
        </div>

        <div
          class="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:items-start"
        >
          {@render textLeg(preview.sms, stage.noText)}
          <!-- Folded: three tall frames would make the page a wall of white boxes. -->
          <details class="group">
            <summary
              class="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl border-2 border-border px-4 text-sm font-bold hover:bg-muted [&::-webkit-details-marker]:hidden"
            >
              <MailIcon class="size-4" aria-hidden="true" />
              <span class="group-open:hidden">Show the email</span>
              <span class="hidden group-open:inline">Hide the email</span>
              <span class="sr-only">: {preview.email.subject}</span>
            </summary>
            <MailFrame
              class="mt-3"
              from={data.restaurantName}
              subject={preview.email.subject}
              html={preview.email.html}
            />
          </details>
        </div>
      </li>
    {/each}
  </ol>

  <div
    class="mt-4 flex flex-col items-start gap-5 rounded-4xl bg-foreground px-6 py-7 text-background sm:flex-row sm:items-center sm:justify-between sm:gap-8 sm:px-8"
  >
    <p class="max-w-[60ch] leading-relaxed text-pretty">
      The welcome goes out at signup. The nudge follows only while the gift is unused, and the
      review request only after it is used.
    </p>
    <Button
      href={next.href}
      variant="cta"
      size="cta"
      class="shrink-0 max-sm:w-full"
      data-sveltekit-preload-data={next.gift ? false : undefined}
    >
      {next.label}
      <ArrowRightIcon />
    </Button>
  </div>
</div>

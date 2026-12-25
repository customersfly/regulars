<script lang="ts">
  import { brand } from '#lib/brand.js';
  import Seo from '#lib/components/seo.svelte';
  import StartOver from '#lib/components/demo/start-over.svelte';
  import {
    DEMO_STEPS,
    STEPS_DONE,
    resumeStep,
    stepHref,
    stepNumber,
    type StepKey,
  } from '#lib/components/demo/steps.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import ChartColumnIcon from '@lucide/svelte/icons/chart-column';
  import CheckIcon from '@lucide/svelte/icons/check';
  import GiftIcon from '@lucide/svelte/icons/gift';
  import MailIcon from '@lucide/svelte/icons/mail';
  import QrCodeIcon from '@lucide/svelte/icons/qr-code';

  let { data } = $props();

  const ICONS: Record<StepKey, typeof GiftIcon> = {
    join: QrCodeIcon,
    welcome: MailIcon,
    gift: GiftIcon,
    dashboard: ChartColumnIcon,
  };
  const RESUME: Record<StepKey, string> = {
    join: 'Start as the guest',
    welcome: 'Read your welcome',
    gift: 'Open your gift',
    dashboard: 'See the owner’s dashboard',
  };

  let resume = $derived(resumeStep(data.progress));
  let at = $derived(stepNumber(resume));
  let done = $derived(STEPS_DONE[data.progress]);

  // Said from what this deployment can really send, never promised.
  let sending = $derived.by(() => {
    const { email, sms } = data.sends;
    const what =
      email && sms
        ? 'Joining sends one welcome email and one text, to the address and number you type.'
        : email
          ? 'Joining sends one welcome email to the address you type. Texts are switched off on this site.'
          : sms
            ? 'Joining sends one welcome text to the number you type. Email is switched off on this site.'
            : 'This site has no email or text provider set up, so joining sends nothing. The welcome page shows the message as it would arrive.';
    const local = data.local
      ? ' Running it on your own machine with no provider keys, they are printed in the terminal instead.'
      : '';
    return `${what}${local} Nothing follows: the later messages are shown, never sent.`;
  });

  let truths = $derived([
    {
      title: 'The software is real',
      copy: `Every page is the open-source software that runs a restaurant’s list: the signup, the messages, the gift page and the owner’s results. Nothing here is a mock-up.`,
    },
    {
      title: 'The restaurant is not',
      copy: `${data.restaurantName} is made up. Its ordering site is a stand-in page, and its results sit on months of sample history with your visit added on top.`,
    },
    {
      title: 'What is sent, and kept',
      copy: `${sending} Demo guests are deleted after ${data.retentionDays} days, by an hourly clean-up or the next time the demo is used.`,
    },
  ]);
</script>

<Seo
  title="The demo"
  description="Join a made-up restaurant’s guest list, use the gift it sends you, then see your visit on the owner’s dashboard. About three minutes, no account."
/>

<!-- The landing hero's charcoal block and its one disc, so the demo reads as the same place. -->
<section class="px-4 pt-2 pb-10 sm:px-6 lg:px-10">
  <div
    class="relative mx-auto flex w-full max-w-7xl flex-col gap-8 overflow-hidden rounded-4xl bg-foreground px-6 py-10 text-background sm:px-10 sm:py-14 lg:px-16 lg:py-16"
  >
    <div
      class="pointer-events-none absolute -top-20 -right-20 size-48 rounded-full bg-primary sm:-top-24 sm:-right-24 sm:size-64 lg:-top-32 lg:-right-28 lg:size-96"
      aria-hidden="true"
    ></div>

    <!-- Focused by "Start over", which lands here. -->
    <h1
      id="demo-start"
      tabindex="-1"
      class="relative mt-20 max-w-3xl font-display text-[clamp(2.75rem,8vw,5.5rem)] leading-[0.88] text-balance outline-none sm:mt-24 lg:mt-10"
    >
      Be the guest. Then be the owner.
    </h1>

    <div class="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-end lg:gap-12">
      <p class="max-w-[44ch] text-lg leading-relaxed text-pretty opacity-85 sm:text-xl">
        {#if data.name}
          Welcome back, {data.name}. You’re at step {at} of four:
          {DEMO_STEPS[at - 1].title.toLowerCase()}.
        {:else}
          Join {data.restaurantName}’s guest list on your own phone, use the gift it sends you, then
          see your visit on the owner’s dashboard. About three minutes, no account.
        {/if}
      </p>

      <div class="flex shrink-0 flex-col items-start gap-2">
        <Button
          href={stepHref(resume, data.token) ?? stepHref('join', null)}
          variant="cta"
          size="cta"
        >
          {RESUME[resume]}
          <ArrowRightIcon />
        </Button>
        {#if data.progress !== 'none'}
          <StartOver class="px-1" />
        {/if}
      </div>
    </div>
  </div>
</section>

<section class="px-4 pb-14 sm:px-6 sm:pb-16 lg:px-10" aria-labelledby="steps-heading">
  <div class="mx-auto flex w-full max-w-7xl flex-col gap-6">
    <h2 id="steps-heading" class="font-display text-[clamp(2rem,4.5vw,3rem)] leading-[0.95]">
      Four steps.
    </h2>

    <ol class="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {#each DEMO_STEPS as step, i (step.key)}
        {const n = $derived(i + 1)}
        {const href = $derived(stepHref(step.key, data.token))}
        {const Icon = $derived(ICONS[step.key])}
        <li
          class="flex flex-col gap-3 rounded-3xl bg-card p-5 text-card-foreground shadow-hard sm:p-6"
          aria-current={n === at ? 'step' : undefined}
        >
          <div class="flex items-start justify-between gap-2">
            <span
              class={[
                'grid size-10 place-items-center rounded-full font-display text-lg',
                n === at
                  ? 'bg-primary text-primary-foreground'
                  : n <= done
                    ? 'bg-foreground text-background'
                    : 'bg-muted text-muted-foreground',
              ]}
            >
              {#if n <= done && n !== at}
                <CheckIcon class="size-5" aria-hidden="true" />
                <span class="sr-only">Step {n}, done</span>
              {:else}
                <span class="sr-only">Step</span>
                {n}
              {/if}
            </span>
            <Icon class="mt-2 size-5 text-muted-foreground" aria-hidden="true" />
          </div>
          <h3 class="text-xl leading-[1.1] font-bold tracking-tight text-balance">{step.title}</h3>
          <p class="text-caption leading-relaxed text-pretty text-muted-foreground">{step.copy}</p>
          <div class="mt-auto pt-1">
            {#if href}
              <a
                {href}
                class="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-primary-ink underline-offset-4 hover:underline"
                data-sveltekit-preload-data={step.key === 'gift' ? false : undefined}
              >
                {n <= done && n !== at ? 'See it again' : n === at ? 'Up next' : 'Open'}
                <ArrowRightIcon class="size-3.5" aria-hidden="true" />
              </a>
            {:else}
              <p class="inline-flex min-h-11 items-center text-sm text-muted-foreground">
                Opens once you join
              </p>
            {/if}
          </div>
        </li>
      {/each}
    </ol>
  </div>
</section>

<section class="px-4 pb-16 sm:px-6 sm:pb-20 lg:px-10" aria-labelledby="real-heading">
  <div class="mx-auto flex w-full max-w-7xl flex-col gap-7">
    <h2 id="real-heading" class="font-display text-[clamp(2rem,4.5vw,3rem)] leading-[0.95]">
      What’s real here, and what isn’t.
    </h2>

    <dl class="grid gap-x-8 gap-y-8 sm:grid-cols-3">
      {#each truths as { title, copy } (title)}
        <div class="flex flex-col gap-2 border-t-2 border-border pt-4">
          <dt class="text-xl font-bold tracking-tight">{title}</dt>
          <dd class="text-small leading-relaxed text-pretty text-muted-foreground">{copy}</dd>
        </div>
      {/each}
    </dl>

    <div
      class="flex flex-col items-start gap-3 border-t-2 border-border pt-7 sm:flex-row sm:items-center sm:justify-between"
    >
      <p class="font-bold text-pretty">Run a restaurant yourself?</p>
      <p class="text-small text-pretty text-muted-foreground">
        Leave your details at the end of the walkthrough, or
        <a class="font-medium text-foreground underline underline-offset-4" href="/contact">
          write to the people who run {brand.name}
        </a>.
      </p>
    </div>
  </div>
</section>

<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import Pass from '$lib/components/demo/pass.svelte';
  import StepCard from '$lib/components/demo/step-card.svelte';
  import { DEMO_STEPS } from '$lib/components/demo/steps';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import ChartColumnIcon from '@lucide/svelte/icons/chart-column';
  import MousePointerClickIcon from '@lucide/svelte/icons/mouse-pointer-click';
  import QrCodeIcon from '@lucide/svelte/icons/qr-code';
  import SmartphoneIcon from '@lucide/svelte/icons/smartphone';
  import { offerPath } from '$lib/guest-links';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  // Only the offer's existence and its use are recorded, so four beats
  // collapse onto three positions; `used` settles the first three and the
  // fourth never settles, since nothing marks the dashboard as read.
  let done = $derived(data.progress === 'used' ? 3 : data.progress === 'offer' ? 1 : 0);

  let states = $derived.by((): ('done' | 'current' | 'ready' | 'locked')[] => {
    if (data.progress === 'used') return ['done', 'done', 'done', 'current'];
    // The link is already live after signup: the confirmation page hands it over.
    if (data.progress === 'offer') return ['done', 'current', 'ready', 'locked'];
    return ['current', 'locked', 'locked', 'locked'];
  });

  let hrefs = $derived([
    `/${data.demoSlug}/vip`,
    data.offerToken ? '/demo/messages' : null,
    data.offerToken ? offerPath(data.offerToken) : null,
    data.progress === 'used' ? '/demo/dashboard' : null
  ]);

  const ctas = ['Start as the guest', 'Open your message', 'Pick your gift', 'See the dashboard'];

  let unlocks = $derived([
    '',
    'Sign up first. The message is yours',
    'Sign up first. The link is yours',
    data.progress === 'none' ? 'Sign up first' : 'Pick your gift first'
  ]);

  // The pass repeats whichever card is `current`; below `lg` it hides it.
  let primary = $derived({
    href: hrefs[done] ?? `/${data.demoSlug}/vip`,
    label: ctas[done]
  });

  // In `DEMO_STEPS` order; that module imports no component.
  const STEP_ICONS = [QrCodeIcon, SmartphoneIcon, MousePointerClickIcon, ChartColumnIcon];

  let truths = $derived([
    {
      title: 'The messages are real',
      copy: "The welcome text and the welcome email go out through the same code a paying restaurant's do, to the number and the address you type in."
    },
    {
      title: 'The restaurant is not',
      copy: 'Trattoria Sole is invented, so its ordering site is a stand-in page and its dashboard sits on generated sample numbers rather than earned ones.'
    },
    {
      title: 'Your details do not stay',
      copy: `Everything a demo visitor enters is deleted automatically after ${data.retentionDays} days, and counts towards nothing we report.`
    }
  ]);
</script>

<Seo
  title="Live demo"
  description="Play guest and owner: the full CustomersFly loop for a fictional restaurant, in about three minutes."
/>

<section
  class="mx-auto grid w-full max-w-6xl gap-10 px-6 py-12 sm:py-16 lg:grid-cols-[1.2fr_1fr] lg:items-start lg:gap-14"
>
  <div class="flex flex-col gap-6">
    <h1 class="font-display text-[clamp(2.75rem,7vw,5.5rem)] leading-[0.9] text-balance">
      Be the guest. Then be the owner.
    </h1>

    <p class="max-w-[44ch] text-lg leading-relaxed text-pretty text-muted-foreground">
      {#if data.name}
        Welcome back, {data.name}. Pick up where you left off. The loop runs from the code on the
        table to the number on the owner's dashboard.
      {:else}
        Walk one guest through the whole loop, from the code on the table to the number on the
        owner's dashboard. No account, no call, and nothing to install.
      {/if}
    </p>
    <p class="text-sm text-muted-foreground">
      The restaurant is fictional; the system running it is the real one.
    </p>
  </div>

  <Pass name={data.name} {done} {primary} retentionDays={data.retentionDays} />
</section>

<section class="mx-auto w-full max-w-6xl px-6 pb-12 sm:pb-16">
  <div class="mb-5 flex flex-wrap items-baseline gap-x-5 gap-y-1">
    <h2 class="font-display text-3xl">Act one: you are the guest</h2>
    <p class="text-sm text-muted-foreground">then act two: you are the owner</p>
  </div>

  <!-- `items-start`: only the card being acted on carries its copy, so an
       equal-height row would leave the settled ones hollow. -->
  <ol class="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-4">
    {#each DEMO_STEPS as step, i (step.label)}
      {@const n = i + 1}
      <li>
        <StepCard
          {step}
          {n}
          icon={STEP_ICONS[i]}
          state={states[i]}
          href={hrefs[i]}
          cta={ctas[i]}
          unlocks={unlocks[i]}
        />
      </li>
    {/each}
  </ol>

  {#if data.progress === 'none'}
    <p class="mt-5 text-sm text-muted-foreground">
      Not ready to hand over an address?
      <a
        href="/demo/messages"
        class="font-medium text-primary-ink underline underline-offset-4 hover:no-underline"
      >
        Read the messages first
      </a>
    </p>
  {/if}
</section>

<section class="mx-auto w-full max-w-6xl px-6 pb-14 sm:pb-20">
  <h2 class="mb-6 font-display text-3xl text-balance">What's real here, and what isn't</h2>

  <dl class="grid gap-x-6 gap-y-8 sm:grid-cols-3">
    {#each truths as { title, copy } (title)}
      <div class="flex flex-col gap-2 border-t-2 border-border pt-4">
        <dt class="text-xl font-bold tracking-tight">{title}</dt>
        <dd class="text-[13px] leading-relaxed text-pretty text-muted-foreground">{copy}</dd>
      </div>
    {/each}
  </dl>

  <div class="mt-12 flex flex-wrap items-center gap-x-5 gap-y-3 border-t-2 border-border pt-8">
    <p class="text-sm text-muted-foreground">Run a restaurant yourself?</p>
    <a
      href="/#how-it-works"
      class="group inline-flex items-center gap-2 text-sm font-bold text-foreground"
    >
      See how the loop works for yours
      <ArrowRightIcon class="size-4 transition-transform group-hover:translate-x-0.5" />
    </a>
  </div>
</section>

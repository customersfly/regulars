<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import Pass from '$lib/components/demo/pass.svelte';
  import StepCard from '$lib/components/demo/step-card.svelte';
  import { DEMO_STEPS } from '$lib/components/demo/steps';
  import { reveal } from '$lib/actions/reveal';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import ChartColumnIcon from '@lucide/svelte/icons/chart-column';
  import MailOpenIcon from '@lucide/svelte/icons/mail-open';
  import MousePointerClickIcon from '@lucide/svelte/icons/mouse-pointer-click';
  import QrCodeIcon from '@lucide/svelte/icons/qr-code';
  import SmartphoneIcon from '@lucide/svelte/icons/smartphone';
  import SendIcon from '@lucide/svelte/icons/send';
  import StoreIcon from '@lucide/svelte/icons/store';
  import Trash2Icon from '@lucide/svelte/icons/trash-2';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  /**
   * How far the visitor has actually got, from the one signal there is.
   *
   * Only two things are recorded — the offer exists, and its link has been
   * tapped — so the walkthrough's four beats collapse onto three positions.
   * Reading the message is not recorded anywhere, but a visitor who has used
   * the link has necessarily been past it, which is why `clicked` settles the
   * first three steps at once. The fourth can never settle: nothing marks the
   * dashboard as read, and inventing a mark for it would be inventing progress.
   */
  let done = $derived(data.progress === 'clicked' ? 3 : data.progress === 'offer' ? 1 : 0);

  let states = $derived.by((): ('done' | 'current' | 'ready' | 'locked')[] => {
    if (data.progress === 'clicked') return ['done', 'done', 'done', 'current'];
    // Signed up: the message is next, and the link inside it is already live —
    // the confirmation page hands it over directly, so pretending it is shut
    // would be a claim the visitor can disprove.
    if (data.progress === 'offer') return ['done', 'current', 'ready', 'locked'];
    return ['current', 'locked', 'locked', 'locked'];
  });

  let hrefs = $derived([
    `/${data.demoSlug}/vip`,
    data.offerToken ? '/demo/messages' : null,
    data.offerToken ? `/go/${data.offerToken}` : null,
    data.progress === 'clicked' ? '/demo/dashboard' : null
  ]);

  const ctas = [
    'Start as the guest',
    'Open your message',
    'Use your ordering link',
    'See the dashboard'
  ];

  let unlocks = $derived([
    '',
    'Sign up first — the message is yours',
    'Sign up first — the link is yours',
    data.progress === 'none' ? 'Sign up first' : 'Use your ordering link first'
  ]);

  // The pass repeats whichever card is `current`, on purpose: it is the one
  // control above the fold, and the one a returning visitor comes back for.
  let primary = $derived({
    href: hrefs[done] ?? `/${data.demoSlug}/vip`,
    label: ctas[done]
  });

  const ACTS = ['guest', 'owner'] as const;

  // In `DEMO_STEPS` order. Here rather than in that module because it is data
  // and this is the only surface that draws an icon for a step.
  const STEP_ICONS = [QrCodeIcon, SmartphoneIcon, MousePointerClickIcon, ChartColumnIcon];

  let truths = $derived([
    {
      icon: SendIcon,
      title: 'The messages are real',
      copy: "The welcome text and the welcome email go out through the same code a paying restaurant's do, to the number and the address you type in."
    },
    {
      icon: StoreIcon,
      title: 'The restaurant is not',
      copy: 'Trattoria Sole is invented, so its ordering site is a stand-in page and its dashboard sits on generated sample numbers rather than earned ones.'
    },
    {
      icon: Trash2Icon,
      title: 'Your details do not stay',
      copy: `Everything a demo visitor enters is deleted automatically after ${data.retentionDays} days, and counts towards nothing we report.`
    }
  ]);
</script>

<Seo
  title="Live demo"
  description="Play guest and owner — the full CustomersFly loop for a fictional restaurant, in about three minutes."
/>

<section class="grain relative overflow-hidden border-b">
  <div class="pointer-events-none absolute inset-0" aria-hidden="true">
    <div class="absolute -top-40 -right-32 size-128 rounded-full bg-primary/10 blur-3xl"></div>
    <div
      class="absolute -bottom-32 -left-40 size-112 rounded-full bg-accent/50 blur-3xl dark:bg-accent/20"
    ></div>
    <div
      class="absolute inset-0 bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] mask-[radial-gradient(ellipse_75%_65%_at_45%_40%,black,transparent)] bg-size-[28px_28px] opacity-50"
    ></div>
  </div>

  <div
    class="relative mx-auto grid w-full max-w-6xl gap-10 px-6 py-14 sm:py-20 lg:grid-cols-[1.1fr_0.9fr] lg:items-center lg:gap-16"
  >
    <div class="flex flex-col items-start gap-6">
      <p
        use:reveal
        class="inline-flex items-center gap-2.5 rounded-full bg-secondary py-1.5 pr-4 pl-3 text-[0.8rem] font-medium text-secondary-foreground"
      >
        <span class="relative flex size-2" aria-hidden="true">
          <span
            class="absolute inline-flex size-full animate-ping rounded-full bg-primary-ink opacity-60"
          ></span>
          <span class="relative inline-flex size-2 rounded-full bg-primary-ink"></span>
        </span>
        Fictional restaurant, real system
      </p>

      <h1
        use:reveal={60}
        class="font-display text-[clamp(2.6rem,6.5vw,4.2rem)] leading-[1] font-semibold tracking-tight text-balance"
      >
        Be the guest.<br />Then be the
        <span class="relative inline-block whitespace-nowrap">
          <em class="text-primary-ink italic">owner</em>
          <!-- Drawn on once, the way the landing hero's is. `--draw-length` and
               the dash array are the same number: the path's own length. -->
          <svg
            class="absolute -bottom-1 left-0 w-full sm:-bottom-2"
            height="13"
            viewBox="0 0 180 13"
            fill="none"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              class="animate-draw text-primary"
              style="--draw-length: 190; stroke-dasharray: 190"
              d="M3 8.6C36 3.2 82 2.2 118 4.9C142 6.7 160 9 177 4.6"
              stroke="currentColor"
              stroke-width="5"
              stroke-linecap="round"
            />
          </svg>
        </span>
      </h1>

      <p
        use:reveal={120}
        class="max-w-lg text-lg leading-relaxed text-pretty text-muted-foreground"
      >
        {#if data.name}
          Welcome back, {data.name}. Pick up where you left off — the loop runs from the code on the
          table to the number on the owner's dashboard.
        {:else}
          Walk one guest through the whole loop, from the code on the table to the number on the
          owner's dashboard. No account, no call, and nothing to install.
        {/if}
      </p>
    </div>

    <div use:reveal={180} class="lg:pl-4">
      <Pass name={data.name} {done} {primary} retentionDays={data.retentionDays} />
    </div>
  </div>
</section>

<section class="mx-auto w-full max-w-3xl px-4 py-14 sm:py-20">
  <!-- Two acts rather than four equal rows: the demo is one visitor playing two
       people, and the old list said "still the guest" three times over instead
       of saying it once. -->
  {#each ACTS as act (act)}
    {@const from = act === 'guest' ? 0 : 3}
    <div class={act === 'owner' ? 'mt-12' : ''}>
      <div use:reveal class="mb-5 flex items-center gap-4">
        <p class="text-xs font-semibold tracking-[0.22em] text-primary-ink uppercase">
          {act === 'guest' ? 'Act one — you are the guest' : 'Act two — you are the owner'}
        </p>
        <span class="h-px flex-1 bg-border" aria-hidden="true"></span>
      </div>

      <ol class="flex flex-col gap-3">
        {#each DEMO_STEPS.filter((s) => s.act === act) as step, i (step.label)}
          {@const n = from + i + 1}
          <li use:reveal={i * 70}>
            <StepCard
              {step}
              {n}
              icon={STEP_ICONS[n - 1]}
              state={states[n - 1]}
              href={hrefs[n - 1]}
              cta={ctas[n - 1]}
              unlocks={unlocks[n - 1]}
              connected={n < DEMO_STEPS.length}
            />
          </li>
        {/each}
      </ol>
    </div>
  {/each}

  {#if data.progress === 'none'}
    <p use:reveal class="mt-8 text-center text-sm text-muted-foreground">
      Not ready to hand over an address?
      <a
        href="/demo/messages"
        class="inline-flex items-center gap-1.5 font-medium text-foreground underline-offset-4 hover:underline"
      >
        <MailOpenIcon class="size-4" />
        Read the messages first
      </a>
    </p>
  {/if}
</section>

<section class="border-t bg-card/60 py-14 sm:py-20">
  <!-- Same column as the steps above it: two content blocks on one page with
       two different left edges reads as two pages. -->
  <div class="mx-auto w-full max-w-3xl px-4">
    <h2
      use:reveal
      class="font-display text-2xl font-semibold tracking-tight text-balance sm:text-3xl"
    >
      What's real here, and what isn't
    </h2>
    <div class="mt-8 grid gap-6 sm:grid-cols-3">
      {#each truths as { icon: Icon, title, copy }, i (title)}
        <div use:reveal={i * 80} class="flex flex-col gap-2.5">
          <span
            class="flex size-9 items-center justify-center rounded-xl bg-primary/15 text-primary-ink"
          >
            <Icon class="size-4.5" />
          </span>
          <p class="font-semibold">{title}</p>
          <p class="text-sm leading-relaxed text-pretty text-muted-foreground">{copy}</p>
        </div>
      {/each}
    </div>

    <div use:reveal class="mt-12 flex flex-wrap items-center gap-x-5 gap-y-3 border-t pt-8">
      <p class="text-sm text-muted-foreground">Run a restaurant yourself?</p>
      <a
        href="/#how-it-works"
        class="group inline-flex items-center gap-2 text-sm font-semibold text-foreground"
      >
        See how the loop works for yours
        <ArrowRightIcon class="size-4 transition-transform group-hover:translate-x-0.5" />
      </a>
    </div>
  </div>
</section>

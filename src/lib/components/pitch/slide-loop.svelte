<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import QrCodeIcon from '@lucide/svelte/icons/qr-code';
  import MailOpenIcon from '@lucide/svelte/icons/mail-open';
  import ScanLineIcon from '@lucide/svelte/icons/scan-line';
  import StarIcon from '@lucide/svelte/icons/star';

  const steps = [
    {
      icon: QrCodeIcon,
      title: 'Scan & join',
      copy: 'A guest scans the code on the window, the box or the table and joins your VIP club in twenty seconds — name, email, birthday.'
    },
    {
      icon: MailOpenIcon,
      title: 'Welcome offer',
      copy: 'A welcome gift lands in their inbox and texts instantly, with a friendly reminder four days later if the link goes unused.'
    },
    {
      icon: ScanLineIcon,
      title: 'Tap & order',
      copy: 'They tap their own ordering link and land on your ordering site, promo code ready for checkout — and the click is counted, so you see exactly who came back.'
    },
    {
      icon: StarIcon,
      title: 'Review & repeat',
      copy: 'A day after they order, a Google-review request. Then birthdays, win-backs, and slow-night offers keep the loop compounding.'
    }
  ];
</script>

<div class="mx-auto w-full max-w-6xl px-6 py-16">
  <div class="max-w-2xl">
    <p use:reveal class="text-sm font-semibold tracking-[0.2em] text-primary-ink uppercase">
      How it works
    </p>
    <h2
      use:reveal={80}
      class="mt-4 font-display text-[clamp(2.2rem,5.5vw,3.8rem)] leading-[1.06] font-semibold tracking-tight text-balance"
    >
      One loop, four moments.
    </h2>
    <p use:reveal={160} class="mt-6 text-lg leading-relaxed text-pretty text-muted-foreground">
      From the code on the window to the review on Google — a single continuous loop, set up and
      run for you.
    </p>
  </div>

  <div class="relative mt-12">
    <!-- connecting line (desktop) -->
    <div
      class="absolute top-[3.4rem] right-[12%] left-[12%] hidden border-t-2 border-dashed border-border lg:block"
      aria-hidden="true"
    ></div>

    <ol class="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
      {#each steps as { icon: Icon, title, copy }, i (title)}
        <li
          use:reveal={240 + i * 100}
          class="relative flex flex-col rounded-3xl border bg-card p-6"
        >
          <div class="flex items-center justify-between">
            <div
              class="flex size-12 items-center justify-center rounded-2xl bg-primary/15 text-primary-ink"
            >
              <Icon class="size-5" />
            </div>
            <span class="font-display text-4xl font-semibold text-border">{`0${i + 1}`}</span>
          </div>
          <h3 class="mt-6 text-lg font-semibold tracking-tight">{title}</h3>
          <p class="mt-2 text-sm leading-relaxed text-muted-foreground">{copy}</p>
        </li>
      {/each}
    </ol>
  </div>
</div>

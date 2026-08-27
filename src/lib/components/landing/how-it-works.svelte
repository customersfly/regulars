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
      copy: 'A guest scans the QR on the table and joins your VIP club in twenty seconds — name, email, birthday.'
    },
    {
      icon: MailOpenIcon,
      title: 'Welcome offer',
      copy: 'A welcome gift lands in their inbox and texts instantly — a free dessert, appetizer, or drink. Your call.'
    },
    {
      icon: ScanLineIcon,
      title: 'Tap & order',
      copy: 'They tap their own ordering link, the click is counted, and they land on your ordering site — promo code ready for checkout.'
    },
    {
      icon: StarIcon,
      title: 'Review & repeat',
      copy: 'A day after they order, a Google-review request. Then birthdays, win-backs, and slow-night offers keep the loop compounding.'
    }
  ];
</script>

<section id="how-it-works" class="relative scroll-mt-24 border-t bg-card/50 py-24 sm:py-32">
  <div class="mx-auto w-full max-w-6xl px-6">
    <div class="max-w-2xl">
      <p use:reveal class="text-sm font-semibold tracking-[0.2em] text-primary-ink uppercase">
        How it works
      </p>
      <h2
        use:reveal={80}
        class="mt-4 font-display text-[clamp(2.2rem,5vw,3.6rem)] leading-[1.06] font-semibold tracking-tight text-balance"
      >
        One loop, four moments.
      </h2>
      <p use:reveal={160} class="mt-6 text-lg leading-relaxed text-pretty text-muted-foreground">
        From the QR code on the table to the review on Google — a single continuous loop, set up and
        run for you.
      </p>
    </div>

    <div class="relative mt-16">
      <!-- connecting line (desktop) -->
      <div
        class="absolute top-[3.4rem] right-[12%] left-[12%] hidden border-t-2 border-dashed border-border lg:block"
        aria-hidden="true"
      ></div>

      <ol class="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {#each steps as { icon: Icon, title, copy }, i (title)}
          <li
            use:reveal={i * 100}
            class="group relative flex flex-col rounded-3xl border bg-background p-6 transition-all duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-foreground/5"
          >
            <div class="flex items-center justify-between">
              <div
                class="flex size-12 items-center justify-center rounded-2xl bg-primary/15 text-primary-ink transition-colors duration-300 group-hover:bg-primary group-hover:text-primary-foreground"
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
</section>

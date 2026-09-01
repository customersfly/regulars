<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import QrCodeIcon from '@lucide/svelte/icons/qr-code';
  import MailOpenIcon from '@lucide/svelte/icons/mail-open';
  import BellRingIcon from '@lucide/svelte/icons/bell-ring';
  import ScanLineIcon from '@lucide/svelte/icons/scan-line';
  import StarIcon from '@lucide/svelte/icons/star';

  /**
   * The loop, with the real clock on it.
   *
   * The timings are the ones the schedules actually use: the welcome goes out at
   * signup (it is on no cron), the reminder selects offers issued four days ago
   * whose link is still untouched, and the review request follows the *click*
   * rather than the offer — one to three days after it, so the ask lands after
   * the food rather than while the cart is still open. `detail` is the piece of
   * the system each step really is, which is the difference between describing
   * a loop and showing one.
   */
  const steps = [
    {
      icon: QrCodeIcon,
      when: 'Minute one',
      title: 'They scan, they join',
      copy: 'A guest scans the code on the table and lands on your own signup page. Name, email, phone; birthday if they feel like it. One consent box covers both channels.',
      detail: 'customersfly.com/your-restaurant/vip'
    },
    {
      icon: MailOpenIcon,
      when: 'Minute one',
      title: 'The offer goes out',
      copy: 'Email and text at the same moment, carrying the offer, its tracked ordering link, and the promo code if it has one. Nothing is queued and nothing waits for a job to run.',
      detail: 'email + text · sent at signup'
    },
    {
      icon: BellRingIcon,
      when: 'Day four',
      title: 'One nudge, and only one',
      copy: 'If the link is still untouched four days later, they get a single reminder. It goes by email unless you turn texts on for it — that switch starts off, because texts cost money.',
      detail: 'only while the link is unclicked'
    },
    {
      icon: ScanLineIcon,
      when: 'Whenever they tap',
      title: 'They order, on your site',
      copy: 'The link records the tap and redirects them straight to your own online-ordering site, code in hand. Your POS honours the code. We never see the order — and never take a cut of it.',
      detail: '/go/{token} → your ordering site'
    },
    {
      icon: StarIcon,
      when: 'One to three days later',
      title: 'Then the ask',
      copy: 'A Google review request, timed off the tap rather than off the offer — the closest thing we have to "they ate", and late enough that the meal has happened.',
      detail: 'straight to your Google review link'
    }
  ];
</script>

<section id="how-it-works" class="relative scroll-mt-24 border-t bg-card/60 py-24 sm:py-32">
  <div class="mx-auto grid w-full max-w-6xl gap-14 px-6 lg:grid-cols-[0.85fr_1.15fr] lg:gap-20">
    <!-- The heading holds still while the loop scrolls past it, which is the
         layout saying "these five are one thing". -->
    <div class="lg:sticky lg:top-28 lg:self-start">
      <p use:reveal class="text-sm font-semibold tracking-[0.2em] text-primary-ink uppercase">
        How it works
      </p>
      <h2
        use:reveal={80}
        class="mt-4 font-display text-[clamp(2.2rem,5vw,3.6rem)] leading-[1.06] font-semibold tracking-tight text-balance"
      >
        One loop,<br />five moments.
      </h2>
      <p use:reveal={160} class="mt-6 text-lg leading-relaxed text-pretty text-muted-foreground">
        From the code on the table to the review on Google. Every step below is a thing the system
        does on its own — the only human in it is the guest.
      </p>
      <p
        use:reveal={240}
        class="mt-8 rounded-2xl border border-dashed border-primary-ink/30 bg-primary/8 p-5 text-sm leading-relaxed text-pretty"
      >
        <span class="font-semibold">And offers never expire.</span>
        There is no "valid until", nothing to explain at handover, and nothing that retires a link sitting
        in somebody's inbox two years from now.
      </p>
    </div>

    <ol class="relative flex flex-col">
      {#each steps as { icon: Icon, when, title, copy, detail }, i (title)}
        <li use:reveal={i * 80} class="group relative flex gap-5 pb-10 last:pb-0 sm:gap-6">
          <!-- One connector per step, skipped on the last, so the rule can only
               ever run between two dots rather than off the end of the list. -->
          {#if i < steps.length - 1}
            <div
              class="absolute top-9 bottom-0 left-4 w-px -translate-x-1/2 bg-border"
              aria-hidden="true"
            ></div>
          {/if}
          <span
            class="relative z-10 mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm shadow-primary/30 transition-transform duration-300 group-hover:scale-110"
          >
            <Icon class="size-4" />
          </span>

          <div class="min-w-0 flex-1 pb-1">
            <p class="text-[0.7rem] font-semibold tracking-[0.18em] text-primary-ink uppercase">
              {when}
            </p>
            <h3 class="mt-1.5 font-display text-2xl font-semibold tracking-tight sm:text-[1.75rem]">
              {title}
            </h3>
            <p class="mt-2.5 leading-relaxed text-pretty text-muted-foreground">{copy}</p>
            <p
              class="mt-3 inline-block rounded-lg bg-muted px-2.5 py-1 font-mono text-[0.7rem] text-muted-foreground"
            >
              {detail}
            </p>
          </div>

          <span
            class="hidden self-start font-display text-5xl leading-none font-semibold text-border transition-colors duration-300 group-hover:text-primary-ink/30 sm:block"
            aria-hidden="true"
          >
            {`0${i + 1}`}
          </span>
        </li>
      {/each}

      <li
        class="mt-2 border-t pt-8 pl-13 text-sm leading-relaxed text-pretty text-muted-foreground"
      >
        After that, the birthday automation and any one-time campaigns you send keep the loop
        turning — the same offers, the same tracked links, the same numbers underneath.
      </li>
    </ol>
  </div>
</section>

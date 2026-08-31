<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import SlideShell from './slide-shell.svelte';
  import type { SlideProps } from './slides';
  import QrCodeIcon from '@lucide/svelte/icons/qr-code';
  import MailOpenIcon from '@lucide/svelte/icons/mail-open';
  import ScanLineIcon from '@lucide/svelte/icons/scan-line';
  import StarIcon from '@lucide/svelte/icons/star';

  /**
   * The timings and the channels here are the handbook's
   * (`src/lib/components/admin/handbook/how-it-works.svelte`), not a
   * paraphrase: the welcome goes out at signup on both channels, the reminder
   * four days later and by email unless the owner turns texts on, and the
   * review request one to three days after the guest's *first click* — not
   * after an order, which is a thing this product never sees.
   */
  const steps = [
    {
      icon: QrCodeIcon,
      when: 'Right away',
      title: 'Scan & join',
      copy: 'A guest scans the code on the window, the box or the table and joins your VIP club in twenty seconds — name, email, phone, birthday if they want to give it.'
    },
    {
      icon: MailOpenIcon,
      when: 'The same minute',
      title: 'Welcome offer',
      copy: 'The gift goes out by email and by text at once: the offer, your promo code, and their own ordering link. There is no offer page to visit — the message is the offer.'
    },
    {
      icon: ScanLineIcon,
      when: 'Day 4, if it is still unused',
      title: 'One reminder',
      copy: 'A single nudge by email to guests whose link has not been tapped. The offer itself never expires, so nobody is chased twice.'
    },
    {
      icon: StarIcon,
      when: '1–3 days after the first tap',
      title: 'Review & repeat',
      copy: 'The tap on their link is the closest thing to "they ordered", so the Google review request follows it — a day later, once the food has happened. Then birthdays and one-time campaigns keep the loop going.'
    }
  ];

  let { index = 0 }: SlideProps = $props();
</script>

<SlideShell eyebrow="How it works" {index}>
  {#snippet title()}
    One loop, four moments.
  {/snippet}
  {#snippet lede()}
    From the code on the window to the review on Google — a single continuous loop, set up and run
    for you.
  {/snippet}

  <div class="relative">
    <ol class="grid gap-5 sm:grid-cols-2 lg:grid-cols-4 lg:gap-4">
      {#each steps as { icon: Icon, when, title, copy }, i (title)}
        <li
          use:reveal={240 + i * 100}
          class={[
            'relative flex flex-col rounded-3xl border bg-card p-6',
            // A slight stagger on the wide layout, so four equal cards read as
            // a sequence rather than a menu.
            i % 2 === 1 && 'lg:mt-10'
          ]}
        >
          <div class="flex items-center justify-between">
            <div
              class="flex size-12 items-center justify-center rounded-2xl bg-primary/15 text-primary-ink"
            >
              <Icon class="size-5" />
            </div>
            <span class="font-display text-[2.75rem] leading-none font-semibold text-border">
              {`0${i + 1}`}
            </span>
          </div>
          <p class="mt-6 text-xs font-semibold tracking-[0.12em] text-primary-ink uppercase">
            {when}
          </p>
          <h3 class="mt-1.5 font-display text-xl font-semibold tracking-tight">{title}</h3>
          <p class="mt-2 text-sm leading-relaxed text-muted-foreground">{copy}</p>
        </li>
      {/each}
    </ol>
  </div>
</SlideShell>

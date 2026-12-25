<script lang="ts">
  import { reveal } from '#lib/attachments/reveal.js';
  import SlideShell from './slide-shell.svelte';
  import QrCodeIcon from '@lucide/svelte/icons/qr-code';
  import MailOpenIcon from '@lucide/svelte/icons/mail-open';
  import ScanLineIcon from '@lucide/svelte/icons/scan-line';
  import StarIcon from '@lucide/svelte/icons/star';

  let { index }: { index: number } = $props();

  /**
   * The stage timings, not a paraphrase: the welcome at signup on both channels, the reminder
   * 4 to 7 days after issue by email, the review request 1 to 3 days after the guest first
   * uses the gift (never after an order, which this product never sees). The follow-ups run
   * on the hourly schedule, which ships off: the operator switches it on before pitching this.
   */
  const steps = [
    {
      icon: QrCodeIcon,
      when: 'Right away',
      title: 'Scan and join',
      copy: 'A guest scans the code on the window, the box or the table and joins your VIP club in twenty seconds: name, email, phone, birthday if they want to give it.',
    },
    {
      icon: MailOpenIcon,
      when: 'The same minute',
      title: 'Welcome offer',
      copy: 'The gift goes out by email and by text at once: the offer, your promo code, and their own link. The message is the offer.',
    },
    {
      icon: ScanLineIcon,
      when: 'From day 4, if it is still unused',
      title: 'One reminder',
      copy: 'A single nudge by email to guests who have not used their gift. The offer itself never expires, so nobody is chased twice.',
    },
    {
      icon: StarIcon,
      when: '1 to 3 days after first use',
      title: 'Review and repeat',
      copy: 'Using the gift is the closest thing to "they ordered", so the Google review request follows once the food has happened. Then birthdays and one-time campaigns keep the loop going.',
    },
  ];
</script>

<SlideShell eyebrow="How it works" {index}>
  {#snippet title()}
    One loop, four moments.
  {/snippet}
  {#snippet lede()}
    From the code on the window to the review on Google: a single continuous loop, set up and run
    for you.
  {/snippet}

  <ol class="grid gap-5 sm:grid-cols-2 lg:grid-cols-4 lg:gap-4">
    {#each steps as { icon: Icon, when, title, copy }, i (title)}
      <li
        {@attach reveal(240 + i * 100)}
        class="relative flex flex-col rounded-3xl bg-card p-6 shadow-hard"
      >
        <div class="flex items-center justify-between">
          <div class="flex size-12 items-center justify-center rounded-xl bg-foreground text-card">
            <Icon class="size-5" />
          </div>
          <!-- A mark on the card, drawn as generated content: the <ol> already says the order. -->
          <span
            class="font-display text-[2.75rem] leading-none text-foreground/15 before:content-[attr(data-n)]"
            data-n="0{i + 1}"
            aria-hidden="true"
          ></span>
        </div>
        <p class="mt-6 text-sm font-bold">{when}</p>
        <h3 class="mt-1.5 text-xl font-bold">{title}</h3>
        <p class="mt-2 text-sm leading-normal text-muted-foreground">{copy}</p>
      </li>
    {/each}
  </ol>
</SlideShell>

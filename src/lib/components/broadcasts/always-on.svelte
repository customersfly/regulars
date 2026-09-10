<script lang="ts">
  import CakeIcon from '@lucide/svelte/icons/cake';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import MailIcon from '@lucide/svelte/icons/mail';
  import MessageSquareIcon from '@lucide/svelte/icons/message-square';
  import SignpostIcon from '@lucide/svelte/icons/signpost';
  import SparklesIcon from '@lucide/svelte/icons/sparkles';
  import { sendsEmail, sendsSms } from '$lib/sms';

  interface Automation {
    description: string;
    status: string;
    /** `campaign.channels` verbatim — 'email' | 'sms' | 'both'. */
    channels: string;
    issued: number;
    /** How many of those offers had their ordering link clicked. */
    clicked: number;
    /** How many were redeemed in store. */
    redeemed: number;
    /** How many were used through either door, each counted once. */
    used: number;
    /** The rate over the count the restaurant's mode names, null before anything has been issued. */
    rate: number | null;
  }

  // Both optional: a restaurant provisioned before an automation existed has
  // no row for it until the admin form's self-heal runs. Rendering nothing is
  // the honest answer — better than an empty box that saves into the void.
  /** One partner sign, in the same shape a card reads plus what names its page. */
  interface PartnerSign extends Automation {
    /** The URL segment of the sign, and of its own page under this list. */
    key: string;
    /** The partner business's name — the card's title. */
    name: string;
  }

  let {
    welcome,
    birthday,
    /**
     * The restaurant's partner signs, oldest first. Empty for almost every
     * restaurant, which is why nothing here is conditional on a count: a card
     * per sign simply joins the two automations in the same grid.
     */
    partners = [],
    /** Where the campaigns list lives, so each card can link below it. */
    basePath,
    /** The restaurant is paused, so none of these is sending. */
    paused = false,
    /**
     * The restaurant's redemption mode, as the column's string. Decides the
     * caption under the rate: "clicked" is the whole story for an online
     * restaurant and a lie beside a rate that counts redemptions too.
     */
    redemption = 'online'
  }: {
    welcome: Automation | undefined;
    birthday: Automation | undefined;
    partners?: PartnerSign[];
    basePath: string;
    paused?: boolean;
    redemption?: string;
  } = $props();

  // Which count the rate is over, so the caption is the figure's own working.
  let counted = $derived(
    redemption === 'both'
      ? { key: 'used' as const, word: 'used' }
      : redemption === 'in-store'
        ? { key: 'redeemed' as const, word: 'redeemed in store' }
        : { key: 'clicked' as const, word: 'clicked' }
  );

  const num = new Intl.NumberFormat('en-US');
  // Whole percentages, matching the dashboard's click-through tile — a
  // campaign's rate is a figure to compare, not to reconcile.
  const pct = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 0 });

  /**
   * A card states, a page edits. Everything an automation can be changed to —
   * its wording, its channels, whether it runs at all — lives on its own page,
   * next to a preview of what it actually sends. What is left here is what an
   * owner scans for: is it on, does it text, is it working.
   *
   * Each carries its own slot of the chart ramp, the same way the results
   * tiles do, so the pair reads as two named things rather than two copies of
   * one card.
   */
  let cards = $derived(
    [
      welcome
        ? {
            id: 'welcome',
            title: 'Welcome offer',
            when: 'Sent the moment a guest joins',
            icon: SparklesIcon,
            color: 'var(--chart-2)',
            href: `${basePath}/automations/welcome`,
            a: welcome
          }
        : null,
      birthday
        ? {
            id: 'birthday',
            title: 'Birthday offer',
            when: 'Sent on the morning of their birthday',
            icon: CakeIcon,
            color: 'var(--chart-3)',
            href: `${basePath}/automations/birthday`,
            a: birthday
          }
        : null,
      // A sign is always-on in exactly the sense this section means: a guest
      // scans it and the offer goes out with nobody pressing send. So it is a
      // card here rather than a section of its own, drawn by the same markup.
      ...partners.map((p) => ({
        id: `partner:${p.key}`,
        title: p.name,
        when: 'Sent when a guest joins from this sign',
        icon: SignpostIcon,
        color: 'var(--chart-4)',
        href: `${basePath}/partners/${p.key}`,
        a: p
      }))
    ].filter((r) => r !== null)
  );

  /**
   * All three values the column can hold.
   *
   * The first version asked one boolean — "does it text?" — and printed "Email
   * and text" whenever it was true. For `channels: 'sms'`, a state the toggle
   * code handles explicitly, that claimed an email the campaign never sends.
   */
  function channelLabel(channels: string): string {
    if (sendsEmail(channels) && sendsSms(channels)) return 'Email and text';
    return sendsSms(channels) ? 'Text only' : 'Email only';
  }

  /**
   * What the badge says, in the order that matters to a guest.
   *
   * Paused outranks active: `canEmail` and `canSms` both refuse while the
   * restaurant is paused, so "Active" would be a true statement about the
   * campaign row and a false one about anybody's inbox.
   */
  function state(status: string): { label: string; tone: 'live' | 'paused' | 'off' } {
    if (paused && status === 'active') return { label: 'Paused', tone: 'paused' };
    return status === 'active' ? { label: 'Active', tone: 'live' } : { label: 'Off', tone: 'off' };
  }
</script>

<section class="flex flex-col gap-4">
  <div>
    <h2 class="font-display text-xl font-semibold tracking-tight">Always on</h2>
    <p class="mt-1 max-w-prose text-sm leading-relaxed text-muted-foreground">
      Runs by itself, with nobody pressing send. Guests receive these when they do something — not
      when you do.
    </p>
  </div>

  <div class="grid gap-4 sm:grid-cols-2">
    {#each cards as card (card.id)}
      {@const status = state(card.a.status)}
      {@const Icon = card.icon}
      <!-- The link is stretched over the card (`after:absolute after:inset-0`)
           rather than wrapping it: a card-sized <a> reads every badge, count
           and percentage into one paragraph-long accessible name, where this
           keeps the link's name the title alone. -->
      <div
        class="group relative flex flex-col gap-4 rounded-2xl bg-card p-5 ring-1 ring-foreground/10 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-foreground/5 has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring"
      >
        <div class="flex items-start gap-3">
          <span
            class="flex size-11 shrink-0 items-center justify-center rounded-2xl transition-colors"
            style="background-color: color-mix(in oklab, {card.color} 15%, transparent)"
            aria-hidden="true"
          >
            <Icon class="size-5" style="color: {card.color}" />
          </span>

          <div class="min-w-0 flex-1">
            <a
              href={card.href}
              class="font-display text-lg font-semibold tracking-tight outline-none after:absolute after:inset-0"
            >
              {card.title}
            </a>
            <p class="mt-0.5 text-xs text-muted-foreground">{card.when}</p>
          </div>

          <span
            class="flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium {status.tone ===
            'live'
              ? 'bg-primary/20 text-primary-ink'
              : status.tone === 'paused'
                ? 'bg-destructive/10 text-destructive'
                : 'bg-muted text-muted-foreground'}"
          >
            {#if status.tone === 'live'}
              <span class="size-1.5 rounded-full bg-primary-ink"></span>
            {/if}
            {status.label}
          </span>
        </div>

        <p class="line-clamp-2 text-sm leading-relaxed text-muted-foreground">
          {card.a.description}
        </p>

        <!--
          The use rate leads, and the counts explain it. An owner scanning
          this list is asking which automation is worth having, and "61%" is
          that answer where "228 of 439" is the working. "—", not "0%", before
          anything has been sent: no rate is not a bad rate. The caption names
          the door(s) the rate counts, so the working matches the figure.
        -->
        <div class="mt-auto flex flex-col gap-2">
          <div class="flex items-baseline justify-between gap-3">
            <span class="font-display text-2xl font-semibold tracking-tight tabular-nums">
              {card.a.rate === null ? '—' : pct.format(card.a.rate)}
            </span>
            <span class="text-xs text-muted-foreground tabular-nums">
              {num.format(card.a[counted.key])} of {num.format(card.a.issued)}
              {counted.word}
            </span>
          </div>

          <!-- The same two numbers as a shape. `aria-hidden` because they are
               already stated in full on the line above it. -->
          <div class="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <div
              class="h-full rounded-full transition-[width] duration-500"
              style="width: {(card.a.rate ?? 0) * 100}%; background-color: {card.color}"
            ></div>
          </div>
        </div>

        <div
          class="flex items-center justify-between gap-3 border-t pt-3 text-xs text-muted-foreground"
        >
          <span class="flex items-center gap-1.5">
            {#if sendsSms(card.a.channels)}
              <MessageSquareIcon class="size-3.5" />
            {:else}
              <MailIcon class="size-3.5" />
            {/if}
            {channelLabel(card.a.channels)}
          </span>
          <span class="flex items-center gap-0.5 font-medium text-foreground">
            Open
            <ChevronRightIcon class="size-3.5 transition-transform group-hover:translate-x-0.5" />
          </span>
        </div>
      </div>
    {/each}
  </div>
</section>

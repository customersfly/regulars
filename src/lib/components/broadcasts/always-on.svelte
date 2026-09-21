<script lang="ts">
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CakeIcon from '@lucide/svelte/icons/cake';
  import SparklesIcon from '@lucide/svelte/icons/sparkles';
  import UserPlusIcon from '@lucide/svelte/icons/user-plus';
  import { sendsEmail, sendsSms } from '$lib/sms';
  import { CHIP, SECTION_TEXT, SECTION_TITLE } from './lamp';

  interface Automation {
    /** The first offer in the set. */
    description: string;
    /** How many offers a guest of this automation picks from. */
    offerCount: number;
    status: string;
    /** `campaign.channels` verbatim: 'email' | 'sms' | 'both'. */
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

  // All optional: a restaurant provisioned before an automation existed has
  // no row for it until the admin form's self-heal runs.
  let {
    welcome,
    birthday,
    referral = undefined,
    basePath,
    paused = false,
    /** The restaurant's redemption mode, as the column's string; decides the caption under the rate. */
    redemption = 'online'
  }: {
    welcome: Automation | undefined;
    birthday: Automation | undefined;
    referral?: Automation | undefined;
    basePath: string;
    paused?: boolean;
    redemption?: string;
  } = $props();

  // Which count the rate is over.
  let counted = $derived(
    redemption === 'both'
      ? { key: 'used' as const, word: 'used' }
      : redemption === 'in-store'
        ? { key: 'redeemed' as const, word: 'redeemed in store' }
        : { key: 'clicked' as const, word: 'clicked' }
  );

  const num = new Intl.NumberFormat('en-US');
  const pct = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 0 });

  // A card states, a page edits.
  let cards = $derived(
    [
      welcome
        ? {
            type: 'welcome',
            title: 'Welcome offer',
            when: 'Sent the moment a guest joins',
            icon: SparklesIcon,
            a: welcome
          }
        : null,
      birthday
        ? {
            type: 'birthday',
            title: 'Birthday offer',
            when: 'Sent on the morning of their birthday',
            icon: CakeIcon,
            a: birthday
          }
        : null,
      // The figures are the reward's: how many were earned, and how many of those used.
      referral
        ? {
            type: 'referral',
            title: 'Refer a friend',
            when: 'Invite sent an hour after a guest uses their welcome gift',
            icon: UserPlusIcon,
            a: referral
          }
        : null
    ].filter((r) => r !== null)
  );

  function channelLabel(channels: string): string {
    if (sendsEmail(channels) && sendsSms(channels)) return 'Email and text';
    return sendsSms(channels) ? 'Text only' : 'Email only';
  }

  // Paused outranks active: `canEmail` and `canSms` refuse while paused.
  function state(status: string): { label: string; tone: 'live' | 'paused' | 'off' } {
    if (paused && status === 'active') return { label: 'Paused', tone: 'paused' };
    return status === 'active' ? { label: 'Active', tone: 'live' } : { label: 'Off', tone: 'off' };
  }
</script>

<section class="flex flex-col gap-4">
  <div>
    <h2 class={SECTION_TITLE}>Always on</h2>
    <p class="mt-2 {SECTION_TEXT}">
      Runs by itself, with nobody pressing send. Guests receive these when they do something, not
      when you do.
    </p>
  </div>

  <div class="grid gap-4 sm:grid-cols-2">
    {#each cards as card (card.type)}
      {@const status = state(card.a.status)}
      {@const Icon = card.icon}
      <!-- The link is stretched over the card rather than wrapping it, so its accessible name is the title alone. -->
      <div
        class="group relative flex flex-col gap-3.5 rounded-3xl bg-card p-5 ring-0 shadow-hard has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-ring/50"
      >
        <div class="flex items-start gap-3">
          <span
            class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-background text-foreground"
            aria-hidden="true"
          >
            <Icon class="size-5.5" />
          </span>

          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <a
                href="{basePath}/automations/{card.type}"
                class="text-[22px] font-bold tracking-tight outline-none after:absolute after:inset-0"
              >
                {card.title}
              </a>
              <span
                class="{CHIP} shrink-0 whitespace-nowrap {status.tone === 'live'
                  ? 'bg-foreground text-background'
                  : status.tone === 'paused'
                    ? 'bg-destructive/10 text-destructive'
                    : 'bg-background text-muted-foreground'}"
              >
                {#if status.tone === 'live'}
                  <span class="size-[7px] rounded-full bg-primary"></span>
                {/if}
                {status.label}
              </span>
            </div>
            <p class="mt-1 text-[13px] leading-snug text-muted-foreground">{card.when}</p>
          </div>

          <ArrowRightIcon
            class="mt-3 size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </div>

        <p class="line-clamp-2 text-sm leading-snug">
          {card.a.description}{card.a.offerCount > 1 ? ` + ${card.a.offerCount - 1} more` : ''}
        </p>

        <!-- Said in words, not "0%", before anything has been sent. -->
        <div class="mt-auto flex flex-col gap-3.5">
          <div class="flex items-end gap-3">
            {#if card.a.rate === null}
              <span class="text-lg font-bold text-muted-foreground">Nothing sent yet</span>
            {:else}
              <span class="font-display text-4xl">{pct.format(card.a.rate)}</span>
            {/if}
            <span class="text-[13px] text-muted-foreground tabular-nums">
              {num.format(card.a[counted.key])} of {num.format(card.a.issued)}
              {counted.word}
            </span>
          </div>

          <!-- `aria-hidden`: the figure is stated in full on the line above. -->
          <div class="h-2 overflow-hidden rounded-full bg-background" aria-hidden="true">
            <div
              class="h-full rounded-full bg-foreground transition-[width] duration-500"
              style="width: {(card.a.rate ?? 0) * 100}%"
            ></div>
          </div>

          <p class="text-[13px] text-muted-foreground">{channelLabel(card.a.channels)}</p>
        </div>
      </div>
    {/each}
  </div>
</section>

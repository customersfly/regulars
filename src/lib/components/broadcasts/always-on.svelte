<script lang="ts">
  import { formatCount, formatPercent } from '#lib/format.js';
  import { USE_WORDING, type Redemption } from '#lib/redemption.js';
  import { sendsEmail, sendsSms } from '#lib/sms.js';
  import { Badge, type BadgeVariant } from '#lib/components/ui/badge/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import CakeIcon from '@lucide/svelte/icons/cake';
  import SparklesIcon from '@lucide/svelte/icons/sparkles';
  import UserPlusIcon from '@lucide/svelte/icons/user-plus';
  import type { AutomationCard } from '#lib/server/campaign-stats.js';

  let {
    automations,
    basePath,
    paused,
    redemption
  }: {
    /** Only those that can issue; a restaurant missing one is repaired by the admin save. */
    automations: AutomationCard[];
    basePath: string;
    paused: boolean;
    redemption: Redemption;
  } = $props();

  const CARDS = [
    {
      type: 'welcome',
      title: 'Welcome offer',
      when: 'Sent the moment a guest joins',
      icon: SparklesIcon
    },
    {
      type: 'birthday',
      title: 'Birthday offer',
      when: 'Sent on the morning of their birthday',
      icon: CakeIcon
    },
    // The figures are the reward's: how many were earned, and how many of those used.
    {
      type: 'referral',
      title: 'Refer a friend',
      when: 'Invite sent an hour after a guest uses their welcome gift',
      icon: UserPlusIcon
    }
  ] as const;

  let cards = $derived(
    CARDS.flatMap((card) => {
      const a = automations.find((x) => x.type === card.type);
      return a ? [{ ...card, a }] : [];
    })
  );

  // Paused outranks active: nothing is sent while the restaurant is paused.
  function stateOf(status: string): { label: string; tone: BadgeVariant } {
    if (status !== 'active') return { label: 'Off', tone: 'off' };
    return paused ? { label: 'Paused', tone: 'alert' } : { label: 'Active', tone: 'ink' };
  }

  function channelLabel(channels: string): string {
    if (sendsEmail(channels) && sendsSms(channels)) return 'Email and text';
    return sendsSms(channels) ? 'Text only' : 'Email only';
  }
</script>

<section class="flex flex-col gap-4">
  <div>
    <h2 class="font-display text-3xl">Always on</h2>
    <p class="mt-2 max-w-[62ch] text-small leading-relaxed text-muted-foreground">
      Runs by itself, with nobody pressing send. Guests receive these when they do something, not
      when you do.
    </p>
  </div>

  <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
    {#each cards as { type, title, when, icon: Icon, a } (type)}
      {@const status = stateOf(a.status)}
      <!-- The link is stretched over the card, so its accessible name is the title alone.
           The chip keeps one place, top right, however long the title. -->
      <Card.Root class="relative gap-3.5 p-5 focus-ring-within transition-colors hover:bg-muted/40">
        <div class="flex items-center gap-3">
          <span
            class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-background text-foreground"
            aria-hidden="true"
          >
            <Icon class="size-5" />
          </span>

          <Card.Title level={3} class="min-w-0 flex-1">
            <a
              href="{basePath}/automations/{type}"
              class="outline-none after:absolute after:inset-0"
            >
              {title}
            </a>
          </Card.Title>

          <Badge variant={status.tone} lit={status.tone === 'ink'}>{status.label}</Badge>
        </div>

        <!-- The card's width, not the space the chip leaves. -->
        <p class="-mt-1 text-caption leading-snug text-pretty text-muted-foreground">{when}</p>

        <p class="line-clamp-2 text-sm leading-snug">
          {a.description}{a.offerCount > 1 ? ` + ${a.offerCount - 1} more` : ''}
        </p>

        <!-- Said in words, not "0%" or "0 of 0", before anything has been sent. -->
        <div class="mt-auto flex flex-col gap-3.5">
          {#if a.issued === 0}
            <p class="text-lg font-bold text-muted-foreground">Nothing sent yet</p>
          {:else}
            <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              {#if a.rate === null}
                <span class="text-lg font-bold text-muted-foreground">Nothing sent yet</span>
              {:else}
                <span class="font-display text-4xl tabular-nums">{formatPercent(a.rate)}</span>
              {/if}
              <span class="text-caption text-muted-foreground tabular-nums">
                {formatCount(a.used)} of {formatCount(a.issued)}
                {USE_WORDING[redemption].counted}
              </span>
            </div>

            <!-- `aria-hidden`: the figure is stated in full on the line above. -->
            <div class="h-2 overflow-hidden rounded-full bg-background" aria-hidden="true">
              <div
                class="h-full rounded-full bg-foreground transition-[width] duration-500 motion-reduce:transition-none"
                style:width="{(a.rate ?? 0) * 100}%"
              ></div>
            </div>
          {/if}

          <p class="text-caption text-muted-foreground">{channelLabel(a.channels)}</p>
        </div>
      </Card.Root>
    {/each}
  </div>
</section>

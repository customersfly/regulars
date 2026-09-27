<script lang="ts">
  import { formatCount, formatPercent } from '$lib/format';
  import { USE_WORDING, type Redemption } from '$lib/redemption';
  import { sendsEmail, sendsSms } from '$lib/sms';
  import { Badge, type BadgeVariant } from '$lib/components/ui/badge';
  import * as Card from '$lib/components/ui/card';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CakeIcon from '@lucide/svelte/icons/cake';
  import SparklesIcon from '@lucide/svelte/icons/sparkles';
  import UserPlusIcon from '@lucide/svelte/icons/user-plus';
  import type { AutomationCard } from '$lib/server/campaign-stats';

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
    <p class="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-muted-foreground">
      Runs by itself, with nobody pressing send. Guests receive these when they do something, not
      when you do.
    </p>
  </div>

  <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
    {#each cards as { type, title, when, icon: Icon, a } (type)}
      {@const status = stateOf(a.status)}
      <!-- The link is stretched over the card, so its accessible name is the title alone. -->
      <Card.Root
        class="group relative gap-3.5 p-5 has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-ring/50"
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
                href="{basePath}/automations/{type}"
                class="text-[22px] font-bold tracking-tight outline-none after:absolute after:inset-0"
              >
                {title}
              </a>
              <Badge variant={status.tone} lit={status.tone === 'ink'}>{status.label}</Badge>
            </div>
            <p class="mt-1 text-[13px] leading-snug text-muted-foreground">{when}</p>
          </div>

          <ArrowRightIcon
            class="mt-3 size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </div>

        <p class="line-clamp-2 text-sm leading-snug">
          {a.description}{a.offerCount > 1 ? ` + ${a.offerCount - 1} more` : ''}
        </p>

        <!-- Said in words, not "0%", before anything has been sent. -->
        <div class="mt-auto flex flex-col gap-3.5">
          <div class="flex flex-wrap items-end gap-x-3 gap-y-1">
            {#if a.rate === null}
              <span class="text-lg font-bold text-muted-foreground">Nothing sent yet</span>
            {:else}
              <span class="font-display text-4xl">{formatPercent(a.rate)}</span>
            {/if}
            <span class="text-[13px] text-muted-foreground tabular-nums">
              {formatCount(a.used)} of {formatCount(a.issued)}
              {USE_WORDING[redemption].counted}
            </span>
          </div>

          <!-- `aria-hidden`: the figure is stated in full on the line above. -->
          <div class="h-2 overflow-hidden rounded-full bg-background" aria-hidden="true">
            <div
              class="h-full rounded-full bg-foreground transition-[width] duration-500"
              style:width="{(a.rate ?? 0) * 100}%"
            ></div>
          </div>

          <p class="text-[13px] text-muted-foreground">{channelLabel(a.channels)}</p>
        </div>
      </Card.Root>
    {/each}
  </div>
</section>

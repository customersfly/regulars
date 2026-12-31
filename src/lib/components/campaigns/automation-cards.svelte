<script lang="ts" module>
  import CakeIcon from '@lucide/svelte/icons/cake';
  import SparklesIcon from '@lucide/svelte/icons/sparkles';
  import UserPlusIcon from '@lucide/svelte/icons/user-plus';

  /** How each automation introduces itself, here and on its own page. */
  export const AUTOMATION_COPY = {
    welcome: {
      title: 'Welcome offer',
      when: 'Sent the moment a guest joins',
      icon: SparklesIcon,
    },
    birthday: {
      title: 'Birthday offer',
      when: 'Sent on the morning of their birthday',
      icon: CakeIcon,
    },
    referral: {
      title: 'Refer a friend',
      when: 'Invite sent after a guest uses their welcome gift',
      icon: UserPlusIcon,
    },
  } as const;

  export type AutomationType = keyof typeof AUTOMATION_COPY;

  export function channelLabel(channels: string): string {
    if (channels === 'both') return 'Email and text';
    return channels === 'sms' ? 'Text only' : 'Email only';
  }

  /** The automation's chip. Off outranks paused: lifting the pause does not start it. */
  export function automationState(active: boolean, paused: boolean) {
    if (!active) return { label: 'Off', tone: 'off' } as const;
    return paused
      ? ({ label: 'Paused', tone: 'alert' } as const)
      : ({ label: 'Active', tone: 'ink' } as const);
  }
</script>

<script lang="ts">
  import { formatCount, formatPercent } from '#lib/format.js';
  import { USE_WORDING, type Redemption } from '#lib/redemption.js';
  import { Badge } from '#lib/components/ui/badge/index.js';
  import * as Card from '#lib/components/ui/card/index.js';

  interface AutomationCard {
    type: AutomationType;
    active: boolean;
    channels: string;
    /** The live gifts' words, in order. */
    gifts: string[];
    issued: number;
    used: number;
    rate: number | null;
  }

  let {
    automations,
    basePath,
    paused,
    redemption,
  }: { automations: AutomationCard[]; basePath: string; paused: boolean; redemption: Redemption } =
    $props();
</script>

<section class="flex flex-col gap-4" aria-labelledby="always-on">
  <div>
    <h2 id="always-on" class="font-display text-3xl">Always on</h2>
    <p class="mt-2 max-w-[62ch] text-small leading-relaxed text-pretty text-muted-foreground">
      These run by themselves. Guests receive them when they do something, not when you press send.
    </p>
  </div>

  <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
    {#each automations as a (a.type)}
      {const copy = $derived(AUTOMATION_COPY[a.type])}
      {const state = $derived(automationState(a.active, paused))}
      <!-- The link is stretched over the card, so its accessible name is the title alone. -->
      <Card.Root class="relative gap-3.5 p-5 focus-ring-within transition-colors hover:bg-muted/40">
        <div class="flex items-center gap-3">
          <span
            class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-background"
            aria-hidden="true"
          >
            <copy.icon class="size-5" />
          </span>
          <Card.Title level={3} class="min-w-0 flex-1">
            <a
              href="{basePath}/automations/{a.type}"
              class="outline-none after:absolute after:inset-0"
            >
              {copy.title}
            </a>
          </Card.Title>
          <Badge variant={state.tone} lit={state.tone === 'ink'}>{state.label}</Badge>
        </div>

        <p class="-mt-1 text-caption leading-snug text-pretty text-muted-foreground">
          {copy.when}
        </p>

        <p class="line-clamp-2 text-sm leading-snug">
          {a.gifts[0] ?? 'No gift yet'}{a.gifts.length > 1 ? ` + ${a.gifts.length - 1} more` : ''}
        </p>

        <!-- Said in words, not "0%", before anything has gone out. -->
        <div class="mt-auto flex flex-col gap-3.5">
          {#if a.rate === null}
            <p class="text-lg font-bold text-muted-foreground">Nothing sent yet</p>
          {:else}
            <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span class="font-display text-4xl tabular-nums">{formatPercent(a.rate)}</span>
              <span class="text-caption text-muted-foreground tabular-nums">
                {formatCount(a.used)} of {formatCount(a.issued)}
                {USE_WORDING[redemption].counted}
              </span>
            </div>
            <!-- The figure is stated in full on the line above. -->
            <div class="h-2 overflow-hidden rounded-full bg-background" aria-hidden="true">
              <div class="h-full rounded-full bg-foreground" style:width="{a.rate * 100}%"></div>
            </div>
          {/if}
          <p class="text-caption text-muted-foreground">{channelLabel(a.channels)}</p>
        </div>
      </Card.Root>
    {/each}
  </div>
</section>

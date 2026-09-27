<script lang="ts">
  import { formatCount, formatPercent } from '$lib/format';
  import { USE_WORDING, type Redemption } from '$lib/redemption';
  import { sendsEmail, sendsSms } from '$lib/sms';
  import { Badge, type BadgeVariant } from '$lib/components/ui/badge';
  import * as Card from '$lib/components/ui/card';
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
    { type: 'welcome', title: 'Welcome offer', when: 'Sent the moment a guest joins' },
    { type: 'birthday', title: 'Birthday offer', when: 'Sent on the morning of their birthday' },
    // The figures are the reward's.
    {
      type: 'referral',
      title: 'Refer a friend',
      when: 'Invite sent an hour after a guest uses their welcome gift'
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
      Runs by itself. Guests receive these when they do something, not when you do.
    </p>
  </div>

  <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
    {#each cards as { type, title, when, a } (type)}
      {@const status = stateOf(a.status)}
      <!-- The link is stretched over the card, so its accessible name is the title alone. -->
      <Card.Root class="relative has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-ring/50">
        <Card.Header>
          <div class="flex flex-wrap items-center gap-2">
            <Card.Title class="text-xl font-bold">
              <a
                href="{basePath}/automations/{type}"
                class="outline-none after:absolute after:inset-0"
              >
                {title}
              </a>
            </Card.Title>
            <Badge variant={status.tone} size="sm">{status.label}</Badge>
          </div>
          <Card.Description>{when}</Card.Description>
        </Card.Header>

        <Card.Content class="flex flex-1 flex-col gap-3">
          <p class="line-clamp-2 text-sm leading-snug">
            {a.description}{a.offerCount > 1 ? ` + ${a.offerCount - 1} more` : ''}
          </p>
          <p class="mt-auto flex flex-wrap items-baseline gap-x-2.5">
            {#if a.rate === null}
              <span class="font-bold text-muted-foreground">Nothing sent yet</span>
            {:else}
              <span class="font-display text-3xl">{formatPercent(a.rate)}</span>
              <span class="text-[13px] text-muted-foreground tabular-nums">
                {formatCount(a.used)} of {formatCount(a.issued)}
                {USE_WORDING[redemption].counted}
              </span>
            {/if}
          </p>
          <p class="text-[13px] text-muted-foreground">{channelLabel(a.channels)}</p>
        </Card.Content>
      </Card.Root>
    {/each}
  </div>
</section>

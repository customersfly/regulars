<script lang="ts">
  import { Badge } from '$lib/components/ui/badge';
  import * as Card from '$lib/components/ui/card';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import CakeIcon from '@lucide/svelte/icons/cake';
  import SparklesIcon from '@lucide/svelte/icons/sparkles';
  import { sendsEmail, sendsSms } from '$lib/sms';

  interface Automation {
    description: string;
    status: string;
    /** `campaign.channels` verbatim — 'email' | 'sms' | 'both'. */
    channels: string;
    issued: number;
    redeemed: number;
    /** Recorded checks plus the rest priced at the average — see automationStats. */
    estimatedCents: number;
  }

  // Both optional: a restaurant provisioned before an automation existed has
  // no row for it until the admin form's self-heal runs. Rendering nothing is
  // the honest answer — better than an empty box that saves into the void.
  let {
    welcome,
    birthday,
    /** Where the campaigns list lives, so each row can link below it. */
    basePath
  }: {
    welcome: Automation | undefined;
    birthday: Automation | undefined;
    basePath: string;
  } = $props();

  const num = new Intl.NumberFormat('en-US');
  // Whole dollars, matching the dashboard's tiles — a campaign's takings are a
  // figure to compare, not to reconcile, and the cents are noise at this size.
  const money = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0
  });

  // A row states, a page edits. Everything an automation can be changed to —
  // its wording, its channels, whether it runs at all — lives on its own page
  // now, next to a preview of what it actually sends. What is left here is what
  // an owner scans a list for: is it on, does it text, is it working.
  let rows = $derived(
    [
      welcome ? { type: 'welcome', title: 'Welcome offer', icon: SparklesIcon, a: welcome } : null,
      birthday ? { type: 'birthday', title: 'Birthday offer', icon: CakeIcon, a: birthday } : null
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
</script>

<Card.Root>
  <Card.Header>
    <Card.Title class="text-base">Always on</Card.Title>
    <Card.Description>
      Runs by itself, with nobody pressing send. Guests receive these when they do something —
      not when you do.
    </Card.Description>
  </Card.Header>
  <Card.Content class="flex flex-col gap-2">
    {#each rows as row (row.type)}
      {@const active = row.a.status === 'active'}
      <a
        href="{basePath}/automations/{row.type}"
        class="flex items-center gap-3 rounded-lg border p-3 transition-colors hover:bg-muted/50"
      >
        <row.icon class="size-5 shrink-0 text-muted-foreground" />
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <p class="text-sm font-medium">{row.title}</p>
            <Badge variant={active ? 'secondary' : 'outline'} class="rounded-full">
              {active ? 'Active' : 'Off'}
            </Badge>
          </div>
          <p class="mt-0.5 truncate text-sm text-muted-foreground">{row.a.description}</p>
        </div>
        <!--
          Revenue leads, and the redemption count explains it. An owner scanning
          this list is asking which automation is worth having, and "$8,900" is
          that answer where "228 of 439" is the working.

          Which is also why only the working is dropped on a narrow screen. The
          figure itself stays: hiding the answer and keeping the arithmetic
          would be exactly the wrong half.
        -->
        <div class="shrink-0 text-right">
          <p class="text-sm font-medium tabular-nums">
            {money.format(row.a.estimatedCents / 100)}
          </p>
          <p class="hidden text-xs text-muted-foreground tabular-nums sm:block">
            {num.format(row.a.redeemed)} of {num.format(row.a.issued)} redeemed &middot;
            {channelLabel(row.a.channels)}
          </p>
        </div>
        <ChevronRightIcon class="size-4 shrink-0 text-muted-foreground" />
      </a>
    {/each}
  </Card.Content>
</Card.Root>

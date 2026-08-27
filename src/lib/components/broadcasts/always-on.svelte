<script lang="ts">
  import { Badge } from '$lib/components/ui/badge';
  import * as Card from '$lib/components/ui/card';
  import CakeIcon from '@lucide/svelte/icons/cake';
  import SparklesIcon from '@lucide/svelte/icons/sparkles';
  import CampaignRow from './campaign-row.svelte';
  import { sendsEmail, sendsSms } from '$lib/sms';

  interface Automation {
    description: string;
    status: string;
    /** `campaign.channels` verbatim — 'email' | 'sms' | 'both'. */
    channels: string;
    issued: number;
    /** How many of those offers had their ordering link clicked. */
    clicked: number;
    /** `clicked / issued`, null before anything has been issued. */
    rate: number | null;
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
  // Whole percentages, matching the dashboard's click-through tile — a
  // campaign's rate is a figure to compare, not to reconcile.
  const pct = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 0 });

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
      <CampaignRow
        href="{basePath}/automations/{row.type}"
        icon={row.icon}
        title={row.title}
        description={row.a.description}
      >
        {#snippet badge()}
          <Badge variant={active ? 'secondary' : 'outline'} class="rounded-full">
            {active ? 'Active' : 'Off'}
          </Badge>
        {/snippet}
        {#snippet right()}
          <!--
            The click rate leads, and the counts explain it. An owner scanning
            this list is asking which automation is worth having, and "61%" is
            that answer where "228 of 439" is the working.

            Which is also why only the working is dropped on a narrow screen. The
            figure itself stays: hiding the answer and keeping the arithmetic
            would be exactly the wrong half. "—", not "0%", before anything has
            been sent: no rate is not a bad rate.
          -->
          <div class="shrink-0 text-right">
            <p class="text-sm font-medium tabular-nums">
              {row.a.rate === null ? '—' : pct.format(row.a.rate)}
            </p>
            <p class="hidden text-xs text-muted-foreground tabular-nums sm:block">
              {num.format(row.a.clicked)} of {num.format(row.a.issued)} clicked &middot;
              {channelLabel(row.a.channels)}
            </p>
          </div>
        {/snippet}
      </CampaignRow>
    {/each}
  </Card.Content>
</Card.Root>

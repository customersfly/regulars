<script lang="ts">
  import type { CampaignStatus } from '#lib/server/db/schema.js';
  import { Badge, type BadgeVariant } from '#lib/components/ui/badge/index.js';

  /** A one-off campaign's state. On the page's ground, the plain chip takes the card fill. */
  let { status, ground = false }: { status: CampaignStatus; ground?: boolean } = $props();

  const LABELS: Record<CampaignStatus, { text: string; tone: BadgeVariant }> = {
    draft: { text: 'Draft', tone: 'plain' },
    scheduled: { text: 'Scheduled', tone: 'plain' },
    sending: { text: 'Sending', tone: 'ink' },
    sent: { text: 'Sent', tone: 'plain' },
    cancelled: { text: 'Stopped', tone: 'alert' },
    active: { text: 'Active', tone: 'ink' },
  };

  let label = $derived(LABELS[status]);
</script>

<Badge
  variant={ground && label.tone === 'plain' ? 'ground' : label.tone}
  lit={label.tone === 'ink'}
>
  {label.text}
</Badge>

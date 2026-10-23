<script lang="ts">
  import * as Card from '#lib/components/ui/card/index.js';
  import type { ActivityItem } from '#lib/dashboard/activity.js';
  import GiftIcon from '@lucide/svelte/icons/gift';
  import MousePointerClickIcon from '@lucide/svelte/icons/mouse-pointer-click';
  import PhoneIcon from '@lucide/svelte/icons/phone';
  import StarIcon from '@lucide/svelte/icons/star';
  import UserIcon from '@lucide/svelte/icons/user';

  /** The last few things that happened, newest first, already worded on the server. */
  let { items }: { items: readonly ActivityItem[] } = $props();

  const ICONS = {
    signup: UserIcon,
    click: MousePointerClickIcon,
    call: PhoneIcon,
    redemption: GiftIcon,
    review: StarIcon
  };
</script>

<Card.Root class="h-full gap-0">
  <Card.Header>
    <Card.Title level={3}>Recent activity</Card.Title>
  </Card.Header>

  <Card.Content class="pt-1">
    {#if items.length}
      <ul class="divide-y divide-muted border-t border-muted">
        {#each items as item (item.id)}
          {@const Icon = ICONS[item.kind]}
          <li class="flex items-center gap-3.5 py-3">
            <span
              class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted"
              aria-hidden="true"
            >
              <Icon class="size-5" />
            </span>
            <div class="min-w-0 flex-1">
              <p class="truncate font-medium">{item.title}</p>
              {#if item.detail}
                <p class="truncate text-caption text-muted-foreground">{item.detail}</p>
              {/if}
            </div>
            <p class="shrink-0 text-xs whitespace-nowrap text-muted-foreground">{item.age}</p>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="border-t border-muted pt-3 text-sm text-muted-foreground">
        Nothing yet. Signups, offer taps, in-store redemptions and new Google reviews land here as
        they happen.
      </p>
    {/if}
  </Card.Content>
</Card.Root>

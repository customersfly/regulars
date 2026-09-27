<script lang="ts">
  import * as Card from '$lib/components/ui/card';
  import * as Empty from '$lib/components/ui/empty';
  import type { ActivityItem } from '$lib/dashboard/activity';
  import GiftIcon from '@lucide/svelte/icons/gift';
  import MousePointerClickIcon from '@lucide/svelte/icons/mouse-pointer-click';
  import StarIcon from '@lucide/svelte/icons/star';
  import UserIcon from '@lucide/svelte/icons/user';

  /** The last few things that happened, newest first, already worded on the server. */
  let { items }: { items: readonly ActivityItem[] } = $props();

  const ICONS = {
    signup: UserIcon,
    click: MousePointerClickIcon,
    redemption: GiftIcon,
    review: StarIcon
  };
</script>

<Card.Root class="h-full gap-0">
  <Card.Header>
    <Card.Title class="text-lg font-bold">Recent activity</Card.Title>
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
                <p class="truncate text-[0.8125rem] text-muted-foreground">{item.detail}</p>
              {/if}
            </div>
            <p class="shrink-0 text-xs whitespace-nowrap text-muted-foreground">{item.age}</p>
          </li>
        {/each}
      </ul>
    {:else}
      <Empty.Root class="py-6">
        <Empty.Header>
          <Empty.Title class="text-sm">Nothing yet</Empty.Title>
          <Empty.Description>
            Signups, offer taps, in-store redemptions and new Google reviews land here as they
            happen.
          </Empty.Description>
        </Empty.Header>
      </Empty.Root>
    {/if}
  </Card.Content>
</Card.Root>

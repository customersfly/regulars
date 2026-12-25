<script lang="ts">
  import RestaurantCard from '#lib/components/restaurant-card.svelte';
  import Seo from '#lib/components/seo.svelte';
  import { Badge } from '#lib/components/ui/badge/index.js';
  import ShieldIcon from '@lucide/svelte/icons/shield';
  import type { PageProps } from './$types';

  // Which restaurant am I opening? One destination per card; setup lives in the console.
  let { data }: PageProps = $props();
</script>

<Seo title={data.admin ? 'Restaurant dashboards' : 'Your restaurants'} noindex />

<div class="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-7 pb-14 sm:px-6 sm:pb-20">
  <div class="flex flex-col gap-2">
    <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
      <h1 class="font-display text-4xl sm:text-5xl">
        {data.admin ? 'Every restaurant' : 'Your restaurants'}
      </h1>
      {#if data.admin}
        <!-- Every card below opens someone else's dashboard. -->
        <Badge variant="ink"><ShieldIcon />Admin view</Badge>
      {/if}
    </div>
    <p class="max-w-[62ch] text-small leading-relaxed text-muted-foreground">
      {#if data.admin}
        Each card opens the dashboard that restaurant’s owner sees. Switch between them at any time
        from the restaurant’s name at the top of the dashboard.
      {:else}
        Pick the one you want to look at. Switch between them at any time from the restaurant’s name
        at the top of your dashboard.
      {/if}
    </p>
  </div>

  <ul class="grid gap-4 lg:grid-cols-2">
    {#each data.restaurants as restaurant (restaurant.id)}
      <li class="grid">
        <RestaurantCard {restaurant} chooser showSlug={data.admin} />
      </li>
    {/each}
  </ul>
</div>

<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import * as Card from '$lib/components/ui/card';
  import * as Empty from '$lib/components/ui/empty';
  import SearchXIcon from '@lucide/svelte/icons/search-x';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  // An owner choosing between two or three restaurants can just look; an
  // admin gets every restaurant on the system, which needs a filter — the
  // same reasoning as the dashboard layout's switcher. The threshold spares
  // the common case a search box with nothing to search.
  let query = $state('');
  let searchable = $derived(data.restaurants.length > 6);
  let shown = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (!q) return data.restaurants;
    return data.restaurants.filter((rest) => `${rest.name} ${rest.slug}`.toLowerCase().includes(q));
  });

  let title = $derived(data.admin ? 'Restaurants' : 'Your restaurants');
</script>

<Seo {title} noindex />

<div class="mx-auto w-full max-w-5xl px-4 py-8">
  <h1 class="font-display text-2xl font-semibold">{title}</h1>
  <p class="mt-1 text-sm text-muted-foreground">
    {#if data.admin}
      Every restaurant on the system, each opening the dashboard its owner sees. You can switch
      between them at any time from the top of the dashboard.
    {:else}
      Pick the one you want to look at. You can switch between them at any time from the top of
      your dashboard.
    {/if}
  </p>

  {#if searchable}
    <Input
      type="search"
      placeholder="Search restaurants…"
      aria-label="Search restaurants"
      class="mt-6 sm:max-w-72"
      bind:value={query}
    />
  {/if}

  {#if shown.length}
    <div class="mt-6 grid gap-3 sm:grid-cols-2">
      {#each shown as rest (rest.id)}
        <Card.Root>
          <Card.Header>
            <Card.Title>{rest.name}</Card.Title>
            <Card.Description class="text-xs">/{rest.slug}/vip</Card.Description>
          </Card.Header>
          <Card.Content>
            <Button href="/dashboard/{rest.slug}" size="sm">See results</Button>
          </Card.Content>
        </Card.Root>
      {/each}
    </div>
  {:else}
    <Empty.Root class="mt-6">
      <Empty.Header>
        <Empty.Media variant="icon">
          <SearchXIcon />
        </Empty.Media>
        <Empty.Title>No restaurant matches</Empty.Title>
        <Empty.Description>Nothing is named anything like “{query.trim()}”.</Empty.Description>
      </Empty.Header>
    </Empty.Root>
  {/if}
</div>

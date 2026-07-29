<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
</script>

<Seo title="Your restaurants" noindex />

<div class="mx-auto w-full max-w-5xl px-4 py-8">
  <h1 class="font-display text-2xl font-semibold">Your restaurants</h1>
  <p class="mt-1 text-sm text-muted-foreground">
    Pick the one you want to look at. You can switch between them at any time from the top of
    your dashboard.
  </p>

  <div class="mt-6 grid gap-3 sm:grid-cols-2">
    {#each data.restaurants as rest (rest.id)}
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
</div>

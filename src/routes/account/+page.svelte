<script lang="ts">
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/seo.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import type { PageServerData } from './$types';

  let { data }: { data: PageServerData } = $props();

  const roleLabels: Record<string, string> = {
    admin: 'CustomersFly administrator',
    owner: 'Restaurant owner',
    staff: 'Restaurant staff'
  };
  let roleLabel = $derived(roleLabels[data.user.role ?? ''] ?? 'Account');
</script>

<Seo title="Your account" description="Your CustomersFly account." noindex />

<div class="mx-auto w-full max-w-2xl px-4 py-10 sm:py-14">
  <Card.Root>
    <Card.Header>
      <Badge variant="secondary" class="w-fit rounded-full">{roleLabel}</Badge>
      <Card.Title class="font-display text-3xl">Hi, {data.user.name}</Card.Title>
      <Card.Description class="text-base">
        {#if data.restaurants.length === 1}
          You're signed in for {data.restaurants[0].name}.
        {:else if data.restaurants.length > 1}
          You're signed in for {data.restaurants.length} restaurants.
        {:else}
          You're signed in as {data.user.email}.
        {/if}
      </Card.Description>
    </Card.Header>
    <Card.Content class="flex flex-col items-start gap-4">
      {#if data.user.role === 'admin'}
        <Button href="/admin" size="lg" class="rounded-full">
          Go to the admin dashboard
          <ArrowRightIcon />
        </Button>
      {:else if data.user.role === 'staff'}
        <Button href="/redeem" size="lg" class="rounded-full">
          Redeem an offer
          <ArrowRightIcon />
        </Button>
        <!-- Only offered when there is something behind it: /dashboard 403s an
             owner with no memberships, so a looser condition links into an
             error. With several, /dashboard shows the chooser. -->
      {:else if data.user.role === 'owner' && data.restaurants.length}
        <Button href="/dashboard" size="lg" class="rounded-full">
          See your results
          <ArrowRightIcon />
        </Button>
        {#each data.restaurants as rest (rest.id)}
          <p class="text-sm text-muted-foreground">
            {#if data.restaurants.length > 1}<span class="font-medium">{rest.name}</span> —{/if}
            VIP signup page live at
            <a href="/{rest.slug}/vip" class="font-medium underline underline-offset-2">
              /{rest.slug}/vip
            </a>.
          </p>
        {/each}
      {:else}
        <!-- An owner whose restaurant isn't linked yet. /dashboard would 403,
             so say what's happening instead of offering a button into it. -->
        <p class="text-sm text-muted-foreground">
          Your account isn't linked to a restaurant yet — CustomersFly is still setting yours up.
          Your results dashboard appears here once it is.
        </p>
      {/if}

      <form method="post" action="?/signOut" use:enhance>
        <Button type="submit" variant="ghost" size="sm">Sign out</Button>
      </form>
    </Card.Content>
  </Card.Root>
</div>

<script lang="ts">
  import * as ToggleGroup from '$lib/components/ui/toggle-group';
  import * as Item from '$lib/components/ui/item';
  import { Button } from '$lib/components/ui/button';
  import { userPrefersMode } from 'mode-watcher';
  import { fade } from 'svelte/transition';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import LogOutIcon from '@lucide/svelte/icons/log-out';
  import XIcon from '@lucide/svelte/icons/x';
  import Logo from '$lib/assets/logo.svelte';
  import { LANDING_SECTIONS } from '$lib/components/landing/sections';
  import AccountAvatar from './account-avatar.svelte';
  import { THEMES, accountLinks, type Theme } from './menus';

  /**
   * The phone menu, mounted only while open. The charcoal block, inset from the
   * edges and carrying its own wordmark and close control, so it covers the bar
   * rather than sitting under it. One flat amber disc, bottom right, clear of
   * every line of text.
   */
  let {
    app,
    user,
    onclose,
    onsignout
  }: {
    app: boolean;
    user: { name: string; email: string; image?: string | null; role?: string | null } | undefined;
    onclose: () => void;
    onsignout: () => void;
  } = $props();

  const ITEM = 'cursor-pointer rounded-xl border-2 border-background/25 text-start';

  let links = $derived(accountLinks(user?.role));

  // The page underneath does not scroll while the menu covers it.
  $effect(() => {
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = '';
    };
  });
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === 'Escape') onclose();
  }}
/>

<div
  id="mobile-menu"
  class="fixed inset-2 z-50 flex flex-col overflow-hidden rounded-3xl bg-foreground text-background sm:inset-3 lg:hidden"
  transition:fade={{ duration: 120 }}
>
  <div class="relative flex flex-1 flex-col gap-6 overflow-y-auto p-6">
    <div class="flex items-center justify-between">
      <span class="flex items-center gap-2 font-display text-lg">
        <!-- The panel is charcoal in the light and the ground's cream in the
             dark, so the mark takes the lamp on the first and the ink on the second. -->
        <Logo class="size-6 text-primary dark:text-background" />
        CustomersFly
      </span>
      <button
        type="button"
        class="-mr-2 grid size-10 place-items-center rounded-xl"
        onclick={onclose}
      >
        <XIcon class="size-6" />
        <span class="sr-only">Close menu</span>
      </button>
    </div>

    {#if !app}
      <!-- Each link is its own 56px row, so the gaps read evenly and every
           target is a comfortable thumb rather than one line of text. -->
      <nav class="flex flex-col gap-2 py-2">
        {#each LANDING_SECTIONS as { id, title } (id)}
          <a
            class="flex min-h-14 items-center font-display text-[2rem] leading-none active:opacity-60"
            href="/#{id}"
            onclick={onclose}
          >
            {title}
          </a>
        {/each}
      </nav>
    {/if}

    <!-- The disc decorates the empty band between the links and the controls,
         so nothing on it is a line of text: the panel's own ink is the
         ground's, which on the lamp would be 1.3:1. The band is a flex child
         rather than a fraction of the panel, and the disc is as wide as the
         band is tall, so a short phone shrinks it (and finally carries it off
         the edge) instead of sliding it under a link. -->
    <div class="relative min-h-0 flex-1" aria-hidden="true">
      <div
        class="pointer-events-none absolute top-1/2 -right-20 aspect-square h-full max-h-56 -translate-y-1/2 rounded-full bg-primary"
      ></div>
    </div>

    <div class="flex flex-col gap-6">
      {#if user}
        <div class="flex items-center gap-3">
          <AccountAvatar
            {user}
            class="size-11"
            fallbackClass="bg-card font-display text-foreground"
          />
          <div class="min-w-0">
            <p class="truncate font-bold">{user.name}</p>
            <p class="truncate text-sm opacity-70">{user.email}</p>
          </div>
        </div>
        <Item.Group class="gap-2">
          {#each links as { href, label, icon: Icon } (href)}
            <Item.Root variant="outline" class={ITEM}>
              {#snippet child({ props })}
                <a {href} onclick={onclose} {...props}>
                  <Item.Media variant="icon">
                    <Icon />
                  </Item.Media>
                  <Item.Content>
                    <Item.Title>{label}</Item.Title>
                  </Item.Content>
                  <ChevronRightIcon class="size-4" />
                </a>
              {/snippet}
            </Item.Root>
          {/each}
          <Item.Root variant="outline" class={ITEM}>
            {#snippet child({ props })}
              <button type="button" onclick={onsignout} {...props}>
                <Item.Media variant="icon">
                  <LogOutIcon />
                </Item.Media>
                <Item.Content>
                  <Item.Title>Sign out</Item.Title>
                </Item.Content>
              </button>
            {/snippet}
          </Item.Root>
        </Item.Group>
      {:else if !app}
        <div class="flex flex-wrap gap-2">
          <Button href="/demo" variant="cta" size="cta" onclick={onclose}>Try the live demo</Button>
          <Button
            href="/login"
            size="cta"
            class="bg-card font-bold text-foreground hover:bg-card/90"
            onclick={onclose}
          >
            Log in
          </Button>
        </div>
      {/if}

      <ToggleGroup.Root
        type="single"
        bind:value={
          () => userPrefersMode.current,
          (value) => {
            if (value) userPrefersMode.current = value as Theme;
          }
        }
        class="inline-flex w-full rounded-xl border-2 border-background/20 p-1"
      >
        {#each THEMES as { value, label, icon: Icon } (value)}
          <ToggleGroup.Item
            {value}
            class="flex-1 gap-1.5 rounded-lg! border-0 bg-transparent data-[state=on]:bg-card data-[state=on]:text-foreground"
          >
            <Icon class="mr-2" />
            {label}
          </ToggleGroup.Item>
        {/each}
      </ToggleGroup.Root>
    </div>
  </div>
</div>

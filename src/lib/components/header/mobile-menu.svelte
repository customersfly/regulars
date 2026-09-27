<script lang="ts">
  import * as Sheet from '$lib/components/ui/sheet';
  import * as ToggleGroup from '$lib/components/ui/toggle-group';
  import * as Item from '$lib/components/ui/item';
  import { Button, buttonVariants } from '$lib/components/ui/button';
  import { userPrefersMode } from 'mode-watcher';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import LogOutIcon from '@lucide/svelte/icons/log-out';
  import MenuIcon from '@lucide/svelte/icons/menu';
  import Logo from '$lib/assets/logo.svelte';
  import { LANDING_SECTIONS } from '$lib/components/landing/sections';
  import AccountAvatar from './account-avatar.svelte';
  import { THEMES, accountLinks, type Theme } from './menus';

  // The phone menu: the landing sections, the account or the two ways in, and the theme.
  let {
    app,
    user,
    onsignout
  }: {
    app: boolean;
    user: { name: string; email: string; image?: string | null; role?: string | null } | undefined;
    onsignout: () => void;
  } = $props();

  let open = $state(false);
  let links = $derived(accountLinks(user?.role));
  const close = () => (open = false);
</script>

<Sheet.Root bind:open>
  <Sheet.Trigger class={[buttonVariants({ variant: 'ghost', size: 'icon' }), 'size-10 lg:hidden']}>
    <MenuIcon />
    <span class="sr-only">Open menu</span>
  </Sheet.Trigger>

  <Sheet.Content side="right" class="gap-8 overflow-y-auto p-6">
    <Sheet.Header class="p-0">
      <Sheet.Title class="flex items-center gap-2 text-xl">
        <Logo class="size-6" />
        CustomersFly
      </Sheet.Title>
    </Sheet.Header>

    {#if !app}
      <nav class="flex flex-col" aria-label="Sections">
        {#each LANDING_SECTIONS as { id, title } (id)}
          <a class="flex min-h-14 items-center font-display text-3xl" href="/#{id}" onclick={close}>
            {title}
          </a>
        {/each}
      </nav>
    {/if}

    <div class="mt-auto flex flex-col gap-6">
      {#if user}
        <div class="flex items-center gap-3">
          <AccountAvatar
            {user}
            class="size-11"
            fallbackClass="bg-foreground font-display text-background"
          />
          <div class="min-w-0">
            <p class="truncate font-bold">{user.name}</p>
            <p class="truncate text-sm text-muted-foreground">{user.email}</p>
          </div>
        </div>
        <Item.Group class="gap-2">
          {#each links as { href, label, icon: Icon } (href)}
            <Item.Root variant="outline">
              {#snippet child({ props })}
                <a {href} onclick={close} {...props}>
                  <Item.Media variant="icon"><Icon /></Item.Media>
                  <Item.Content><Item.Title>{label}</Item.Title></Item.Content>
                  <ChevronRightIcon class="size-4" />
                </a>
              {/snippet}
            </Item.Root>
          {/each}
          <Item.Root variant="outline">
            {#snippet child({ props })}
              <button
                type="button"
                onclick={() => {
                  close();
                  onsignout();
                }}
                {...props}
              >
                <Item.Media variant="icon"><LogOutIcon /></Item.Media>
                <Item.Content><Item.Title>Sign out</Item.Title></Item.Content>
              </button>
            {/snippet}
          </Item.Root>
        </Item.Group>
      {:else if !app}
        <div class="flex flex-col gap-2">
          <Button href="/demo" variant="cta" size="cta" onclick={close}>Try the live demo</Button>
          <Button href="/login" variant="cta-outline" size="cta" onclick={close}>Log in</Button>
        </div>
      {/if}

      <!-- bits-ui clears a single-select group when the chosen item is clicked again. -->
      <ToggleGroup.Root
        type="single"
        variant="outline"
        class="w-full"
        aria-label="Theme"
        bind:value={
          () => userPrefersMode.current,
          (value) => {
            if (value) userPrefersMode.current = value as Theme;
          }
        }
      >
        {#each THEMES as { value, label, icon: Icon } (value)}
          <ToggleGroup.Item {value} class="flex-1">
            <Icon />
            {label}
          </ToggleGroup.Item>
        {/each}
      </ToggleGroup.Root>
    </div>
  </Sheet.Content>
</Sheet.Root>

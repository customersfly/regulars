<script lang="ts">
  import * as NavigationMenu from '$lib/components/ui/navigation-menu';
  import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
  import * as Popover from '$lib/components/ui/popover';
  import * as ToggleGroup from '$lib/components/ui/toggle-group';
  import * as Avatar from '$lib/components/ui/avatar';
  import * as Item from '$lib/components/ui/item';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import { Button, buttonVariants } from '$lib/components/ui/button';
  import { page } from '$app/state';
  import { invalidateAll } from '$app/navigation';
  import { mode, userPrefersMode } from 'mode-watcher';
  import { authClient } from '$lib/auth-client';
  import { toast } from 'svelte-sonner';
  import SunIcon from '@lucide/svelte/icons/sun';
  import MoonIcon from '@lucide/svelte/icons/moon';
  import MonitorIcon from '@lucide/svelte/icons/monitor';
  import UserIcon from '@lucide/svelte/icons/user';
  import LogOutIcon from '@lucide/svelte/icons/log-out';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import Logo from '$lib/assets/logo.svelte';

  const navLinks = [
    {
      title: 'Demo',
      href: '/demo'
    }
  ];

  let mobileMenuOpen = $state(false);
  let signOutDialogOpen = $state(false);

  // Prerendered pages bake layout data at build time without a session, so page.data.user
  // only holds until the client session store resolves and takes over.
  const session = authClient.useSession();
  let user = $derived($session.isPending ? page.data.user : $session.data?.user);

  const initial = (name: string) => name.charAt(0).toUpperCase();

  async function signOut() {
    signOutDialogOpen = false;
    mobileMenuOpen = false;
    const { error } = await authClient.signOut();
    if (error) {
      toast.error('Failed to sign out. Please try again.');
      return;
    }
    await invalidateAll();
  }
</script>

<header class="sticky top-0 z-50 flex h-16 flex-row items-center justify-between gap-8 bg-background px-6 py-3">
  <div class="flex items-center gap-8">
    <a class="flex items-center gap-2 text-xl font-semibold" href="/">
      <Logo class="size-8" />
      CustomersFly
    </a>

    <NavigationMenu.Root class="max-lg:hidden">
      <NavigationMenu.List>
        {#each navLinks as { title, href } (href)}
          <NavigationMenu.Item>
            <NavigationMenu.Link>
              {#snippet child()}
                <Button class="px-4" variant="ghost" {href}>{title}</Button>
              {/snippet}
            </NavigationMenu.Link>
          </NavigationMenu.Item>
        {/each}
      </NavigationMenu.List>
    </NavigationMenu.Root>
  </div>

  <div class="flex items-center gap-2">
    <div class="flex items-center gap-2 max-lg:hidden">
      <DropdownMenu.Root>
        <DropdownMenu.Trigger class={buttonVariants({ variant: 'outline', size: 'icon' })}>
          {#if mode.current === 'light'}
            <SunIcon />
          {:else if mode.current === 'dark'}
            <MoonIcon />
          {/if}
          <span class="sr-only">Toggle theme</span>
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end">
          <DropdownMenu.RadioGroup bind:value={userPrefersMode.current}>
            <DropdownMenu.RadioItem value="light">
              <SunIcon class="mr-2" />
              Light
            </DropdownMenu.RadioItem>
            <DropdownMenu.RadioItem value="dark">
              <MoonIcon class="mr-2" />
              Dark
            </DropdownMenu.RadioItem>
            <DropdownMenu.RadioItem value="system">
              <MonitorIcon class="mr-2" />
              System
            </DropdownMenu.RadioItem>
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Root>

      {#if user}
        <DropdownMenu.Root>
          <DropdownMenu.Trigger class={[buttonVariants({ variant: 'ghost', size: 'icon' }), 'rounded-full']}>
            <Avatar.Root class="size-7">
              {#if user.image}
                <Avatar.Image src={user.image} alt={user.name} referrerpolicy="no-referrer" />
              {/if}
              <Avatar.Fallback class="text-xs font-medium">{initial(user.name)}</Avatar.Fallback>
            </Avatar.Root>
            <span class="sr-only">Account menu</span>
          </DropdownMenu.Trigger>
          <DropdownMenu.Content align="end" class="w-60">
            <div class="flex items-center gap-2 p-1.5">
              <Avatar.Root class="size-8">
                {#if user.image}
                  <Avatar.Image src={user.image} alt={user.name} referrerpolicy="no-referrer" />
                {/if}
                <Avatar.Fallback class="text-sm font-medium">{initial(user.name)}</Avatar.Fallback>
              </Avatar.Root>
              <div class="min-w-0">
                <p class="truncate text-sm font-medium">{user.name}</p>
                <p class="truncate text-xs text-muted-foreground">{user.email}</p>
              </div>
            </div>
            <DropdownMenu.Separator />
            <DropdownMenu.Item>
              {#snippet child({ props })}
                <a href="/account" {...props}>
                  <UserIcon />
                  Account
                </a>
              {/snippet}
            </DropdownMenu.Item>
            <DropdownMenu.Item variant="destructive" onSelect={() => (signOutDialogOpen = true)}>
              <LogOutIcon />
              Sign out
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Root>
      {:else}
        <Button href="/login">Log in</Button>
      {/if}
    </div>

    <Popover.Root bind:open={mobileMenuOpen}>
      <Popover.Trigger class={['lg:hidden', buttonVariants({ variant: 'ghost', size: 'icon' })]}>
        <div class="flex h-8 flex-row items-center">
          <div class="relative size-4">
            <span
              class={[
                'absolute inset-s-0 block h-0.5 w-4 bg-foreground transition-all duration-100',
                mobileMenuOpen ? 'top-[0.4rem] -rotate-45' : 'top-1'
              ]}
            ></span>
            <span
              class={[
                'absolute inset-s-0 block h-0.5 w-4 bg-foreground transition-all duration-100',
                mobileMenuOpen ? 'top-[0.4rem] rotate-45' : 'top-2.5'
              ]}
            ></span>
          </div>
          <span class="sr-only">Toggle Menu</span>
        </div>
      </Popover.Trigger>
      <Popover.Content
        class="no-scrollbar h-(--bits-popover-content-available-height) w-(--bits-popover-content-available-width) overflow-y-auto rounded-none border-none ring-0 bg-background/90 p-0 shadow-none backdrop-blur"
        align="start"
        side="bottom"
        preventScroll
      >
        <div class="flex min-h-full flex-col gap-8 overflow-auto p-6">
          <div class="flex flex-col gap-3">
            {#each navLinks as { title, href } (href)}
              <a class="text-2xl font-medium active:opacity-60" {href} onclick={() => (mobileMenuOpen = false)}>
                {title}
              </a>
            {/each}
          </div>

          <div class="mt-auto flex flex-col gap-8">
            <div class="flex flex-col gap-3">
              {#if user}
                <div class="flex items-center gap-3 px-1">
                  <Avatar.Root class="size-11">
                    {#if user.image}
                      <Avatar.Image src={user.image} alt={user.name} referrerpolicy="no-referrer" />
                    {/if}
                    <Avatar.Fallback class="font-medium">{initial(user.name)}</Avatar.Fallback>
                  </Avatar.Root>
                  <div class="min-w-0">
                    <p class="truncate font-medium">{user.name}</p>
                    <p class="truncate text-sm text-muted-foreground">{user.email}</p>
                  </div>
                </div>
                <Item.Group class="gap-2">
                  <Item.Root variant="outline" class="cursor-pointer text-start hover:bg-muted">
                    {#snippet child({ props })}
                      <a href="/account" onclick={() => (mobileMenuOpen = false)} {...props}>
                        <Item.Media variant="icon">
                          <UserIcon />
                        </Item.Media>
                        <Item.Content>
                          <Item.Title>Account</Item.Title>
                        </Item.Content>
                        <ChevronRightIcon class="size-4 text-muted-foreground" />
                      </a>
                    {/snippet}
                  </Item.Root>
                  <Item.Root variant="outline" class="cursor-pointer text-start hover:bg-muted">
                    {#snippet child({ props })}
                      <button
                        type="button"
                        onclick={() => {
                          mobileMenuOpen = false;
                          signOutDialogOpen = true;
                        }}
                        {...props}
                      >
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
              {:else}
                <Button href="/login" size="lg" onclick={() => (mobileMenuOpen = false)}>Log in</Button>
              {/if}
            </div>

            <ToggleGroup.Root
              type="single"
              bind:value={
                () => userPrefersMode.current,
                (value) => {
                  if (value) userPrefersMode.current = value as 'light' | 'dark' | 'system';
                }
              }
              class="bg-muted text-muted-foreground inline-flex w-full rounded-lg p-1"
            >
              <ToggleGroup.Item
                value="light"
                class="flex-1 gap-1.5 rounded-md! border-0 bg-transparent data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-sm"
              >
                <SunIcon class="mr-2" /> Light
              </ToggleGroup.Item>
              <ToggleGroup.Item
                value="dark"
                class="flex-1 gap-1.5 rounded-md! border-0 bg-transparent data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-sm"
              >
                <MoonIcon class="mr-2" /> Dark
              </ToggleGroup.Item>
              <ToggleGroup.Item
                value="system"
                class="flex-1 gap-1.5 rounded-md! border-0 bg-transparent data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-sm"
              >
                <MonitorIcon class="mr-2" /> System
              </ToggleGroup.Item>
            </ToggleGroup.Root>
          </div>
        </div>
      </Popover.Content>
    </Popover.Root>
  </div>
</header>

<AlertDialog.Root bind:open={signOutDialogOpen}>
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>Sign out?</AlertDialog.Title>
      <AlertDialog.Description>
        You'll need to sign in again to access your account.
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
      <AlertDialog.Action variant="destructive" onclick={signOut}>Sign out</AlertDialog.Action>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>

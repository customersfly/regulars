<script lang="ts">
  import * as NavigationMenu from '$lib/components/ui/navigation-menu';
  import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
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
  import LogOutIcon from '@lucide/svelte/icons/log-out';
  import ShieldIcon from '@lucide/svelte/icons/shield';
  import ChartNoAxesColumnIcon from '@lucide/svelte/icons/chart-no-axes-column';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import Logo from '$lib/assets/logo.svelte';
  import { fade } from 'svelte/transition';

  // `app` is the chrome for the signed-in surfaces (/dashboard, /admin): no
  // landing nav, "Log in" or demo CTA, and the wordmark goes to the dashboard.
  let { app = false }: { app?: boolean } = $props();

  // `section` is a landing section id the scroll-spy marks current; `path` is
  // for links that are real routes. The ids are a contract with the landing page.
  const navLinks: { title: string; href: string; section?: string; path?: string }[] = [
    { title: 'How it works', href: '/#how-it-works', section: 'how-it-works' },
    { title: 'The dashboard', href: '/#results', section: 'results' },
    { title: "What's included", href: '/#included', section: 'included' }
  ];

  let mobileMenuOpen = $state(false);
  let signOutDialogOpen = $state(false);
  let scrollY = $state(0);
  let scrolled = $derived(scrollY > 12);
  let activeSection = $state('');

  let current = $derived.by(() => {
    const route = navLinks.find((l) => l.path && l.path === page.url.pathname);
    if (route) return route.href;
    return activeSection ? `/#${activeSection}` : '';
  });

  // Layout data is the only source of truth: sign-in and sign-out go through
  // server actions, which the client-side useSession store never hears about.
  let user = $derived(page.data.user);
  let isAdmin = $derived(user?.role === 'admin');
  // Admins reach the owner dashboard of every restaurant.
  let isOwner = $derived(user?.role === 'owner' || isAdmin);
  let dashboardLabel = $derived(isAdmin ? 'Restaurant dashboards' : 'Your results');

  const initial = (name: string) => name.charAt(0).toUpperCase();

  // Lock page scroll while the full-screen mobile menu is open.
  $effect(() => {
    if (!mobileMenuOpen) return;
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = '';
    };
  });

  // Scroll-spy over the landing sections: the margins leave a thin band across
  // the middle of the viewport, so at most one section is ever intersecting.
  $effect(() => {
    if (app || page.url.pathname !== '/') {
      activeSection = '';
      return;
    }
    const sections = navLinks
      .map((l) => (l.section ? document.getElementById(l.section) : null))
      .filter((el): el is HTMLElement => el !== null);
    if (!sections.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) activeSection = entry.target.id;
      },
      { rootMargin: '-45% 0px -50% 0px' }
    );
    for (const section of sections) observer.observe(section);
    return () => observer.disconnect();
  });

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

<svelte:window
  bind:scrollY
  onkeydown={(e) => {
    if (e.key === 'Escape') mobileMenuOpen = false;
  }}
/>

<header class="fixed inset-x-0 top-0 z-50 px-3 pt-3 sm:px-4">
  <div
    class={[
      'relative mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 rounded-2xl border px-3 pl-4 transition-all duration-300',
      // While the mobile menu is open the panel behind provides the surface.
      !mobileMenuOpen && scrolled
        ? 'border-border/80 bg-background/80 shadow-lg shadow-foreground/5 backdrop-blur-xl'
        : 'border-transparent bg-transparent'
    ]}
  >
    <div class="flex items-center gap-7">
      <a
        class="group flex items-center gap-2 text-lg font-semibold tracking-tight"
        href={app && user ? '/dashboard' : '/'}
        aria-label={app && user ? 'CustomersFly dashboard' : 'CustomersFly home'}
      >
        <Logo class="size-8" />
        CustomersFly
      </a>

      {#if !app}
        <NavigationMenu.Root class="max-lg:hidden">
          <NavigationMenu.List class="gap-0.5">
            {#each navLinks as { title, href } (href)}
              {@const isCurrent = current === href}
              <NavigationMenu.Item>
                <NavigationMenu.Link>
                  {#snippet child()}
                    <a
                      class={[
                        'group/nav flex h-8 items-center gap-2 rounded-lg px-2.5 text-sm font-medium transition-colors',
                        isCurrent
                          ? 'text-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      ]}
                      aria-current={isCurrent ? 'true' : undefined}
                      {href}
                    >
                      <span
                        class={[
                          'size-1.5 rounded-full transition-all duration-300',
                          isCurrent
                            ? 'scale-125 bg-primary-ink'
                            : 'bg-border group-hover/nav:bg-primary-ink/40'
                        ]}
                        aria-hidden="true"
                      ></span>
                      {title}
                    </a>
                  {/snippet}
                </NavigationMenu.Link>
              </NavigationMenu.Item>
            {/each}
          </NavigationMenu.List>
        </NavigationMenu.Root>
      {/if}
    </div>

    <div class="flex items-center gap-2">
      <div class="flex items-center gap-2 max-lg:hidden">
        <DropdownMenu.Root>
          <DropdownMenu.Trigger
            class={[
              buttonVariants({ variant: 'ghost', size: 'icon' }),
              'rounded-xl text-muted-foreground'
            ]}
          >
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
            <DropdownMenu.Trigger
              class={[buttonVariants({ variant: 'ghost', size: 'icon' }), 'rounded-full']}
            >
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
                  <Avatar.Fallback class="text-sm font-medium">{initial(user.name)}</Avatar.Fallback
                  >
                </Avatar.Root>
                <div class="min-w-0">
                  <p class="truncate text-sm font-medium">{user.name}</p>
                  <p class="truncate text-xs text-muted-foreground">{user.email}</p>
                </div>
              </div>
              <DropdownMenu.Separator />
              {#if isAdmin}
                <DropdownMenu.Item>
                  {#snippet child({ props })}
                    <a href="/admin" {...props}>
                      <ShieldIcon />
                      Admin
                    </a>
                  {/snippet}
                </DropdownMenu.Item>
              {/if}
              {#if isOwner}
                <DropdownMenu.Item>
                  {#snippet child({ props })}
                    <a href="/dashboard" {...props}>
                      <ChartNoAxesColumnIcon />
                      {dashboardLabel}
                    </a>
                  {/snippet}
                </DropdownMenu.Item>
              {/if}
              <DropdownMenu.Item variant="destructive" onSelect={() => (signOutDialogOpen = true)}>
                <LogOutIcon />
                Sign out
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Root>
        {:else if !app}
          <Button variant="ghost" class="text-muted-foreground hover:text-foreground" href="/login"
            >Log in</Button
          >
          <Button href="/demo" variant="cta" size="cta-sm">
            Try the demo
            <ArrowRightIcon />
          </Button>
        {/if}
      </div>

      <Button
        variant="ghost"
        size="icon"
        class="lg:hidden"
        aria-expanded={mobileMenuOpen}
        aria-controls="mobile-menu"
        onclick={() => (mobileMenuOpen = !mobileMenuOpen)}
      >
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
      </Button>
    </div>
  </div>
</header>

<!-- Full-screen mobile menu at z-40 behind the z-50 bar. Top padding clears the bar (12px + 56px). -->
{#if mobileMenuOpen}
  <div
    id="mobile-menu"
    class="fixed inset-0 z-40 overflow-y-auto bg-background/90 backdrop-blur-xl lg:hidden"
    transition:fade={{ duration: 150 }}
  >
    <div class="flex min-h-svh flex-col gap-8 px-6 pt-21 pb-6">
      {#if !app}
        <div class="flex flex-col border-t border-border/60">
          {#each navLinks as { title, href } (href)}
            <a
              class="flex items-center gap-4 border-b border-border/60 py-4 font-display text-3xl font-medium active:opacity-60"
              {href}
              onclick={() => (mobileMenuOpen = false)}
            >
              {title}
              <ArrowRightIcon class="ml-auto size-5 text-muted-foreground" />
            </a>
          {/each}
        </div>
      {/if}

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
              {#if isAdmin}
                <Item.Root variant="outline" class="cursor-pointer text-start hover:bg-muted">
                  {#snippet child({ props })}
                    <a href="/admin" onclick={() => (mobileMenuOpen = false)} {...props}>
                      <Item.Media variant="icon">
                        <ShieldIcon />
                      </Item.Media>
                      <Item.Content>
                        <Item.Title>Admin</Item.Title>
                      </Item.Content>
                      <ChevronRightIcon class="size-4 text-muted-foreground" />
                    </a>
                  {/snippet}
                </Item.Root>
              {/if}
              {#if isOwner}
                <Item.Root variant="outline" class="cursor-pointer text-start hover:bg-muted">
                  {#snippet child({ props })}
                    <a href="/dashboard" onclick={() => (mobileMenuOpen = false)} {...props}>
                      <Item.Media variant="icon">
                        <ChartNoAxesColumnIcon />
                      </Item.Media>
                      <Item.Content>
                        <Item.Title>{dashboardLabel}</Item.Title>
                      </Item.Content>
                      <ChevronRightIcon class="size-4 text-muted-foreground" />
                    </a>
                  {/snippet}
                </Item.Root>
              {/if}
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
          {:else if !app}
            <Button href="/demo" variant="cta" size="cta" onclick={() => (mobileMenuOpen = false)}>
              Try the live demo
              <ArrowRightIcon />
            </Button>
            <Button
              href="/login"
              size="lg"
              variant="outline"
              class="h-12 rounded-full text-base"
              onclick={() => (mobileMenuOpen = false)}
            >
              Log in
            </Button>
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
          class="inline-flex w-full rounded-lg bg-muted p-1 text-muted-foreground"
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
  </div>
{/if}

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

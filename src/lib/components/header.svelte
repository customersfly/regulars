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
  import XIcon from '@lucide/svelte/icons/x';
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
  <!-- Unscrolled the bar sits on the ground with nothing under it; scrolled it
       becomes the floating card, which is the one place the hard drop appears
       on the chrome. No blur: the Lamp surfaces are flat. -->
  <div
    class={[
      'relative mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 rounded-2xl px-3 pl-4 transition-colors duration-200',
      !mobileMenuOpen && scrolled ? 'bg-card shadow-hard' : 'bg-transparent'
    ]}
  >
    <div class="flex items-center gap-7">
      <a
        class="flex items-center gap-2 font-display text-xl"
        href={app && user ? '/dashboard' : '/'}
        aria-label={app && user ? 'CustomersFly dashboard' : 'CustomersFly home'}
      >
        <Logo class="size-7 text-foreground" />
        CustomersFly
      </a>

      {#if !app}
        <NavigationMenu.Root class="max-lg:hidden">
          <NavigationMenu.List class="gap-1">
            {#each navLinks as { title, href } (href)}
              {@const isCurrent = current === href}
              <NavigationMenu.Item>
                <NavigationMenu.Link>
                  {#snippet child()}
                    <a
                      class={[
                        'flex h-9 items-center gap-2 rounded-xl px-2.5 text-[0.9375rem] font-medium transition-colors',
                        isCurrent
                          ? 'text-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      ]}
                      aria-current={isCurrent ? 'true' : undefined}
                      {href}
                    >
                      <!-- The scroll-spy dot marks the current section only. -->
                      {#if isCurrent}
                        <span class="size-2 rounded-full bg-primary" aria-hidden="true"></span>
                      {/if}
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
              'size-10 rounded-xl text-muted-foreground'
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
              class={[buttonVariants({ variant: 'ghost', size: 'icon' }), 'size-10 rounded-full']}
            >
              <Avatar.Root class="size-9">
                {#if user.image}
                  <Avatar.Image src={user.image} alt={user.name} referrerpolicy="no-referrer" />
                {/if}
                <Avatar.Fallback
                  class="bg-foreground font-display text-sm text-background dark:text-background"
                >
                  {initial(user.name)}
                </Avatar.Fallback>
              </Avatar.Root>
              <span class="sr-only">Account menu</span>
            </DropdownMenu.Trigger>
            <DropdownMenu.Content align="end" class="w-60">
              <div class="flex items-center gap-2 p-1.5">
                <Avatar.Root class="size-8">
                  {#if user.image}
                    <Avatar.Image src={user.image} alt={user.name} referrerpolicy="no-referrer" />
                  {/if}
                  <Avatar.Fallback
                    class="bg-foreground font-display text-sm text-background dark:text-background"
                  >
                    {initial(user.name)}
                  </Avatar.Fallback>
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
          <Button
            href="/login"
            variant="outline"
            size="cta-sm"
            class="border-2 border-border bg-transparent font-bold dark:bg-transparent"
          >
            Log in
          </Button>
          <Button href="/demo" variant="cta-charcoal" size="cta-sm">
            Try the demo
            <ArrowRightIcon />
          </Button>
        {/if}
      </div>

      <Button
        variant="ghost"
        size="icon"
        class="size-10 rounded-xl lg:hidden"
        aria-expanded={mobileMenuOpen}
        aria-controls="mobile-menu"
        onclick={() => (mobileMenuOpen = !mobileMenuOpen)}
      >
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
      </Button>
    </div>
  </div>
</header>

<!-- The phone menu is the charcoal block, inset from the edges and carrying its
     own wordmark and close control, so it covers the bar rather than sitting
     under it. One flat amber disc, bottom right, clear of every line of text. -->
{#if mobileMenuOpen}
  <div
    id="mobile-menu"
    class="fixed inset-2 z-50 flex flex-col overflow-hidden rounded-3xl bg-block text-block-foreground sm:inset-3 lg:hidden"
    transition:fade={{ duration: 120 }}
  >
    <div class="relative flex flex-1 flex-col gap-6 overflow-y-auto p-6">
      <div class="flex items-center justify-between">
        <span class="flex items-center gap-2 font-display text-lg">
          <!-- The panel is charcoal in both themes, so the mark is always the lamp. -->
          <Logo class="size-6 text-primary" />
          CustomersFly
        </span>
        <button
          type="button"
          class="-mr-2 grid size-10 place-items-center rounded-xl"
          onclick={() => (mobileMenuOpen = false)}
        >
          <XIcon class="size-6" />
          <span class="sr-only">Close menu</span>
        </button>
      </div>

      {#if !app}
        <!-- Each link is its own 56px row, so the gaps read evenly and every
             target is a comfortable thumb rather than one line of text. -->
        <nav class="flex flex-col gap-2 py-2">
          {#each navLinks as { title, href } (href)}
            <a
              class="flex min-h-14 items-center font-display text-[2rem] leading-none active:opacity-60"
              {href}
              onclick={() => (mobileMenuOpen = false)}
            >
              {title}
            </a>
          {/each}
        </nav>
      {/if}

      <!-- The disc decorates the empty band between the links and the controls,
           so nothing on it is a line of text: the panel's own ink is cream,
           which on the lamp would be 1.3:1. The band is a flex child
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
            <Avatar.Root class="size-11">
              {#if user.image}
                <Avatar.Image src={user.image} alt={user.name} referrerpolicy="no-referrer" />
              {/if}
              <Avatar.Fallback class="bg-block-foreground font-display text-block">
                {initial(user.name)}
              </Avatar.Fallback>
            </Avatar.Root>
            <div class="min-w-0">
              <p class="truncate font-bold">{user.name}</p>
              <p class="truncate text-sm opacity-70">{user.email}</p>
            </div>
          </div>
          <Item.Group class="gap-2">
            {#if isAdmin}
              <Item.Root
                variant="outline"
                class="cursor-pointer rounded-xl border-2 border-block-foreground/25 text-start hover:bg-block-foreground/10!"
              >
                {#snippet child({ props })}
                  <a href="/admin" onclick={() => (mobileMenuOpen = false)} {...props}>
                    <Item.Media variant="icon">
                      <ShieldIcon />
                    </Item.Media>
                    <Item.Content>
                      <Item.Title>Admin</Item.Title>
                    </Item.Content>
                    <ChevronRightIcon class="size-4" />
                  </a>
                {/snippet}
              </Item.Root>
            {/if}
            {#if isOwner}
              <Item.Root
                variant="outline"
                class="cursor-pointer rounded-xl border-2 border-block-foreground/25 text-start hover:bg-block-foreground/10!"
              >
                {#snippet child({ props })}
                  <a href="/dashboard" onclick={() => (mobileMenuOpen = false)} {...props}>
                    <Item.Media variant="icon">
                      <ChartNoAxesColumnIcon />
                    </Item.Media>
                    <Item.Content>
                      <Item.Title>{dashboardLabel}</Item.Title>
                    </Item.Content>
                    <ChevronRightIcon class="size-4" />
                  </a>
                {/snippet}
              </Item.Root>
            {/if}
            <Item.Root
              variant="outline"
              class="cursor-pointer rounded-xl border-2 border-block-foreground/25 text-start hover:bg-block-foreground/10!"
            >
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
          <div class="flex flex-wrap gap-2">
            <Button href="/demo" variant="cta" size="cta" onclick={() => (mobileMenuOpen = false)}>
              Try the live demo
            </Button>
            <Button
              href="/login"
              size="cta"
              class="bg-block-foreground font-bold text-block hover:bg-block-foreground/90"
              onclick={() => (mobileMenuOpen = false)}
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
              if (value) userPrefersMode.current = value as 'light' | 'dark' | 'system';
            }
          }
          class="inline-flex w-full rounded-xl border-2 border-block-foreground/20 p-1"
        >
          <ToggleGroup.Item
            value="light"
            class="flex-1 gap-1.5 rounded-lg! border-0 bg-transparent hover:bg-block-foreground/10 hover:text-block-foreground data-[state=on]:bg-block-foreground data-[state=on]:text-block data-[state=on]:hover:bg-block-foreground data-[state=on]:hover:text-block"
          >
            <SunIcon class="mr-2" /> Light
          </ToggleGroup.Item>
          <ToggleGroup.Item
            value="dark"
            class="flex-1 gap-1.5 rounded-lg! border-0 bg-transparent hover:bg-block-foreground/10 hover:text-block-foreground data-[state=on]:bg-block-foreground data-[state=on]:text-block data-[state=on]:hover:bg-block-foreground data-[state=on]:hover:text-block"
          >
            <MoonIcon class="mr-2" /> Dark
          </ToggleGroup.Item>
          <ToggleGroup.Item
            value="system"
            class="flex-1 gap-1.5 rounded-lg! border-0 bg-transparent hover:bg-block-foreground/10 hover:text-block-foreground data-[state=on]:bg-block-foreground data-[state=on]:text-block data-[state=on]:hover:bg-block-foreground data-[state=on]:hover:text-block"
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

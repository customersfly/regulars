<script lang="ts">
  import * as NavigationMenu from '$lib/components/ui/navigation-menu';
  import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import { Button, buttonVariants } from '$lib/components/ui/button';
  import { page } from '$app/state';
  import { invalidateAll } from '$app/navigation';
  import { mode, userPrefersMode } from 'mode-watcher';
  import { authClient } from '$lib/auth-client';
  import { toast } from 'svelte-sonner';
  import SunIcon from '@lucide/svelte/icons/sun';
  import MoonIcon from '@lucide/svelte/icons/moon';
  import LogOutIcon from '@lucide/svelte/icons/log-out';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import Logo from '$lib/assets/logo.svelte';
  import { LANDING_SECTIONS } from '$lib/components/landing/sections';
  import AccountAvatar from './account-avatar.svelte';
  import MobileMenu from './mobile-menu.svelte';
  import { THEMES, accountLinks } from './menus';

  // `app` is the chrome for the signed-in surfaces (/dashboard, /admin): no
  // landing nav, "Log in" or demo CTA, and the wordmark goes to the dashboard.
  let { app = false }: { app?: boolean } = $props();

  const AVATAR_FALLBACK = 'bg-foreground font-display text-sm text-background dark:text-background';

  let mobileMenuOpen = $state(false);
  let signOutDialogOpen = $state(false);
  let scrollY = $state(0);
  let scrolled = $derived(scrollY > 12);
  // The landing section the scroll-spy marks current.
  let activeSection = $state('');

  // Layout data is the only source of truth: sign-in is a form action, which the
  // client-side useSession store never hears about.
  let user = $derived(page.data.user);
  let links = $derived(accountLinks(user?.role));

  // Scroll-spy over the landing sections: the margins leave a thin band across
  // the middle of the viewport, so at most one section is ever intersecting.
  $effect(() => {
    if (app || page.url.pathname !== '/') {
      activeSection = '';
      return;
    }
    const sections = LANDING_SECTIONS.map(({ id }) => document.getElementById(id)).filter(
      (el): el is HTMLElement => el !== null
    );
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

<svelte:window bind:scrollY />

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
            {#each LANDING_SECTIONS as { id, title } (id)}
              {@const isCurrent = activeSection === id}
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
                      href="/#{id}"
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
              {#each THEMES as { value, label, icon: Icon } (value)}
                <DropdownMenu.RadioItem {value}>
                  <Icon class="mr-2" />
                  {label}
                </DropdownMenu.RadioItem>
              {/each}
            </DropdownMenu.RadioGroup>
          </DropdownMenu.Content>
        </DropdownMenu.Root>

        {#if user}
          <DropdownMenu.Root>
            <DropdownMenu.Trigger
              class={[buttonVariants({ variant: 'ghost', size: 'icon' }), 'size-10 rounded-full']}
            >
              <AccountAvatar {user} class="size-9" fallbackClass={AVATAR_FALLBACK} />
              <span class="sr-only">Account menu</span>
            </DropdownMenu.Trigger>
            <DropdownMenu.Content align="end" class="w-60">
              <div class="flex items-center gap-2 p-1.5">
                <AccountAvatar {user} class="size-8" fallbackClass={AVATAR_FALLBACK} />
                <div class="min-w-0">
                  <p class="truncate text-sm font-medium">{user.name}</p>
                  <p class="truncate text-xs text-muted-foreground">{user.email}</p>
                </div>
              </div>
              <DropdownMenu.Separator />
              {#each links as { href, label, icon: Icon } (href)}
                <DropdownMenu.Item>
                  {#snippet child({ props })}
                    <a {href} {...props}>
                      <Icon />
                      {label}
                    </a>
                  {/snippet}
                </DropdownMenu.Item>
              {/each}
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

{#if mobileMenuOpen}
  <MobileMenu
    {app}
    {user}
    onclose={() => (mobileMenuOpen = false)}
    onsignout={() => {
      mobileMenuOpen = false;
      signOutDialogOpen = true;
    }}
  />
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

<script lang="ts">
  import * as NavigationMenu from '#lib/components/ui/navigation-menu/index.js';
  import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
  import { Button, buttonVariants } from '#lib/components/ui/button/index.js';
  import { page } from '$app/state';
  import { userPrefersMode } from 'mode-watcher';
  import SunIcon from '@lucide/svelte/icons/sun';
  import MoonIcon from '@lucide/svelte/icons/moon';
  import LogOutIcon from '@lucide/svelte/icons/log-out';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import ChartNoAxesColumnIcon from '@lucide/svelte/icons/chart-no-axes-column';
  import ShieldIcon from '@lucide/svelte/icons/shield';
  import { brand } from '#lib/brand.js';
  import { scrollSpy } from '#lib/attachments/scroll-spy.js';
  import { LANDING_SECTIONS, THEMES, accountLinks } from '#lib/navigation.js';
  import Wordmark from '#lib/components/wordmark.svelte';
  import AccountAvatar from '#lib/components/account-avatar.svelte';
  import MobileMenu from './mobile-menu.svelte';
  import { signOut, type HeaderUser } from './session.js';

  /**
   * `app` is the chrome for the signed-in surfaces (/dashboard, /admin): no landing nav,
   * "Sign in" or demo door, and the wordmark goes to the dashboard.
   */
  let { app = false }: { app?: boolean } = $props();

  let scrollY = $state(0);
  // Any scroll at all: a transparent bar over the hero's disc would set the buttons on amber.
  let scrolled = $derived(scrollY > 0);
  let onLanding = $derived(!app && page.url.pathname === '/');
  let seen = $state('');
  let activeSection = $derived(onLanding ? seen : '');

  // Layout data is the only source of truth for who is signed in.
  let user: HeaderUser | null = $derived(page.data.user ?? null);
  let links = $derived(accountLinks(user?.role));
  // An admin moves between the console and the owners' dashboards often, so the other one is
  // a link in the bar, not only in the account menu.
  let crossing = $derived.by(() => {
    if (!app || user?.role !== 'admin') return null;
    return page.url.pathname.startsWith('/admin')
      ? { href: '/dashboard', label: 'Restaurant dashboards', icon: ChartNoAxesColumnIcon }
      : { href: '/admin', label: 'Admin console', icon: ShieldIcon };
  });
</script>

<svelte:window bind:scrollY />

<header class="fixed inset-x-0 top-0 z-50 px-3 pt-3 sm:px-4">
  <!-- Unscrolled the bar sits on the ground; scrolled it becomes the floating card, the
       one place the hard drop appears on the chrome. No blur: the Lamp surfaces are flat. -->
  <div
    class={[
      'relative mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 rounded-3xl px-3 transition-colors duration-200',
      scrolled ? 'bg-card shadow-hard' : 'bg-transparent',
    ]}
  >
    <div class="flex items-center gap-7">
      <a
        class="rounded-full"
        href={app && user ? '/dashboard' : '/'}
        aria-label={app && user ? `${brand.name} dashboard` : `${brand.name} home`}
      >
        <Wordmark />
      </a>

      {#if !app}
        <NavigationMenu.Root class="max-lg:hidden">
          <NavigationMenu.List
            class="gap-1"
            {@attach 
              onLanding &&
              scrollSpy(
                LANDING_SECTIONS.map(({ id }) => id),
                '-45% 0px -50% 0px',
                (id) => (seen = id),
                // The hero and the closing blocks have no link, so nothing is current there.
                (id) => {
                  if (seen === id) seen = '';
                },
              )
            }
          >
            {#each LANDING_SECTIONS as { id, title } (id)}
              {const isCurrent = $derived(activeSection === id)}
              <NavigationMenu.Item>
                <NavigationMenu.Link>
                  {#snippet child()}
                    <a
                      class={[
                        'flex h-9 items-center gap-2 rounded-xl px-2.5 text-small font-medium transition-colors',
                        isCurrent
                          ? 'text-foreground'
                          : 'text-muted-foreground hover:text-foreground',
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
        {#if crossing}
          <Button href={crossing.href} variant="ghost" class="h-10 px-3 font-medium">
            <crossing.icon data-icon="inline-start" />
            {crossing.label}
          </Button>
        {/if}
        <DropdownMenu.Root>
          <DropdownMenu.Trigger
            class={[
              buttonVariants({ variant: 'ghost', size: 'icon' }),
              'size-10 text-muted-foreground',
            ]}
          >
            <!-- Chosen by the `dark` class mode-watcher sets before paint, so the server
                 renders the right icon without knowing the mode. -->
            <SunIcon class="dark:hidden" />
            <MoonIcon class="hidden dark:block" />
            <span class="sr-only">Toggle theme</span>
          </DropdownMenu.Trigger>
          <DropdownMenu.Content align="end">
            <DropdownMenu.RadioGroup bind:value={userPrefersMode.current}>
              {#each THEMES as { value, label, icon: Icon } (value)}
                <DropdownMenu.RadioItem {value} closeOnSelect>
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
              <AccountAvatar {user} class="size-9" />
              <span class="sr-only">Account menu</span>
            </DropdownMenu.Trigger>
            <DropdownMenu.Content align="end" class="w-64">
              <div class="flex items-center gap-2.5 px-3 py-2">
                <AccountAvatar {user} class="size-8" />
                <div class="min-w-0">
                  <p class="truncate text-small font-bold">{user.name}</p>
                  <p class="truncate text-caption text-muted-foreground">{user.email}</p>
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
              <!-- At once, unconfirmed: signing back in is one emailed code, and nothing is lost. -->
              <DropdownMenu.Item variant="destructive" onSelect={signOut}>
                <LogOutIcon />
                Sign out
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Root>
        {:else if !app}
          <Button href="/login" variant="cta-outline" size="cta-sm">Sign in</Button>
          <Button href="/demo" variant="cta-charcoal" size="cta-sm">
            Try the demo
            <ArrowRightIcon />
          </Button>
        {/if}
      </div>

      <MobileMenu {app} {user} onsignout={signOut} />
    </div>
  </div>
</header>

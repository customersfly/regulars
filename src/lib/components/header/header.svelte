<script lang="ts">
  import * as NavigationMenu from '#lib/components/ui/navigation-menu/index.js';
  import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
  import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
  import { Button, buttonVariants } from '#lib/components/ui/button/index.js';
  import { page } from '$app/state';
  import { refreshAll } from '$app/navigation';
  import { userPrefersMode } from 'mode-watcher';
  import { authClient } from '#lib/auth-client.js';
  import { toast } from 'svelte-sonner';
  import SunIcon from '@lucide/svelte/icons/sun';
  import MoonIcon from '@lucide/svelte/icons/moon';
  import LogOutIcon from '@lucide/svelte/icons/log-out';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import Wordmark from './wordmark.svelte';
  import { spyOn } from '#lib/actions/scroll-spy.js';
  import { PRACTICE_LANDING, RESTAURANT_LANDING } from '#lib/components/landing/sections.js';
  import AccountAvatar from './account-avatar.svelte';
  import MobileMenu from './mobile-menu.svelte';
  import { THEMES, accountLinks } from './menus';

  // `app` is the chrome for the signed-in surfaces (/dashboard, /admin): no
  // landing nav, "Sign in" or demo CTA, and the wordmark goes to the dashboard.
  // `practice` is the practice landing's chrome: its sections and one way out, to /contact.
  let { app = false, practice = false }: { app?: boolean; practice?: boolean } = $props();

  const AVATAR_FALLBACK = 'bg-foreground font-display text-sm text-background';

  let signOutDialogOpen = $state(false);
  let scrollY = $state(0);
  // Any scroll at all: the hero's disc sits right under the bar, and a transparent bar
  // over it would set the header's buttons on amber.
  let scrolled = $derived(scrollY > 0);
  // The landing page the bar belongs to: its sections, and where the wordmark goes.
  let landing = $derived(practice ? PRACTICE_LANDING : RESTAURANT_LANDING);
  // The section the scroll-spy last reported, shown only on that landing page.
  let onLanding = $derived(!app && page.url.pathname === landing.path);
  let seen = $state('');
  let activeSection = $derived(onLanding ? seen : '');

  // Layout data is the only source of truth: sign-in is a form action, which the
  // client-side useSession store never hears about.
  let user = $derived(page.data.user);
  let links = $derived(accountLinks(user?.role));

  // Scroll-spy over the landing sections, on a thin band a quarter of the way
  // down, so it sits inside a short section an anchor has just brought under
  // the header. In a window taller than about 1,600px the page ends before its
  // last section reaches the band, and the one above stays marked.
  $effect(() => {
    if (!onLanding) return;
    return spyOn(
      landing.sections.map(({ id }) => id),
      '-25% 0px -70% 0px',
      (id) => (seen = id)
    );
  });

  async function signOut() {
    signOutDialogOpen = false;
    const { error } = await authClient.signOut();
    if (error) {
      toast.error('Failed to sign out. Please try again.');
      return;
    }
    await refreshAll();
  }
</script>

<svelte:window bind:scrollY />

<header class="fixed inset-x-0 top-0 z-50 px-3 pt-3 sm:px-4">
  <!-- Unscrolled the bar sits on the ground with nothing under it; scrolled it
       becomes the floating card, which is the one place the hard drop appears
       on the chrome. No blur: the Lamp surfaces are flat. -->
  <div
    class={[
      'relative mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 rounded-3xl px-3 transition-colors duration-200',
      scrolled ? 'bg-card shadow-hard' : 'bg-transparent'
    ]}
  >
    <div class="flex items-center gap-7">
      <a
        class="rounded-full"
        href={app && user ? '/dashboard' : landing.path}
        aria-label={app && user ? 'CustomersFly dashboard' : 'CustomersFly home'}
      >
        <Wordmark />
      </a>

      {#if !app}
        <NavigationMenu.Root class="max-lg:hidden">
          <NavigationMenu.List class="gap-1">
            {#each landing.sections as { id, title } (id)}
              {@const isCurrent = activeSection === id}
              <NavigationMenu.Item>
                <NavigationMenu.Link>
                  {#snippet child()}
                    <a
                      class={[
                        'flex h-9 items-center gap-2 rounded-xl px-2.5 text-small font-medium transition-colors',
                        isCurrent
                          ? 'text-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      ]}
                      aria-current={isCurrent ? 'true' : undefined}
                      href="{landing.path}#{id}"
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
              'size-10 text-muted-foreground'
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
            <DropdownMenu.Content align="end" class="w-64">
              <div class="flex items-center gap-2.5 px-3 py-2">
                <AccountAvatar {user} class="size-8" fallbackClass={AVATAR_FALLBACK} />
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
              <DropdownMenu.Item variant="destructive" onSelect={() => (signOutDialogOpen = true)}>
                <LogOutIcon />
                Sign out
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Root>
        {:else if practice && onLanding}
          <!-- Not on /contact itself: a link there is a full load (the root
               layout's measured pages), and would empty the form. -->
          <Button
            href={PRACTICE_LANDING.contact}
            variant="cta-charcoal"
            size="cta-sm"
            class="rounded-full"
          >
            Talk to us
            <ArrowRightIcon />
          </Button>
        {:else if !app && !practice}
          <Button href="/login" variant="cta-outline" size="cta-sm">Sign in</Button>
          <Button href="/demo" variant="cta-charcoal" size="cta-sm">
            Try the demo
            <ArrowRightIcon />
          </Button>
        {/if}
      </div>

      <MobileMenu {app} {landing} {practice} {user} onsignout={() => (signOutDialogOpen = true)} />
    </div>
  </div>
</header>

<AlertDialog.Root bind:open={signOutDialogOpen}>
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>Sign out?</AlertDialog.Title>
      <AlertDialog.Description>
        You’ll need to sign in again to access your account.
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
      <AlertDialog.Action variant="destructive" onclick={signOut}>Sign out</AlertDialog.Action>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>

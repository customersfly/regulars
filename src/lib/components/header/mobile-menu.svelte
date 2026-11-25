<script lang="ts">
  import { Dialog as DialogPrimitive } from 'bits-ui';
  import Segmented from '#lib/components/dashboard/segmented.svelte';
  import * as Item from '#lib/components/ui/item/index.js';
  import { Button, buttonVariants } from '#lib/components/ui/button/index.js';
  import { userPrefersMode } from 'mode-watcher';
  import { page } from '$app/state';
  import { routePattern } from '#lib/route-pattern.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import LogOutIcon from '@lucide/svelte/icons/log-out';
  import XIcon from '@lucide/svelte/icons/x';
  import Logo from '#lib/assets/logo.svelte';
  import Wordmark from './wordmark.svelte';
  import AccountAvatar from './account-avatar.svelte';
  import { PRACTICE_LANDING } from '#lib/components/landing/sections.js';
  import { THEMES, accountLinks, appSections, type Theme } from './menus';

  /**
   * The phone menu: the landing sections (or, signed in, the pages of the
   * restaurant or console on screen), the account or the ways in, and the
   * theme. A card in the page's own mode that fades in over the page. Its top row
   * repeats the header bar's box, so the mark and the close button sit
   * exactly where the mark and the menu button were. One flat amber disc, or
   * the plane mark on the practice pages, clear of every line of text.
   */
  let {
    app,
    landing,
    practice,
    user,
    onsignout
  }: {
    app: boolean;
    landing: { path: string; sections: { id: string; title: string }[] };
    practice: boolean;
    user: { name: string; email: string; image?: string | null; role?: string | null } | undefined;
    onsignout: () => void;
  } = $props();

  const ITEM = 'cursor-pointer rounded-xl border-2 border-border text-start';
  // The header bar's inset and row, shared so open and closed line up.
  const TOP_ROW = 'flex h-14 shrink-0 items-center justify-between px-3';

  let open = $state(false);
  let links = $derived(accountLinks(user?.role));
  // The page rail is a scroll away on a phone; the menu repeats it.
  let sections = $derived(
    app ? appSections(routePattern(page.route.id), page.url.pathname, page.data) : null
  );
  const close = () => (open = false);
</script>

<DialogPrimitive.Root bind:open>
  <DialogPrimitive.Trigger
    class={[buttonVariants({ variant: 'ghost', size: 'icon' }), 'size-10 lg:hidden']}
  >
    <span class="relative size-4" aria-hidden="true">
      <span class="absolute inset-s-0 top-1 block h-0.5 w-4 bg-foreground"></span>
      <span class="absolute inset-s-0 top-2.5 block h-0.5 w-4 bg-foreground"></span>
    </span>
    <span class="sr-only">Open menu</span>
  </DialogPrimitive.Trigger>

  <DialogPrimitive.Portal>
    <DialogPrimitive.Content
      class="fixed inset-x-3 top-3 bottom-3 z-50 flex flex-col overflow-hidden rounded-3xl bg-card text-card-foreground ring-1 shadow-hard ring-border outline-none sm:inset-x-4 lg:hidden data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0"
    >
      <div class={TOP_ROW}>
        <DialogPrimitive.Title>
          <Wordmark />
        </DialogPrimitive.Title>
        <DialogPrimitive.Close
          class={[buttonVariants({ variant: 'ghost', size: 'icon' }), 'size-10']}
        >
          <XIcon class="size-6" />
          <span class="sr-only">Close menu</span>
        </DialogPrimitive.Close>
      </div>

      <div
        class="relative flex flex-1 flex-col gap-6 overflow-x-hidden overflow-y-auto px-6 pt-2 pb-6"
      >
        <!-- Each link is its own 56px row, so the gaps read evenly and every
             target is a comfortable thumb rather than one line of text. -->
        {#if !app}
          <nav class="flex flex-col gap-2" aria-label="Sections">
            {#each landing.sections as { id, title } (id)}
              <a
                class={[
                  'flex min-h-14 items-center text-[2rem] leading-none active:opacity-60',
                  practice ? 'font-heading' : 'font-display'
                ]}
                href="{landing.path}#{id}"
                onclick={close}
              >
                {title}
              </a>
            {/each}
          </nav>
        {:else if sections}
          <nav class="flex flex-col gap-1" aria-label={sections.title}>
            <p class="truncate text-caption font-bold text-muted-foreground">{sections.title}</p>
            {#each sections.links as { href, label, current, external } (href)}
              <a
                class="flex min-h-14 items-center gap-3 font-display text-[2rem] leading-none active:opacity-60"
                {href}
                target={external ? '_blank' : undefined}
                rel={external ? 'noopener' : undefined}
                aria-current={current ? 'page' : undefined}
                onclick={close}
              >
                {label}
                <!-- The rail's "you are here", as the header's scroll-spy dot. -->
                {#if current}
                  <span class="size-2.5 shrink-0 rounded-full bg-primary" aria-hidden="true"></span>
                {/if}
                {#if external}
                  <ArrowUpRightIcon
                    class="size-5 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <span class="sr-only">(opens in a new tab)</span>
                {/if}
              </a>
            {/each}
          </nav>
        {/if}

        <!-- The disc decorates the empty band between the links and the controls,
             so nothing on it is a line of text. The band is a flex child and the
             disc is as wide as the band is tall, so a short phone shrinks it (and
             finally carries it off the edge) instead of sliding it under a link. -->
        <div class="relative min-h-0 flex-1" aria-hidden="true">
          {#if practice}
            <Logo
              class="pointer-events-none absolute top-1/2 -right-6 aspect-square h-full max-h-56 -translate-y-1/2 text-primary"
            />
          {:else}
            <div
              class="pointer-events-none absolute top-1/2 -right-20 aspect-square h-full max-h-56 -translate-y-1/2 rounded-full bg-primary"
            ></div>
          {/if}
        </div>

        <div class="flex flex-col gap-6">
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
            <!-- Not a list: its rows are links and a button, which a `list` role may not hold. -->
            <Item.Group class="gap-2" role="none">
              {#each links as { href, label, icon: Icon } (href)}
                <Item.Root variant="outline" class={ITEM}>
                  {#snippet child({ props })}
                    <a {href} onclick={close} {...props}>
                      <Item.Media variant="icon"><Icon /></Item.Media>
                      <Item.Content><Item.Title>{label}</Item.Title></Item.Content>
                      <ChevronRightIcon class="size-4" />
                    </a>
                  {/snippet}
                </Item.Root>
              {/each}
              <Item.Root variant="outline" class={ITEM}>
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
          {:else if practice && page.url.pathname === landing.path}
            <Button
              href={PRACTICE_LANDING.contact}
              variant="cta"
              size="cta"
              class="rounded-full"
              onclick={close}
            >
              Talk to us
              <ArrowRightIcon />
            </Button>
          {:else if !app && !practice}
            <!-- Equal doors side by side; stacked below 360px, where two do not fit. -->
            <div class="grid gap-2 min-[22.5rem]:grid-cols-2">
              <Button href="/demo" variant="cta" size="cta" class="px-4" onclick={close}>
                Try the demo
              </Button>
              <Button href="/login" variant="cta-outline" size="cta" class="px-4" onclick={close}>
                Sign in
              </Button>
            </div>
          {/if}

          <!-- The site's one segmented control, on the menu's card. -->
          <Segmented
            label="Theme"
            options={THEMES.map(({ value, label, icon }) => ({ key: value, label, icon }))}
            bind:value={
              () => userPrefersMode.current as Theme, (value) => (userPrefersMode.current = value)
            }
            surface="card"
            fill
            compact
          />
        </div>
      </div>
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
</DialogPrimitive.Root>

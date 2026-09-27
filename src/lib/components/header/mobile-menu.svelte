<script lang="ts">
  import * as Sheet from '$lib/components/ui/sheet';
  import * as ToggleGroup from '$lib/components/ui/toggle-group';
  import * as Item from '$lib/components/ui/item';
  import { Button, buttonVariants } from '$lib/components/ui/button';
  import { userPrefersMode } from 'mode-watcher';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import LogOutIcon from '@lucide/svelte/icons/log-out';
  import XIcon from '@lucide/svelte/icons/x';
  import Logo from '$lib/assets/logo.svelte';
  import { LANDING_SECTIONS } from '$lib/components/landing/sections';
  import AccountAvatar from './account-avatar.svelte';
  import { THEMES, accountLinks, type Theme } from './menus';

  /**
   * The phone menu: the landing sections, the account or the two ways in, and
   * the theme. A charcoal block inset from the edges, carrying its own wordmark
   * and close control, so it covers the bar rather than sitting under it. One
   * flat amber disc, clear of every line of text.
   */
  let {
    app,
    user,
    onsignout
  }: {
    app: boolean;
    user: { name: string; email: string; image?: string | null; role?: string | null } | undefined;
    onsignout: () => void;
  } = $props();

  const ITEM = 'cursor-pointer rounded-xl border-2 border-background/25 text-start';

  let open = $state(false);
  let links = $derived(accountLinks(user?.role));
  const close = () => (open = false);
</script>

<Sheet.Root bind:open>
  <Sheet.Trigger class={[buttonVariants({ variant: 'ghost', size: 'icon' }), 'size-10 lg:hidden']}>
    <span class="relative size-4" aria-hidden="true">
      <span class="absolute inset-s-0 top-1 block h-0.5 w-4 bg-foreground"></span>
      <span class="absolute inset-s-0 top-2.5 block h-0.5 w-4 bg-foreground"></span>
    </span>
    <span class="sr-only">Open menu</span>
  </Sheet.Trigger>

  <Sheet.Content
    side="right"
    showCloseButton={false}
    class="gap-6 overflow-y-auto rounded-3xl bg-foreground p-6 text-background data-[side=right]:inset-2 data-[side=right]:h-auto data-[side=right]:w-auto data-[side=right]:border-0 sm:data-[side=right]:inset-3 sm:data-[side=right]:max-w-none lg:hidden"
  >
    <Sheet.Header class="flex-row items-center justify-between p-0">
      <Sheet.Title class="flex items-center gap-2 text-lg text-background">
        <!-- The panel is charcoal in the light and the ground's cream in the
             dark, so the mark takes the lamp on the first and the ink on the second. -->
        <Logo class="size-6 text-primary dark:text-background" />
        CustomersFly
      </Sheet.Title>
      <Sheet.Close class="-mr-2 grid size-10 place-items-center rounded-xl">
        <XIcon class="size-6" />
        <span class="sr-only">Close menu</span>
      </Sheet.Close>
    </Sheet.Header>

    {#if !app}
      <!-- Each link is its own 56px row, so the gaps read evenly and every
           target is a comfortable thumb rather than one line of text. -->
      <nav class="flex flex-col gap-2 py-2" aria-label="Sections">
        {#each LANDING_SECTIONS as { id, title } (id)}
          <a
            class="flex min-h-14 items-center font-display text-[2rem] leading-none active:opacity-60"
            href="/#{id}"
            onclick={close}
          >
            {title}
          </a>
        {/each}
      </nav>
    {/if}

    <!-- The disc decorates the empty band between the links and the controls,
         so nothing on it is a line of text. The band is a flex child and the
         disc is as wide as the band is tall, so a short phone shrinks it (and
         finally carries it off the edge) instead of sliding it under a link. -->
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
      {:else if !app}
        <div class="flex flex-wrap gap-2">
          <Button href="/demo" variant="cta" size="cta" onclick={close}>Try the live demo</Button>
          <Button
            href="/login"
            size="cta"
            class="bg-card font-bold text-foreground hover:bg-card/90"
            onclick={close}
          >
            Log in
          </Button>
        </div>
      {/if}

      <!-- bits-ui clears a single-select group when the chosen item is clicked again. -->
      <ToggleGroup.Root
        type="single"
        aria-label="Theme"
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
  </Sheet.Content>
</Sheet.Root>

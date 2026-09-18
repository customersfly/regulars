<script lang="ts">
  import Logo from '$lib/assets/logo.svelte';
  import { CONTACT_EMAIL, SITE_NAME, TAGLINE } from '$lib/constants';

  /**
   * `app` is the footer for /dashboard and /admin (the root layout decides): one
   * row, the legal links and a way to reach us. The full footer is a pitch —
   * a demo button, the product's sections, "run a restaurant?" — and on a
   * signed-in page it is addressed to someone who is not there.
   */
  let { app = false }: { app?: boolean } = $props();

  const year = new Date().getFullYear();

  const appLinks = [
    { title: 'Privacy', href: '/privacy' },
    { title: 'Terms', href: '/terms' },
    { title: 'Contact', href: '/contact' }
  ];

  const columns = [
    {
      title: 'Product',
      links: [
        { title: 'How it works', href: '/#how-it-works' },
        { title: 'The dashboard', href: '/#results' },
        { title: "What's included", href: '/#included' },
        { title: 'Live demo', href: '/demo' }
      ]
    },
    {
      title: 'Account',
      links: [
        { title: 'Log in', href: '/login' },
        { title: 'Contact', href: '/contact' },
        { title: 'Privacy', href: '/privacy' },
        { title: 'Terms', href: '/terms' }
      ]
    }
  ];
</script>

{#if app}
  <footer class="border-t">
    <div
      class="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-5 text-sm text-muted-foreground"
    >
      <p>&copy; {year} {SITE_NAME}</p>
      <nav aria-label="Legal and contact">
        <ul class="flex items-center gap-2">
          {#each appLinks as { title, href }, i (href)}
            <li class="flex items-center gap-2">
              {#if i > 0}
                <span aria-hidden="true">&middot;</span>
              {/if}
              <a class="transition-colors hover:text-foreground" {href}>{title}</a>
            </li>
          {/each}
        </ul>
      </nav>
    </div>
  </footer>
{:else}
  <footer class="px-6 pb-8 sm:px-10 lg:px-14">
    <!-- Plain type on the ground, ruled off above. The Lamp footer is an index,
         not a surface: no card, no tint, no dots down the link lists. -->
    <div class="mx-auto w-full max-w-6xl border-t-2 border-border pt-8">
      <div class="grid gap-8 lg:grid-cols-[1.5fr_1fr_1fr_1.3fr]">
        <div class="flex flex-col items-start gap-3">
          <a class="flex items-center gap-2 font-display text-lg" href="/">
            <Logo class="size-6 text-foreground" />
            {SITE_NAME}
          </a>
          <p class="max-w-xs text-[0.8125rem] leading-relaxed text-muted-foreground">
            {TAGLINE}. Set up, sent and watched by us, for independent restaurants.
          </p>
        </div>

        {#each columns as { title, links } (title)}
          <nav class="flex flex-col gap-2.5">
            <h3 class="text-sm font-bold">{title}</h3>
            {#each links as { title: linkTitle, href } (href)}
              <a
                class="w-fit text-sm text-muted-foreground transition-colors hover:text-foreground"
                {href}
              >
                {linkTitle}
              </a>
            {/each}
          </nav>
        {/each}

        <div class="flex flex-col gap-2.5">
          <h3 class="text-sm font-bold">Talk to us</h3>
          <a
            class="w-fit font-display text-xl transition-colors hover:text-primary-ink"
            href="mailto:{CONTACT_EMAIL}"
          >
            {CONTACT_EMAIL}
          </a>
          <p class="text-[0.8125rem] leading-relaxed text-muted-foreground">
            Run a restaurant? Write to us and we'll come to you. Every account is one we create.
          </p>
          <p class="text-[0.8125rem] leading-relaxed text-muted-foreground">
            Belmont, Massachusetts
          </p>
        </div>
      </div>

      <div
        class="mt-8 flex flex-col justify-between gap-2 border-t border-border pt-5 text-[0.8125rem] text-muted-foreground sm:flex-row"
      >
        <p>&copy; {year} {SITE_NAME}. All rights reserved.</p>
        <p>Made for independent restaurants.</p>
      </div>
    </div>
  </footer>
{/if}

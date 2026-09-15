<script lang="ts">
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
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
  <footer class="grain relative overflow-hidden border-t bg-card">
    <div class="relative mx-auto w-full max-w-6xl px-6 pt-16 sm:pt-20">
      <!-- Ruled columns rather than a floated nav: hairlines between the cells are
           what make a footer read as a set index instead of leftover links. -->
      <div class="grid border-t lg:grid-cols-[1.5fr_1fr_1fr_1.3fr]">
        <div class="flex flex-col items-start gap-5 border-b py-8 lg:border-b-0 lg:pr-10">
          <a class="flex items-center gap-2.5 text-xl font-semibold tracking-tight" href="/">
            <Logo class="size-8" />
            {SITE_NAME}
          </a>
          <!-- No demo button here: by the footer a reader has passed the hero's,
               the header's and the demo band's, and "Live demo" is already the
               last link of the Product column beside this. -->
          <p class="max-w-xs text-sm leading-relaxed text-muted-foreground">
            {TAGLINE}. The done-for-you retention system for independent restaurants — set up, sent
            and watched by us.
          </p>
        </div>

        {#each columns as { title, links } (title)}
          <nav class="flex flex-col gap-4 border-b py-8 lg:border-b-0 lg:border-l lg:pl-8">
            <h3 class="text-[0.7rem] font-semibold tracking-[0.18em] text-foreground uppercase">
              {title}
            </h3>
            <ul class="flex flex-col gap-2.5">
              {#each links as { title: linkTitle, href } (href)}
                <li>
                  <a
                    class="group inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
                    {href}
                  >
                    <span
                      class="size-1 rounded-full bg-border transition-colors group-hover:bg-primary-ink"
                      aria-hidden="true"
                    ></span>
                    {linkTitle}
                  </a>
                </li>
              {/each}
            </ul>
          </nav>
        {/each}

        <div class="flex flex-col gap-4 py-8 lg:border-l lg:pl-8">
          <h3 class="text-[0.7rem] font-semibold tracking-[0.18em] text-foreground uppercase">
            Talk to us
          </h3>
          <!-- The form first, the address under it: one of them reaches us with
               the restaurant's name attached and one is a blank compose window,
               and most people would rather be asked what to say. -->
          <a
            class="group inline-flex w-fit items-center gap-1.5 text-sm font-semibold underline decoration-primary-ink/40 underline-offset-4 transition-colors hover:decoration-primary-ink"
            href="/contact"
          >
            Send us a message
            <ArrowRightIcon
              class="size-3.5 transition-transform group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </a>
          <a
            class="font-display text-lg font-semibold tracking-tight underline decoration-primary decoration-2 underline-offset-4 transition-colors hover:text-primary-ink"
            href="mailto:{CONTACT_EMAIL}"
          >
            {CONTACT_EMAIL}
          </a>
          <p class="text-sm leading-relaxed text-muted-foreground">
            Run a restaurant? Write to us, or tick the box in the demo and we'll come to you. Nobody
            can sign themselves up; every account is one we create.
          </p>
          <p class="text-sm text-muted-foreground">Belmont, Massachusetts</p>
        </div>
      </div>

      <div
        class="mt-8 flex flex-col items-start justify-between gap-3 border-t pt-6 pb-10 text-sm text-muted-foreground sm:flex-row sm:items-center"
      >
        <p>&copy; {year} {SITE_NAME}. All rights reserved.</p>
        <p>Made for independent restaurants.</p>
      </div>
    </div>
  </footer>
{/if}

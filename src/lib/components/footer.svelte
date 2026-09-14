<script lang="ts">
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import Logo from '$lib/assets/logo.svelte';
  import { CONTACT_EMAIL, SITE_NAME, TAGLINE } from '$lib/constants';

  const year = new Date().getFullYear();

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

<footer class="grain relative overflow-hidden border-t bg-card">
  <!-- warm glow -->
  <div
    class="pointer-events-none absolute -top-40 left-1/2 h-80 w-240 -translate-x-1/2 rounded-full bg-primary/10 blur-3xl"
    aria-hidden="true"
  ></div>

  <div class="relative mx-auto w-full max-w-6xl px-6 pt-16 sm:pt-20">
    <!-- Ruled columns rather than a floated nav: hairlines between the cells are
         what make a footer read as a set index instead of leftover links. -->
    <div class="grid border-t lg:grid-cols-[1.5fr_1fr_1fr_1.3fr]">
      <div class="flex flex-col items-start gap-5 border-b py-8 lg:border-b-0 lg:pr-10">
        <a class="flex items-center gap-2.5 text-xl font-semibold tracking-tight" href="/">
          <Logo class="size-8" />
          {SITE_NAME}
        </a>
        <p class="max-w-xs text-sm leading-relaxed text-muted-foreground">
          {TAGLINE}. The done-for-you retention system for independent restaurants — set up, sent
          and watched by us.
        </p>
        <a
          class="group inline-flex h-10 items-center gap-2 rounded-full bg-primary pr-1.5 pl-4 text-sm font-semibold text-primary-foreground transition-all hover:shadow-md hover:shadow-primary/30"
          href="/demo"
        >
          Try the live demo
          <span
            class="flex size-7 items-center justify-center rounded-full bg-primary-foreground/15 transition-transform duration-300 group-hover:translate-x-0.5"
          >
            <ArrowRightIcon class="size-3.5" />
          </span>
        </a>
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
          class="group inline-flex w-fit items-center gap-2 rounded-full border border-primary-ink/30 bg-accent/50 py-1.5 pr-2 pl-4 text-sm font-semibold transition-colors hover:bg-accent"
          href="/contact"
        >
          Send us a message
          <span
            class="flex size-6 items-center justify-center rounded-full bg-primary/25 transition-transform duration-300 group-hover:translate-x-0.5"
          >
            <ArrowRightIcon class="size-3" />
          </span>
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

  <!-- Oversized wordmark, cropped by the bottom of the page. Inert decoration:
       the name is already a link at the top of this footer, and reading it
       twice helps nobody. -->
  <div class="pointer-events-none relative select-none" aria-hidden="true">
    <p
      class="mx-auto mb-[-0.3em] max-w-6xl overflow-hidden px-4 text-center font-display text-[clamp(3.5rem,13vw,11rem)] leading-none font-semibold tracking-tight whitespace-nowrap text-foreground/6"
    >
      {SITE_NAME}
    </p>
  </div>
</footer>

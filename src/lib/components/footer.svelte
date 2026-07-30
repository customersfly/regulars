<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import Logo from '$lib/assets/logo.svelte';

  const year = new Date().getFullYear();

  const columns = [
    {
      title: 'Product',
      links: [
        { title: 'How it works', href: '/#how-it-works' },
        { title: 'Results', href: '/#results' },
        { title: 'Live demo', href: '/demo' }
      ]
    },
    {
      title: 'Legal',
      links: [
        { title: 'Privacy', href: '/privacy' },
        { title: 'Terms', href: '/terms' }
      ]
    },
    {
      title: 'Contact',
      links: [{ title: 'will@customersfly.com', href: 'mailto:will@customersfly.com' }]
    }
  ];
</script>

<footer class="relative overflow-hidden border-t bg-card">
  <!-- warm glow -->
  <div
    class="pointer-events-none absolute -top-40 left-1/2 h-80 w-240 -translate-x-1/2 rounded-full bg-primary/10 blur-3xl"
    aria-hidden="true"
  ></div>

  <div class="relative mx-auto w-full max-w-6xl px-6 pt-16 pb-8 sm:pt-20">
    <div class="flex flex-col gap-12 lg:flex-row lg:justify-between">
      <div class="flex max-w-sm flex-col items-start gap-5">
        <a class="flex items-center gap-2.5 text-xl font-semibold tracking-tight" href="/">
          <Logo class="h-8 w-auto" />
          CustomersFly
        </a>
        <p class="text-muted-foreground">
          The done-for-you repeat-customer system for independent restaurants. Turning first-time
          guests into repeat customers.
        </p>
        <Button href="/demo" class="rounded-xl">
          Try the live demo
          <ArrowRightIcon />
        </Button>
      </div>

      <nav class="grid grid-cols-2 gap-10 lg:gap-16" aria-label="Footer">
        {#each columns as { title, links } (title)}
          <div class="flex flex-col gap-3">
            <h3 class="text-sm font-semibold tracking-wide text-foreground">{title}</h3>
            <ul class="flex flex-col gap-2.5">
              {#each links as { title: linkTitle, href } (href)}
                <li>
                  <a
                    class="text-sm text-muted-foreground transition-colors hover:text-foreground"
                    {href}
                  >
                    {linkTitle}
                  </a>
                </li>
              {/each}
            </ul>
          </div>
        {/each}
      </nav>
    </div>

    <div
      class="mt-14 flex flex-col items-start justify-between gap-3 border-t pt-6 text-sm text-muted-foreground sm:flex-row sm:items-center"
    >
      <p>&copy; {year} CustomersFly. All rights reserved.</p>
      <p>Made for independent restaurants.</p>
    </div>
  </div>

  <!-- oversized watermark wordmark -->
  <div class="pointer-events-none relative select-none" aria-hidden="true">
    <p
      class="mx-auto mb-[-0.33em] max-w-6xl overflow-hidden px-4 text-center font-display text-[clamp(3.5rem,12.5vw,10.5rem)] leading-none font-semibold tracking-tight whitespace-nowrap text-foreground/6"
    >
      CustomersFly
    </p>
  </div>
</footer>

<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import { Button } from '$lib/components/ui/button';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import MailIcon from '@lucide/svelte/icons/mail';
  import Logo from '$lib/assets/logo.svelte';
  import { TAGLINE } from '$lib/constants';
</script>

<!-- warm ambient background -->
<div class="pointer-events-none absolute inset-0" aria-hidden="true">
  <div class="absolute -bottom-40 -left-40 size-144 rounded-full bg-primary/10 blur-3xl"></div>
  <div
    class="absolute top-1/4 -right-48 size-112 rounded-full bg-accent/60 blur-3xl dark:bg-accent/25"
  ></div>
</div>

<div class="relative mx-auto flex w-full max-w-3xl flex-col items-center gap-8 px-6 py-16 text-center">
  <h2
    use:reveal
    class="font-display text-[clamp(2.4rem,6.5vw,4.6rem)] leading-[1.04] font-semibold tracking-tight text-balance"
  >
    Let's fill your tables with
    <em class="text-primary-ink italic">new faces</em> — and keep them.
  </h2>

  <p use:reveal={100} class="max-w-xl text-lg leading-relaxed text-pretty text-muted-foreground">
    We set everything up, run every campaign, and show you what it earned. The only thing that
    changes in your day is who walks back through the door.
  </p>

  <div use:reveal={180} class="flex flex-wrap items-center justify-center gap-3">
    <Button
      href="/demo"
      class="h-12 rounded-full px-6 text-base shadow-lg shadow-primary/25 transition-shadow hover:shadow-xl hover:shadow-primary/30"
    >
      Try the live demo
      <ArrowRightIcon />
    </Button>
    <Button
      href="mailto:will@customersfly.com"
      variant="outline"
      class="h-12 rounded-full px-6 text-base"
    >
      <MailIcon />
      will@customersfly.com
    </Button>
  </div>

  <div use:reveal={260} class="mt-6 flex flex-col items-center gap-2 text-sm text-muted-foreground">
    <a class="flex items-center gap-2 font-semibold text-foreground" href="/">
      <Logo class="size-6" />
      CustomersFly
    </a>
    <p>{TAGLINE} &middot; customersfly.com</p>
  </div>
</div>

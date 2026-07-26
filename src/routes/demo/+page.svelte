<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import { reveal } from '$lib/actions/reveal';
  import { Button } from '$lib/components/ui/button';
  import { Badge } from '$lib/components/ui/badge';
  import { cn } from '$lib/utils';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import UserIcon from '@lucide/svelte/icons/user';
  import GiftIcon from '@lucide/svelte/icons/gift';
  import ScanLineIcon from '@lucide/svelte/icons/scan-line';
  import ChartColumnIcon from '@lucide/svelte/icons/chart-column';
  import MailIcon from '@lucide/svelte/icons/mail';
  import CheckIcon from '@lucide/svelte/icons/check';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  let steps = $derived([
    {
      icon: UserIcon,
      role: 'You play the guest',
      title: 'Sign up at the table',
      copy: 'Scan the VIP QR code, drop your details, and a welcome gift lands on your phone and in your inbox — a real text and a real email, sent for real.',
      href: `/${data.demoSlug}/vip`,
      done: data.progress !== 'none'
    },
    {
      icon: GiftIcon,
      role: 'Still the guest',
      title: 'Open your offer',
      copy: 'A unique one-time code with its own QR, hosted on a page only you can reach.',
      href: data.offerToken ? `/offer/${data.offerToken}` : null,
      done: data.progress === 'redeemed'
    },
    {
      icon: ScanLineIcon,
      role: 'Now play the staff',
      title: 'Redeem your own code',
      copy: 'Scan the offer QR with a second device, or just continue on this one. One tap to confirm — each code works exactly once.',
      href: data.offerCode ? `/redeem?code=${data.offerCode}` : null,
      done: data.progress === 'redeemed'
    },
    {
      icon: ChartColumnIcon,
      role: 'Finally, the owner',
      title: 'Watch it hit the dashboard',
      copy: 'Your signup and redemption land on the owner dashboard, on top of realistic sample numbers.',
      href: '/demo/dashboard',
      done: false
    }
  ]);

  let primary = $derived(
    data.progress === 'redeemed'
      ? { href: '/demo/dashboard', label: 'See the owner dashboard' }
      : data.progress === 'offer'
        ? { href: `/offer/${data.offerToken}`, label: 'Continue to your offer' }
        : { href: `/${data.demoSlug}/vip`, label: 'Start as the guest' }
  );
</script>

<Seo
  title="Live demo"
  description="Play guest, staff, and owner — the full CustomersFly loop for a fictional restaurant, in about three minutes."
/>

<div class="mx-auto w-full max-w-3xl px-4 py-12 sm:py-16">
  <div use:reveal class="flex flex-col items-center gap-5 text-center">
    <Badge variant="secondary" class="rounded-full px-3.5 py-1.5 text-[0.8rem] font-medium">
      The live demo &middot; fictional restaurant, real system
    </Badge>
    <h1
      class="font-display text-[clamp(2.4rem,6vw,3.6rem)] leading-[1.05] font-semibold tracking-tight text-balance"
    >
      Welcome to <em class="text-primary-ink italic">Trattoria Sole</em>.
    </h1>
    <p class="max-w-xl text-lg leading-relaxed text-pretty text-muted-foreground">
      Trattoria Sole isn't real — everything else is. In the next three minutes you'll play all
      three roles in the CustomersFly loop: the guest who signs up, the staff who redeems, and the
      owner who sees the results.
    </p>
    <Button
      href={primary.href}
      size="lg"
      class="h-12 rounded-full px-6 text-base shadow-lg shadow-primary/25"
    >
      {primary.label}
      <ArrowRightIcon />
    </Button>
    {#if data.progress === 'none'}
      <p class="text-sm text-muted-foreground/80">
        Use your real email and phone number — the welcome offer is a real email and a real text.
      </p>
    {/if}
  </div>

  <ol class="mt-14 flex flex-col gap-3">
    {#each steps as step, i (step.title)}
      {@const Icon = step.icon}
      {@const enabled = step.href !== null}
      <li use:reveal={i * 70}>
        <svelte:element
          this={enabled ? 'a' : 'div'}
          href={enabled ? step.href : undefined}
          class={cn(
            'group flex items-start gap-4 rounded-2xl border bg-card p-5 transition-colors',
            enabled ? 'hover:border-primary-ink/40' : 'opacity-60'
          )}
        >
          <div
            class={cn(
              'mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full',
              step.done ? 'bg-primary text-primary-foreground' : 'bg-primary/15 text-primary-ink'
            )}
          >
            {#if step.done}
              <CheckIcon class="size-5" />
            {:else}
              <Icon class="size-5" />
            {/if}
          </div>
          <div class="flex-1">
            <p class="text-xs font-semibold tracking-[0.12em] text-primary-ink uppercase">
              {i + 1}. {step.role}
            </p>
            <p class="mt-1 font-semibold">{step.title}</p>
            <p class="mt-1 text-sm leading-relaxed text-muted-foreground">{step.copy}</p>
          </div>
          {#if enabled}
            <ArrowRightIcon
              class="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-1"
            />
          {/if}
        </svelte:element>
      </li>
    {/each}
  </ol>

  <div use:reveal class="mt-10 flex items-center justify-center">
    <a
      href="/demo/messages"
      class="flex items-center gap-2 text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
    >
      <MailIcon class="size-4" />
      Sneak peek: the messages that send themselves
    </a>
  </div>
</div>

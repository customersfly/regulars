<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import { Button } from '$lib/components/ui/button';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import UserIcon from '@lucide/svelte/icons/user';
  import ScanLineIcon from '@lucide/svelte/icons/scan-line';
  import ChartColumnIcon from '@lucide/svelte/icons/chart-column';
  import SlideShell from './slide-shell.svelte';
  import type { SlideProps } from './slides';

  // Card, peach, lilac: the three blocks a light slide is allowed, in the
  // landing mock's order. Nothing here is lit; the button below is.
  const roles = [
    {
      icon: UserIcon,
      label: 'Guest',
      copy: 'sign up & get the offer',
      surface: 'bg-card shadow-hard'
    },
    {
      icon: ScanLineIcon,
      label: 'The link',
      copy: 'order like a returning guest',
      surface: 'bg-[var(--peach)]'
    },
    {
      icon: ChartColumnIcon,
      label: 'Owner',
      copy: 'watch it hit the dashboard',
      surface: 'bg-[var(--lilac)]'
    }
  ];

  let { index = 0 }: SlideProps = $props();
</script>

<SlideShell eyebrow="Try it live" {index}>
  {#snippet title()}
    Try it yourself, right now.
  {/snippet}
  {#snippet lede()}
    Sign up as a guest, use your own tracked ordering link, and watch the click land on the owner's
    dashboard. Real emails, real texts, about three minutes.
  {/snippet}

  <div class="flex flex-col gap-8">
    <ol class="grid gap-4 sm:grid-cols-3">
      {#each roles as { icon: Icon, label, copy, surface }, i (label)}
        <li
          use:reveal={200 + i * 100}
          class={[
            'flex flex-col justify-between gap-6 rounded-[2rem] p-6 sm:min-h-[15rem]',
            surface
          ]}
        >
          <div class="flex items-start justify-between">
            <Icon class="size-6" />
            <span
              class="font-display text-[clamp(3rem,5vw,4.5rem)] leading-[0.75]"
              aria-hidden="true"
            >
              {i + 1}
            </span>
          </div>
          <div>
            <h3 class="font-display text-[clamp(1.4rem,2vw,1.9rem)] leading-[0.95]">{label}</h3>
            <p class="mt-1.5 leading-[1.5]">{copy}</p>
          </div>
        </li>
      {/each}
    </ol>

    <!-- The one lit thing on this slide. -->
    <div use:reveal={520}>
      <Button href="/demo" variant="cta" size="cta">
        Open the live demo
        <ArrowRightIcon />
      </Button>
    </div>
  </div>
</SlideShell>

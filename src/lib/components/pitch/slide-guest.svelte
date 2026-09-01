<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import MailIcon from '@lucide/svelte/icons/mail';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import FakeQr from '$lib/components/landing/fake-qr.svelte';
  import { segments, septets, STOP_NOTICE } from '$lib/sms';
  import SlideShell from './slide-shell.svelte';
  import { GENERIC } from './prospects';
  import type { SlideProps } from './slides';

  let { prospect = null, index = 0 }: SlideProps = $props();
  const who = $derived(prospect ?? GENERIC);

  /**
   * The welcome text, at the length it actually sends at. Quoted rather than
   * re-assembled: `welcomeOfferSms` lives under `$lib/server` and a client
   * component cannot import it, and a second assembly here would be a second
   * answer to what the guest receives. The parts are in the order that template
   * puts them — brand lead, offer, code, tracked link, STOP notice — and the
   * link is a real `/go/{token}` length, which is what makes the count below
   * mean anything.
   *
   * The *count* is not quoted: `segments` is the same shared function the send
   * bills against (`$lib/sms`), so the number on the slide is the number on the
   * invoice.
   */
  const welcomeSms = $derived(
    `${who.name} VIP: Free tiramisu on your next order. Code: TIRAMISU customersfly.com/go/K3xQ8vLm ${STOP_NOTICE}`
  );
</script>

<!-- Declared outside <SlideShell>: a snippet written inside a component's tag
     becomes one of that component's props, and this one is a local helper. -->
{#snippet bullet(text: string)}
  <li class="flex items-start gap-3">
    <span class="mt-2.5 size-1.5 shrink-0 rounded-full bg-primary-ink"></span>
    <span>{text}</span>
  </li>
{/snippet}

<SlideShell eyebrow="What your guests see" {index} layout="split">
  {#snippet title()}
    A gift, not a newsletter.
  {/snippet}
  {#snippet lede()}
    The moment a guest joins, the gift is already on its way — by email and by text. Free tiramisu,
    an appetizer, whatever you choose.
  {/snippet}

  {#snippet aside()}
    <ul class="flex flex-col gap-3 text-muted-foreground">
      {@render bullet('Branded to your restaurant, sent the moment they join')}
      {@render bullet(
        'A promo code your own checkout honours, and a link that proves they used it'
      )}
      {@render bullet('No expiry date to miss — the offer waits until they are ready')}
      {@render bullet('One email reminder on day four if the link goes unused')}
    </ul>
  {/snippet}

  <!-- the two messages, at the size a guest reads them -->
  <div class="flex flex-col gap-4" aria-hidden="true">
    <div
      use:reveal={200}
      class="rounded-3xl border bg-card p-5 shadow-xl shadow-foreground/8 [--float-rotate:-1.5deg] sm:animate-float-slow"
    >
      <div class="flex items-center justify-between gap-3 pb-3">
        <p class="text-xs font-semibold">Welcome text</p>
        <p class="text-[0.7rem] text-muted-foreground">sent at signup</p>
      </div>
      <div
        class="rounded-2xl rounded-bl-md bg-primary/15 px-4 py-3 text-sm leading-relaxed text-pretty"
      >
        {welcomeSms}
      </div>
      <div class="mt-3 flex items-center justify-between border-t pt-3">
        <p class="text-[0.7rem] text-muted-foreground">
          {septets(welcomeSms)} of 160 characters
        </p>
        <p
          class="rounded-full bg-primary/15 px-2.5 py-0.5 text-[0.7rem] font-semibold text-primary-ink"
        >
          {segments(welcomeSms)} segment
        </p>
      </div>
    </div>

    <div
      use:reveal={280}
      class="rounded-3xl border bg-card p-5 shadow-xl shadow-foreground/8 [--float-rotate:1.5deg] sm:animate-float"
      style="animation-delay: -3s"
    >
      <div class="flex items-center gap-2 text-xs text-muted-foreground">
        <MailIcon class="size-3.5 text-primary-ink" />
        Welcome to the family, Sofia
      </div>
      <p class="mt-2.5 font-display text-lg font-semibold tracking-tight">
        Your gift: free tiramisu on your next order
      </p>
      <div
        class="mt-3.5 flex items-center gap-3.5 rounded-2xl border border-dashed border-primary-ink/35 bg-primary/10 p-3"
      >
        <FakeQr class="size-16 shrink-0 text-foreground" />
        <div>
          <p class="text-sm font-semibold">Order &amp; claim your gift &rarr;</p>
          <p class="mt-0.5 text-xs text-muted-foreground">
            Use code <span class="font-mono font-semibold tracking-wider">TIRAMISU</span> at checkout
          </p>
        </div>
      </div>
      <div class="mt-3.5 flex items-center gap-2.5 border-t pt-3.5">
        <CircleCheckIcon class="size-4 shrink-0 text-primary-ink" />
        <p class="text-xs text-muted-foreground">
          The tap on that link is what your dashboard counts — once, the first time.
        </p>
      </div>
    </div>
  </div>
</SlideShell>

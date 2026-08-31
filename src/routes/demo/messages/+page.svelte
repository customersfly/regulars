<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import DemoStepper from '$lib/components/demo/demo-stepper.svelte';
  import MailFrame from '$lib/components/demo/mail-frame.svelte';
  import SmsPreview from '$lib/components/messages/sms-preview.svelte';
  import { reveal } from '$lib/actions/reveal';
  import { cn } from '$lib/utils';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import MailIcon from '@lucide/svelte/icons/mail';
  import MessageCircleIcon from '@lucide/svelte/icons/message-circle';
  import SendIcon from '@lucide/svelte/icons/send';
  import EyeIcon from '@lucide/svelte/icons/eye';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  // Where this page hands off to. It is the walkthrough's second beat, so the
  // button is the third beat — not the dashboard, which was the old page's
  // only exit and skipped a step.
  let next = $derived(
    data.clicked
      ? { href: '/demo/dashboard', label: 'See the owner dashboard' }
      : data.offerToken
        ? { href: `/go/${data.offerToken}`, label: 'Use your ordering link' }
        : { href: `/${data.demoSlug}/vip`, label: 'Start as the guest' }
  );
</script>

<Seo
  title="Automated messages"
  description="Preview the welcome text and the follow-up emails CustomersFly sends automatically."
/>

<DemoStepper step={2} done={data.hasOffer ? 1 : 0} />

<div class="mx-auto w-full max-w-4xl px-4 py-10 sm:py-14">
  <div use:reveal class="max-w-2xl">
    <p class="text-xs font-semibold tracking-[0.22em] text-primary-ink uppercase">
      Step 2 &middot; still the guest
    </p>
    <h1
      class="mt-3 font-display text-[clamp(2rem,5vw,3rem)] leading-[1.05] font-semibold tracking-tight text-balance"
    >
      Three messages, and you send none of them.
    </h1>
    <p class="mt-4 text-lg leading-relaxed text-pretty text-muted-foreground">
      {#if data.sample}
        This is what {data.restaurantName} sends a guest who joins — rendered right now by the same
        template functions that send the real thing. Sign up and these become yours, with your own
        tracked link inside.
      {:else}
        Here is what {data.restaurantName} has sent you, {data.name}, and what would follow if you
        were a real guest — every one of them rendered by the same template functions the real send
        calls.
      {/if}
    </p>
  </div>

  <ol class="mt-12 flex flex-col">
    {#each data.stages as stage, i (stage.id)}
      <li use:reveal={i * 60} class="relative flex gap-4 pb-10 last:pb-0 sm:gap-6">
        <!-- One connector per stage, skipped on the last, so the spine can only
             ever run between two dots rather than off the end of the clock. -->
        {#if i < data.stages.length - 1}
          <div
            class="absolute top-10 bottom-0 left-4 w-px -translate-x-1/2 bg-border sm:left-4.5"
            aria-hidden="true"
          ></div>
        {/if}
        <span
          class={cn(
            'relative z-10 mt-1 flex size-8 shrink-0 items-center justify-center rounded-full sm:size-9',
            stage.live
              ? 'bg-primary text-primary-foreground shadow-sm shadow-primary/30'
              : 'border border-dashed bg-card text-muted-foreground'
          )}
        >
          {#if stage.live}
            <SendIcon class="size-4" />
          {:else}
            <EyeIcon class="size-4" />
          {/if}
        </span>

        <div class="min-w-0 flex-1">
          <p class="text-[0.7rem] font-semibold tracking-[0.18em] text-primary-ink uppercase">
            {stage.when}
          </p>
          <div class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-2">
            <h2 class="font-display text-2xl font-semibold tracking-tight">{stage.label}</h2>
            <span
              class={cn(
                'rounded-full px-2.5 py-0.5 text-[0.7rem] font-semibold',
                stage.live
                  ? 'bg-primary/15 text-primary-ink'
                  : 'bg-muted text-muted-foreground'
              )}
            >
              <!-- The demo sends the welcome pair and nothing else (functional
                   spec §8). Saying so on each card is the difference between a
                   preview and a promise. -->
              {stage.live
                ? data.sample
                  ? 'Really sent, at signup'
                  : 'Really sent — check your phone'
                : 'Preview only — never sent in the demo'}
            </span>
          </div>
          {#if stage.condition}
            <p class="mt-2 text-sm leading-relaxed text-pretty text-muted-foreground">
              {stage.condition}
            </p>
          {/if}

          <div class="mt-5 grid gap-5 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)] lg:gap-6">
            <div class="flex flex-col gap-3">
              <p class="flex items-center gap-2 text-sm font-semibold">
                <MessageCircleIcon class="size-4 text-primary-ink" />
                By text
              </p>
              {#if stage.sms}
                <SmsPreview
                  restaurantName={data.restaurantName}
                  body={stage.sms.body}
                  segments={stage.sms.segments}
                  live={stage.sms.live}
                />
              {:else}
                <p
                  class="rounded-2xl border border-dashed bg-muted/40 px-4 py-5 text-sm leading-relaxed text-pretty text-muted-foreground"
                >
                  {stage.smsOff}
                </p>
              {/if}
            </div>

            <div class="flex flex-col gap-3">
              <p class="flex items-center gap-2 text-sm font-semibold">
                <MailIcon class="size-4 text-primary-ink" />
                By email
              </p>
              <MailFrame from={data.restaurantName} subject={stage.email.subject}>
                <iframe
                  title="Email preview: {stage.email.subject}"
                  srcdoc={stage.email.html}
                  sandbox=""
                  class="h-130 w-full bg-white"
                ></iframe>
              </MailFrame>
            </div>
          </div>
        </div>
      </li>
    {/each}
  </ol>

  <div
    use:reveal
    class="mt-4 flex flex-col items-center gap-4 rounded-3xl border bg-card px-6 py-9 text-center"
  >
    <p class="max-w-lg text-sm leading-relaxed text-pretty text-muted-foreground">
      Nobody at the restaurant writes, schedules or remembers any of this. The welcome pair goes out
      at signup; the two follow-ups are picked up by an hourly job that checks whether the link has
      been used yet.
    </p>
    <a
      href={next.href}
      class="group inline-flex h-12 items-center gap-2.5 rounded-full bg-primary pr-2 pl-6 text-base font-semibold text-primary-foreground shadow-lg shadow-primary/25 transition-all hover:-translate-y-0.5 hover:shadow-xl"
    >
      {next.label}
      <span
        class="flex size-8 items-center justify-center rounded-full bg-primary-foreground/15 transition-transform duration-300 group-hover:translate-x-0.5"
      >
        <ArrowRightIcon class="size-4" />
      </span>
    </a>
  </div>
</div>

<script lang="ts">
  import Seo from '#lib/components/seo.svelte';
  import DemoStepper from '#lib/components/demo/demo-stepper.svelte';
  import MailFrame from '#lib/components/demo/mail-frame.svelte';
  import EmailPreview from '#lib/components/messages/email-preview.svelte';
  import SmsPreview from '#lib/components/messages/sms-preview.svelte';
  import { Badge } from '#lib/components/ui/badge/index.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import MailIcon from '@lucide/svelte/icons/mail';
  import { offerPath, signupPath } from '#lib/guest-links.js';
  import { STEPS_DONE } from '#lib/components/demo/steps.js';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  /** Which of the later stages' emails a phone reader has opened. */
  let openedEmail = $state<Record<string, boolean>>({});

  // Where this page hands off to. It is the walkthrough's second beat, so the
  // button is the third beat, not the dashboard, which was the old page's
  // only exit and skipped a step.
  let next = $derived(
    data.progress === 'used'
      ? { href: '/demo/dashboard', label: 'See the owner dashboard' }
      : data.offerToken
        ? { href: offerPath(data.offerToken), label: 'Pick your gift' }
        : { href: signupPath(data.demoSlug), label: 'Start as the guest' }
  );
</script>

<Seo
  title="Automated messages"
  description="Preview the welcome text and the follow-up emails CustomersFly sends automatically."
  noindex
/>

<DemoStepper step={2} done={STEPS_DONE[data.progress]} />

<div class="mx-auto w-full max-w-6xl px-6 py-10 sm:py-14">
  <h1 class="font-display text-[clamp(2.25rem,5.5vw,4rem)] leading-[0.9] text-balance">
    Three messages, and you send none of them.
  </h1>
  <p class="mt-5 max-w-2xl text-lg leading-relaxed text-pretty text-muted-foreground">
    {#if data.sample}
      This is what {data.restaurantName} sends a guest who joins, word for word what a real guest gets.
      Sign up and these become yours, with your own tracked link inside.
    {:else}
      Here is what {data.restaurantName} has sent you, {data.name}, and what would follow if you
      were a real guest, word for word what a real guest gets.
    {/if}
  </p>

  <ol class="mt-10">
    {#each data.stages as stage, i (stage.id)}
      <li
        class="grid grid-cols-[minmax(0,1fr)] gap-6 border-t-2 border-border py-7 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] lg:gap-8"
      >
        <div class="flex flex-col items-start gap-2">
          <p class="text-caption leading-relaxed text-pretty text-muted-foreground">{stage.when}</p>
          <h2 class="text-2xl font-bold tracking-tight">{stage.label}</h2>
          <!-- The demo sends the welcome pair and nothing else; each row says which. -->
          <Badge
            class={[
              'py-1',
              stage.live ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground'
            ]}
          >
            {stage.live
              ? data.sample
                ? 'Really sent, at signup'
                : 'Really sent: check your phone'
              : 'Preview only'}
          </Badge>
          {#if !stage.live || stage.condition}
            <p class="text-caption leading-relaxed text-pretty text-muted-foreground">
              {#if !stage.live}Never sent in the demo.{/if}
              {stage.condition ?? ''}
            </p>
          {/if}
        </div>

        <div
          class="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:gap-6"
        >
          <div class="flex flex-col gap-3">
            <p class="text-caption text-muted-foreground">By text</p>
            {#if stage.sms}
              <SmsPreview
                restaurantName={data.restaurantName}
                body={stage.sms.body}
                segments={stage.sms.segments}
                live={stage.sms.live}
              />
            {:else}
              <p
                class="rounded-3xl border-2 border-dashed border-border px-4 py-5 text-caption leading-relaxed text-pretty text-muted-foreground"
              >
                {stage.smsOff}
              </p>
            {/if}
          </div>

          <div class="flex flex-col gap-3">
            <p class="text-caption text-muted-foreground">By email</p>
            <!-- On a phone only the first stage's email is open: three
                 320px frames made this page 4,500px of white boxes painting
                 in. The later two are one tap away, and always open from
                 `sm` up, where the frames sit beside their texts. -->
            {#if i > 0 && !openedEmail[stage.id]}
              <Button
                variant="cta-outline"
                size="cta-sm"
                class="self-start sm:hidden"
                onclick={() => (openedEmail[stage.id] = true)}
              >
                <MailIcon />
                Show the email<span class="sr-only">: {stage.email.subject}</span>
              </Button>
            {/if}
            <div class={i > 0 && !openedEmail[stage.id] ? 'max-sm:hidden' : undefined}>
              <MailFrame from={data.restaurantName} subject={stage.email.subject}>
                <EmailPreview
                  subject={stage.email.subject}
                  html={stage.email.html}
                  class="h-80 sm:h-130"
                />
              </MailFrame>
            </div>
          </div>
        </div>
      </li>
    {/each}
  </ol>

  <div
    class="mt-6 flex flex-col items-start gap-5 rounded-4xl bg-foreground px-6 py-7 text-background sm:flex-row sm:items-center sm:justify-between sm:gap-8 sm:px-8"
  >
    <p class="max-w-[60ch] leading-relaxed text-pretty">
      Nobody at the restaurant writes, schedules or remembers any of this. The welcome pair goes out
      at signup. The nudge follows only while the link is unused, and the review request only after
      it is tapped.
    </p>
    <!-- The walkthrough's next step is the lamp; the conversation is the quiet door beside it,
         as on the landing page's charcoal blocks. -->
    <div class="flex shrink-0 flex-col items-start gap-3 max-sm:w-full sm:items-end">
      <Button href={next.href} variant="cta" size="cta" class="max-sm:w-full">
        {next.label}
        <ArrowRightIcon />
      </Button>
      <a
        href="/contact"
        class="text-sm font-bold underline decoration-2 underline-offset-4 hover:decoration-primary"
      >
        Talk to us about your restaurant
      </a>
    </div>
  </div>
</div>

<script lang="ts">
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import type { ActionData, PageData } from './$types';
  import type { SubmitFunction } from '@sveltejs/kit';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as InputOTP from '$lib/components/ui/input-otp';
  import Seo from '$lib/components/seo.svelte';
  import SignInArt from '$lib/components/login/sign-in-art.svelte';
  import { CONTACT_EMAIL } from '$lib/constants';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import MailIcon from '@lucide/svelte/icons/mail';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import RotateCcwIcon from '@lucide/svelte/icons/rotate-ccw';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  // The code's real lifetime, carried over by the load rather than written out
  // here — the clock beside the entry has to be the one the server keeps. The
  // countdown and the resend pause are both cosmetic: the server's expiry and
  // its three rate limits are what actually hold. They earn their place by
  // telling the reader whether to keep waiting or start again.
  let expiryMs = $derived(data.codeExpirySeconds * 1000);
  let expiryMinutes = $derived(Math.round(data.codeExpirySeconds / 60));
  const RESEND_COOLDOWN_MS = 30_000;

  let submitting = $state(false);
  let code = $state('');
  let codeForm = $state<HTMLFormElement | null>(null);
  // When the last code was actually sent. Kept here rather than derived from
  // `form`, because a mistyped code re-renders the same step and must not
  // restart a clock the server never restarted.
  let sentAt = $state(0);
  let now = $state(0);

  // The server tells us which step to render. 'code' means a sign-in code has
  // been sent (or was sent and mistyped); anything else is the starting form.
  let onCodeStep = $derived(form?.step === 'code');
  let redirectTo = $derived(page.url.searchParams.get('redirect') ?? '');

  let elapsed = $derived(sentAt ? now - sentAt : 0);
  let remaining = $derived(sentAt ? Math.max(0, expiryMs - elapsed) : expiryMs);
  let expired = $derived(sentAt > 0 && remaining === 0);
  let resendIn = $derived(
    sentAt ? Math.max(0, Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000)) : 0
  );
  let clock = $derived.by(() => {
    const total = Math.ceil(remaining / 1000);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  });

  $effect(() => {
    if (!onCodeStep) return;
    now = Date.now();
    const id = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(id);
  });

  // A send that worked starts both clocks; a send that failed (rate limit,
  // provider) leaves them where they were.
  const onSend: SubmitFunction = () => {
    submitting = true;
    return async ({ result, update }) => {
      submitting = false;
      if (result.type === 'success') {
        sentAt = Date.now();
        code = '';
      }
      await update();
    };
  };

  // A rejected code is cleared rather than left in the slots: it is wrong, and
  // leaving it there means the next keystroke lands on a full field.
  const onVerify: SubmitFunction = () => {
    submitting = true;
    return async ({ result, update }) => {
      submitting = false;
      if (result.type === 'failure') code = '';
      await update();
    };
  };
</script>

<Seo title="Sign in" description="Sign in to your CustomersFly dashboard." noindex />

<div class="flex flex-1 flex-col lg:flex-row">
  <SignInArt step={onCodeStep ? 'code' : 'email'} />

  <div class="paper relative flex flex-1 flex-col px-6 pt-4 pb-8 sm:px-10 lg:py-10">
    <div class="flex flex-1 items-center justify-center py-10 sm:py-14">
      <div class="w-full max-w-sm">
        {#if onCodeStep}
          <p class="text-[0.7rem] font-semibold tracking-[0.22em] text-primary-ink uppercase">
            Step two of two
          </p>
          <h1
            class="mt-3 font-display text-[2.2rem] leading-[0.95] font-semibold tracking-tight sm:text-[2.6rem]"
          >
            Check your inbox.
          </h1>
          <p class="mt-4 text-[0.95rem] leading-relaxed text-pretty text-muted-foreground">
            If <span class="font-medium text-foreground">{form?.email}</span> has an account, a
            six-digit code is on its way. It expires in {expiryMinutes} minutes.
          </p>

          <form
            method="post"
            action="?/verifyOtp"
            bind:this={codeForm}
            use:enhance={onVerify}
            class="mt-8"
          >
            <input type="hidden" name="email" value={form?.email ?? ''} />
            <input type="hidden" name="redirect" value={redirectTo} />

            <!-- The docket. A six-digit code printed on a ticket, torn across
                 the middle — the same object the panel beside it hangs on a
                 spike, which is the whole conceit of this page: the owner is
                 signing in the way their guests are signed up. -->
            <div class="docket rounded-3xl border bg-card shadow-xl shadow-foreground/8">
              <div class="flex items-baseline justify-between gap-3 px-5 pt-4 pb-3">
                <span class="text-[0.6rem] font-semibold tracking-[0.22em] uppercase">
                  Sign-in code
                </span>
                <span
                  class={[
                    'text-[0.65rem] tabular-nums',
                    expired ? 'font-semibold text-destructive' : 'text-muted-foreground'
                  ]}
                >
                  {expired ? 'Expired' : `Expires in ${clock}`}
                </span>
              </div>

              <div class="tear" aria-hidden="true">
                <span class="notch -left-2"></span>
                <span class="notch -right-2"></span>
              </div>

              <div class="flex justify-center px-4 py-6">
                <InputOTP.Root
                  maxlength={6}
                  name="otp"
                  bind:value={code}
                  autocomplete="one-time-code"
                  inputmode="numeric"
                  aria-label="Six-digit sign-in code"
                  disabled={submitting}
                  onComplete={() => codeForm?.requestSubmit()}
                  class="gap-3"
                >
                  {#snippet children({ cells })}
                    <InputOTP.Group>
                      {#each cells.slice(0, 3) as cell (cell)}
                        <InputOTP.Slot
                          {cell}
                          class="size-12 border-foreground/20 bg-background font-display text-2xl
                          font-semibold first:rounded-l-2xl last:rounded-r-2xl sm:size-13"
                        />
                      {/each}
                    </InputOTP.Group>
                    <InputOTP.Separator class="text-primary-ink/70">
                      <span class="text-base leading-none">&#10022;</span>
                    </InputOTP.Separator>
                    <InputOTP.Group>
                      {#each cells.slice(3, 6) as cell (cell)}
                        <InputOTP.Slot
                          {cell}
                          class="size-12 border-foreground/20 bg-background font-display text-2xl
                          font-semibold first:rounded-l-2xl last:rounded-r-2xl sm:size-13"
                        />
                      {/each}
                    </InputOTP.Group>
                  {/snippet}
                </InputOTP.Root>
              </div>

              <div class="tear" aria-hidden="true">
                <span class="notch -left-2"></span>
                <span class="notch -right-2"></span>
              </div>

              <p
                class="px-5 py-3 text-center text-[0.6rem] tracking-[0.15em] text-muted-foreground uppercase"
              >
                Paste it and it fills itself
              </p>
            </div>

            {#if form?.message}
              <p
                class="mt-5 flex items-start gap-2.5 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
              >
                <CircleAlertIcon class="mt-0.5 size-4 shrink-0" />
                {form.message}
              </p>
            {/if}

            <Button
              type="submit"
              size="lg"
              class="mt-6 h-13 w-full rounded-full text-base shadow-lg shadow-primary/25"
              disabled={submitting}
            >
              {#if submitting}
                <Spinner />
              {/if}
              Sign in
            </Button>
          </form>

          <form method="post" action="?/sendOtp" use:enhance={onSend} class="mt-4 text-center">
            <input type="hidden" name="email" value={form?.email ?? ''} />
            <Button
              type="submit"
              variant="ghost"
              size="sm"
              class="rounded-full"
              disabled={submitting || resendIn > 0}
            >
              <RotateCcwIcon />
              {resendIn > 0 ? `Send a new code in ${resendIn}s` : 'Send a new code'}
            </Button>
          </form>
        {:else}
          <p class="text-[0.7rem] font-semibold tracking-[0.22em] text-primary-ink uppercase">
            Owner &amp; admin sign-in
          </p>
          <h1
            class="mt-3 font-display text-[2.2rem] leading-[0.95] font-semibold tracking-tight sm:text-[2.6rem]"
          >
            Your
            <span class="relative inline-block whitespace-nowrap">
              <em class="text-primary-ink italic">regulars</em>
              <!-- The landing page underlines this same word with this same
                   stroke. Continuity is the point: an owner arriving from the
                   site should land somewhere that is obviously still us. -->
              <svg
                class="absolute -bottom-2.5 left-0 w-full sm:-bottom-2"
                height="12"
                viewBox="0 0 160 12"
                fill="none"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path
                  class="animate-draw text-primary"
                  style="--draw-length: 166; stroke-dasharray: 166"
                  d="M3 8C31 3 70 2 103 4.6C124 6.2 142 8 157 4.4"
                  stroke="currentColor"
                  stroke-width="4.5"
                  stroke-linecap="round"
                />
              </svg>
            </span>
            are waiting.
          </h1>
          <p class="mt-5 text-[0.95rem] leading-relaxed text-pretty text-muted-foreground">
            Sign in to see this week's signups and the gifts your guests used. We'll email you a
            six-digit code — there's no password to remember.
          </p>

          <form method="post" action="?/sendOtp" use:enhance={onSend} class="mt-8">
            <label
              for="owner-email"
              class="text-[0.7rem] font-semibold tracking-[0.18em] text-muted-foreground uppercase"
            >
              Email
            </label>
            <div class="relative mt-2">
              <MailIcon
                class="pointer-events-none absolute top-1/2 left-4 size-4.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id="owner-email"
                name="email"
                type="email"
                autocomplete="email"
                placeholder="you@yourrestaurant.com"
                required
                value={form?.email ?? ''}
                class="h-13 rounded-2xl border-foreground/12 bg-card pl-11 text-base shadow-sm md:text-base"
              />
            </div>

            {#if form?.message}
              <p
                class="mt-4 flex items-start gap-2.5 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
              >
                <CircleAlertIcon class="mt-0.5 size-4 shrink-0" />
                {form.message}
              </p>
            {/if}

            <Button
              type="submit"
              size="lg"
              class="group mt-5 h-13 w-full justify-between rounded-full pr-2 pl-6 text-base shadow-lg shadow-primary/25"
              disabled={submitting}
            >
              <span class="flex items-center gap-2">
                {#if submitting}
                  <Spinner />
                {/if}
                Email me a sign-in code
              </span>
              <span
                class="flex size-9 items-center justify-center rounded-full bg-primary-foreground/15 transition-transform duration-300 group-hover:translate-x-0.5"
              >
                <ArrowRightIcon class="size-4" />
              </span>
            </Button>
          </form>

          <p class="mt-8 border-t pt-6 text-sm text-muted-foreground">
            Not a client yet?
            <a href="/demo" class="font-medium text-foreground underline underline-offset-4"
              >Walk the live demo</a
            > — three minutes, no account.
          </p>
        {/if}
      </div>
    </div>

    <!-- The footer is gone on this route, so the two links a sign-in page owes
         a reader live here instead. -->
    <p
      class="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[0.7rem] text-muted-foreground lg:justify-start"
    >
      <a href="/terms" class="underline-offset-4 hover:underline">Terms</a>
      <a href="/privacy" class="underline-offset-4 hover:underline">Privacy</a>
      <a href="mailto:{CONTACT_EMAIL}" class="underline-offset-4 hover:underline">
        {CONTACT_EMAIL}
      </a>
    </p>
  </div>
</div>

<style>
  /* The form's half is paper too, but themed rather than pinned: a dark-mode
     owner gets a dark form. Only the panel beside it is fixed. */
  .paper {
    background-color: var(--background);
    background-image:
      radial-gradient(100% 55% at 50% -5%, oklch(0.8 0.152 78 / 0.12), transparent 60%),
      radial-gradient(80% 70% at 100% 100%, oklch(0.5632 0.1206 66 / 0.07), transparent 60%);
  }

  /* The tear across the docket: a dashed rule with a punched half-circle at
     each end, the two together being what makes a rectangle read as a ticket.
     The notches are filled with the page ground, not the card's, because that
     is what a hole shows. */
  .tear {
    position: relative;
    height: 0;
    border-top: 1px dashed var(--border);
  }

  .notch {
    position: absolute;
    top: 50%;
    height: 1rem;
    width: 1rem;
    border: 1px solid var(--border);
    border-radius: 9999px;
    background-color: var(--background);
    transform: translateY(-50%);
  }

  /* Clipped so the notches cannot spill past the card's own rounded edge. */
  .docket {
    overflow: hidden;
  }
</style>

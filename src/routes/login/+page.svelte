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
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import RotateCcwIcon from '@lucide/svelte/icons/rotate-ccw';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  // The server's number, never written here. The countdown and the resend
  // pause are cosmetic; the server's expiry and rate limits are what hold.
  let expiryMs = $derived(data.codeExpirySeconds * 1000);
  let expiryMinutes = $derived(Math.round(data.codeExpirySeconds / 60));
  const RESEND_COOLDOWN_MS = 30_000;

  let submitting = $state(false);
  let code = $state('');
  let codeForm = $state<HTMLFormElement | null>(null);
  // Page state, not derived from `form`: a mistyped code re-renders the same
  // step and must not restart a clock the server never restarted.
  let sentAt = $state(0);
  let now = $state(0);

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

  // Only a send that worked starts the clocks.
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

  // A rejected code is cleared, or the next keystroke lands on a full field.
  const onVerify: SubmitFunction = () => {
    submitting = true;
    return async ({ result, update }) => {
      submitting = false;
      if (result.type === 'failure') code = '';
      await update();
    };
  };

  // The six slots sit on the lamp, and the lamp is the same amber in both
  // themes, so the slots are pinned too: `bg-card` would turn them charcoal on
  // charcoal in the dark. The literals are the light palette's `--card` and
  // `--foreground`. `border` beats the joined group's `border-y border-r`, and
  // the radius is restated for the first and last cell.
  const SLOT =
    'h-14 w-11 rounded-[0.875rem] border-2 border-primary-foreground/25 font-display text-2xl ' +
    'bg-[oklch(0.99_0.005_80)] text-[oklch(0.24_0.012_60)] first:rounded-l-[0.875rem] ' +
    'last:rounded-r-[0.875rem] data-[active=true]:border-primary-foreground ' +
    'sm:h-17 sm:w-14 sm:text-3xl dark:bg-[oklch(0.99_0.005_80)]';
</script>

<Seo title="Sign in" description="Sign in to your CustomersFly dashboard." noindex />

<div class="flex flex-1 flex-col lg:flex-row">
  <SignInArt step={onCodeStep ? 'code' : 'email'} />

  <div class="flex flex-1 flex-col bg-background px-6 pt-10 pb-8 sm:px-10 lg:px-14 lg:py-12">
    <!-- Top-aligned on a phone, where the panel above already took the top of
         the screen; centred once the panel is the column beside it. -->
    <div class="flex flex-1 items-start lg:items-center">
      <div class="w-full max-w-lg">
        {#if onCodeStep}
          <h1 class="font-display text-4xl sm:text-5xl lg:text-6xl">Check your inbox.</h1>
          <p class="mt-5 max-w-[46ch] text-[0.9375rem] leading-relaxed text-muted-foreground">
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

            <!-- The one lit thing on this screen: the code itself. -->
            <div class="rounded-xl bg-primary p-5 text-primary-foreground sm:p-6">
              <div class="flex items-baseline justify-between gap-3 text-[0.8125rem] font-bold">
                <span>Sign-in code</span>
                <span class="tabular-nums">
                  {expired ? 'Expired' : `Expires in ${clock}`}
                </span>
              </div>

              <div class="mt-4 flex justify-center sm:justify-start">
                <InputOTP.Root
                  maxlength={6}
                  name="otp"
                  bind:value={code}
                  autocomplete="one-time-code"
                  inputmode="numeric"
                  aria-label="Six-digit sign-in code"
                  disabled={submitting}
                  onComplete={() => codeForm?.requestSubmit()}
                  class="gap-2"
                >
                  {#snippet children({ cells })}
                    <InputOTP.Group class="gap-2">
                      {#each cells.slice(0, 3) as cell (cell)}
                        <InputOTP.Slot {cell} class={SLOT} />
                      {/each}
                    </InputOTP.Group>
                    <InputOTP.Separator>
                      <span class="block h-1 w-3 rounded-full bg-primary-foreground"></span>
                    </InputOTP.Separator>
                    <InputOTP.Group class="gap-2">
                      {#each cells.slice(3, 6) as cell (cell)}
                        <InputOTP.Slot {cell} class={SLOT} />
                      {/each}
                    </InputOTP.Group>
                  {/snippet}
                </InputOTP.Root>
              </div>

              <p class="mt-4 text-[0.8125rem]">Paste it and it fills itself</p>
            </div>

            {#if form?.message}
              <p
                class="mt-5 flex items-start gap-2.5 rounded-xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
              >
                <CircleAlertIcon class="mt-0.5 size-4 shrink-0" />
                {form.message}
              </p>
            {/if}

            <div class="mt-6 flex flex-wrap items-center gap-3">
              <!-- Charcoal, not the lamp: the card above is already lit. The
                   text override keeps a second amber off this screen. -->
              <Button
                type="submit"
                variant="cta-inverse"
                size="cta-sm"
                class="text-background dark:text-background"
                disabled={submitting}
              >
                {#if submitting}
                  <Spinner />
                {/if}
                Sign in
              </Button>

              <Button
                type="submit"
                form="resend-code"
                variant="outline"
                size="cta-sm"
                class="rounded-[0.875rem] border-2 font-bold"
                disabled={submitting || resendIn > 0}
              >
                <RotateCcwIcon />
                {resendIn > 0 ? `Send a new code in ${resendIn}s` : 'Send a new code'}
              </Button>
            </div>
          </form>

          <!-- Its own form, laid out by the row above through `form=`: a nested
               form would not submit, and a second row would read as a second step. -->
          <form id="resend-code" method="post" action="?/sendOtp" use:enhance={onSend}>
            <input type="hidden" name="email" value={form?.email ?? ''} />
          </form>
        {:else}
          <h1 class="font-display text-4xl sm:text-5xl lg:text-6xl">Your regulars are waiting.</h1>
          <p class="mt-5 max-w-[44ch] text-[0.9375rem] leading-relaxed text-muted-foreground">
            Sign in to see this week's signups and the gifts your guests used. We'll email you a
            six-digit code. There's no password to remember.
          </p>

          <form method="post" action="?/sendOtp" use:enhance={onSend} class="mt-8 max-w-md">
            <label for="owner-email" class="text-sm font-medium">Email</label>
            <Input
              id="owner-email"
              name="email"
              type="email"
              autocomplete="email"
              placeholder="you@yourrestaurant.com"
              required
              value={form?.email ?? ''}
              aria-invalid={form?.message ? 'true' : undefined}
              class="mt-2 min-h-12 rounded-xl border-2 border-card bg-card px-3.5 text-base
              aria-invalid:border-destructive md:text-base"
            />

            {#if form?.message}
              <p class="mt-2 flex items-start gap-2 text-sm text-destructive">
                <CircleAlertIcon class="mt-0.5 size-4 shrink-0" />
                {form.message}
              </p>
            {/if}

            <Button
              type="submit"
              variant="cta"
              size="cta"
              class="mt-5 w-full sm:w-auto"
              disabled={submitting}
            >
              {#if submitting}
                <Spinner />
              {/if}
              Email me a sign-in code
              <ArrowRightIcon />
            </Button>
          </form>

          <p class="mt-8 text-sm text-muted-foreground">
            Not a client yet?
            <a href="/demo" class="font-medium text-primary-ink underline underline-offset-4"
              >Walk the live demo</a
            >. Three minutes, no account.
          </p>
        {/if}
      </div>
    </div>

    <!-- This route has no footer, so the legal links live here. -->
    <p
      class="mt-10 flex flex-wrap items-center gap-x-5 gap-y-1 text-[0.8125rem] text-muted-foreground"
    >
      <a href="/terms" class="underline-offset-4 hover:underline">Terms</a>
      <a href="/privacy" class="underline-offset-4 hover:underline">Privacy</a>
      <a href="mailto:{CONTACT_EMAIL}" class="underline-offset-4 hover:underline">
        {CONTACT_EMAIL}
      </a>
    </p>
  </div>
</div>

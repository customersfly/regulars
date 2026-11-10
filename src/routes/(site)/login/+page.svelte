<script lang="ts">
  import { enhance, type SubmitFunction } from '$app/forms';
  import { page } from '$app/state';
  import { tick } from 'svelte';
  import type { ActionData, PageData } from './$types';
  import { Button } from '#lib/components/ui/button/index.js';
  import { Input } from '#lib/components/ui/input/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import * as InputOTP from '#lib/components/ui/input-otp/index.js';
  import Seo from '#lib/components/seo.svelte';
  import SignInArt from '#lib/components/login/sign-in-art.svelte';
  import { CONTACT_EMAIL } from '#lib/constants.js';
  import { countdown } from '#lib/redeem-window.js';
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
  // "Use a different email" steps back without a request; the next send clears it.
  let changingEmail = $state(false);
  // Set by a resend that worked, so the status line can say the new code is out.
  let resent = $state(false);

  let onCodeStep = $derived(form?.step === 'code' && !changingEmail);
  // The server's echo first: a form posted before this script loaded reloads
  // the page at the action's URL, which no longer carries `?redirect=`.
  let redirectTo = $derived(form?.redirect || (page.url.searchParams.get('redirect') ?? ''));
  // Which input a refusal is about, if any; one about the request itself (a
  // limit) leaves the field valid and is an alert above the button.
  let emailRefusal = $derived(form?.step === 'email' && !changingEmail ? form : null);
  let emailInvalid = $derived(emailRefusal?.field === 'email' ? true : undefined);
  let codeInvalid = $derived(form?.field === 'code' ? true : undefined);

  let elapsed = $derived(sentAt ? now - sentAt : 0);
  let remaining = $derived(sentAt ? Math.max(0, expiryMs - elapsed) : expiryMs);
  let expired = $derived(sentAt > 0 && remaining === 0);
  let resendIn = $derived(
    sentAt ? Math.max(0, Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000)) : 0
  );
  // The offer page's countdown format, rounded up so "0:00" means expired.
  let clock = $derived(countdown(remaining));
  // Spoken once when it changes; the clock itself is not a live region.
  let codeStatus = $derived(
    expired
      ? 'Expired. Send a new code.'
      : resent
        ? `A new code is on its way to ${form?.email}.`
        : ''
  );

  $effect(() => {
    if (!onCodeStep) return;
    now = Date.now();
    const id = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(id);
  });

  // Only a request the server took starts the clocks. The button stays busy through
  // `update()`, which is where the step actually changes.
  const onSend: SubmitFunction = () => {
    submitting = true;
    const again = onCodeStep;
    return async ({ result, update }) => {
      if (result.type === 'success') {
        sentAt = Date.now();
        code = '';
      }
      resent = again && result.type === 'success';
      // Nothing this page loads changes when a code goes out, so the step
      // switches without a second round trip.
      await update({ refreshAll: false, navigate: false });
      changingEmail = false;
      submitting = false;
      await tick();
      // Focus follows the result: the code's first slot once a code is out, the
      // address when it is the address that is wrong. A refusal about the
      // request (a limit) leaves focus on the button, beside its alert.
      if (result.type === 'success') focusById('login-code');
      else if (result.type === 'failure' && result.data?.field === 'email') {
        focusById('owner-email');
      }
    };
  };

  // A rejected code is cleared, or the next keystroke lands on a full field.
  const onVerify: SubmitFunction = () => {
    submitting = true;
    resent = false;
    return async ({ result, update }) => {
      if (result.type === 'failure') code = '';
      await update({ navigate: false });
      // A good code leaves for the dashboard; the button stays busy until it is gone.
      if (result.type !== 'redirect') submitting = false;
      await tick();
      // A wrong code goes back to the emptied slots, where its error describes them.
      if (result.type === 'failure') focusById('login-code');
    };
  };

  function focusById(id: string) {
    document.getElementById(id)?.focus();
  }

  async function useDifferentEmail() {
    changingEmail = true;
    resent = false;
    sentAt = 0;
    await tick();
    const field = document.getElementById('owner-email');
    if (field instanceof HTMLInputElement) {
      field.focus();
      field.select();
    }
  }

  // The six slots sit on the lamp, and the lamp is the same amber in both
  // themes, so the slots are pinned too: `bg-card` would turn them charcoal on
  // charcoal in the dark. The literals are the light palette's `--card` and
  // `--foreground`. `border` beats the joined group's `border-y border-r`, and
  // the radius is restated for the first and last cell. Narrower on a phone,
  // so the tile fits 375px, and narrower again under 360px, so it fits 320.
  const SLOT =
    'h-13 w-10 max-[359px]:w-9 rounded-xl border-2 border-primary-foreground font-display text-2xl ' +
    'bg-[oklch(0.99_0.005_80)] text-[oklch(0.24_0.012_60)] first:rounded-l-xl ' +
    'last:rounded-r-xl ' +
    'sm:h-17 sm:w-14 sm:text-3xl dark:bg-[oklch(0.99_0.005_80)]';

  // The gift ticket's tear line (guest/ticket.svelte): a 22px notch punched at
  // each end, the page's own ground showing through, and the dashes in the
  // ticket's ink at half strength, stopping 5px short of each notch.
  const NOTCH = 'absolute top-0 size-[22px] -translate-y-1/2 rounded-full bg-background';
  const TEAR =
    'absolute inset-x-4 top-0 -translate-y-1/2 border-t-2 border-dashed ' +
    'border-[color-mix(in_oklab,var(--primary-foreground)_50%,transparent)]';
</script>

<Seo title="Sign in" description="Sign in to your CustomersFly dashboard." noindex />

<div class="flex flex-1 flex-col lg:flex-row">
  <SignInArt step={onCodeStep ? 'code' : 'email'} {expiryMinutes} />

  <div class="flex flex-1 flex-col bg-background px-6 pt-10 pb-8 sm:px-10 lg:px-14 lg:py-12">
    <!-- Top-aligned on a phone, where the panel above already took the top of
         the screen; centred once the panel is the column beside it. -->
    <div class="flex flex-1 items-start lg:items-center">
      <div class="w-full max-w-lg">
        {#if onCodeStep}
          <h1 class="font-display text-4xl text-balance sm:text-5xl lg:text-6xl">
            Check your inbox.
          </h1>
          <p class="mt-5 max-w-[46ch] text-small leading-relaxed text-pretty text-muted-foreground">
            If <span class="font-medium text-foreground">{form?.email}</span> has an account, a
            six-digit code is on its way. It expires in {expiryMinutes}&nbsp;minutes.
            <button
              type="button"
              class="font-medium whitespace-nowrap text-foreground underline underline-offset-4 hover:decoration-2"
              onclick={useDifferentEmail}
            >
              Use a different email
            </button>
          </p>

          <form
            method="post"
            action="?/verifyOtp"
            bind:this={codeForm}
            use:enhance={onVerify}
            class="mt-8 flex flex-col gap-6"
          >
            <input type="hidden" name="email" value={form?.email ?? ''} />
            <input type="hidden" name="redirect" value={redirectTo} />

            <!-- The one lit thing on this screen: the code, on a ticket like the
                 ones guests are handed, torn along a perforation below its header. -->
            <div class="relative rounded-xl bg-primary text-primary-foreground">
              <div
                class="flex items-baseline justify-between gap-3 px-4 pt-4 pb-3.5 text-caption font-bold tracking-[0.14em] uppercase max-[359px]:px-3 max-[359px]:tracking-[0.06em] sm:px-6 sm:pt-5"
              >
                <label for="login-code" class="whitespace-nowrap">Sign-in code</label>
                <span class="whitespace-nowrap tabular-nums">
                  {expired ? 'Expired' : `Expires in ${clock}`}
                </span>
              </div>

              <div class="relative" aria-hidden="true">
                <span class={[NOTCH, '-left-[11px]']}></span>
                <span class={TEAR}></span>
                <span class={[NOTCH, '-right-[11px]']}></span>
              </div>

              <div class="px-4 pt-4 pb-4 sm:px-6 sm:pb-6">
                <div class="flex justify-center sm:justify-start">
                  <InputOTP.Root
                    maxlength={6}
                    name="otp"
                    inputId="login-code"
                    bind:value={code}
                    autocomplete="one-time-code"
                    inputmode="numeric"
                    aria-invalid={codeInvalid}
                    aria-describedby={codeInvalid
                      ? 'login-code-error login-code-status'
                      : 'login-code-hint login-code-status'}
                    onComplete={() => {
                      if (!submitting) codeForm?.requestSubmit();
                    }}
                    class="gap-1.5 sm:gap-2"
                  >
                    {#snippet children({ cells })}
                      <InputOTP.Group class="gap-1.5 max-[359px]:gap-1 sm:gap-2">
                        {#each cells.slice(0, 3) as cell (cell)}
                          <InputOTP.Slot {cell} class={SLOT} />
                        {/each}
                      </InputOTP.Group>
                      <InputOTP.Separator>
                        <span class="block h-1 w-3 rounded-full bg-primary-foreground"></span>
                      </InputOTP.Separator>
                      <InputOTP.Group class="gap-1.5 max-[359px]:gap-1 sm:gap-2">
                        {#each cells.slice(3, 6) as cell (cell)}
                          <InputOTP.Slot {cell} class={SLOT} />
                        {/each}
                      </InputOTP.Group>
                    {/snippet}
                  </InputOTP.Root>
                </div>

                <p id="login-code-hint" class="mt-4 text-caption">Paste it and it fills itself.</p>
                <!-- Always mounted: a live region created with its text is often not read. -->
                <p id="login-code-status" role="status" class="mt-1 text-caption font-bold">
                  {codeStatus}
                </p>
              </div>
            </div>

            {#if form?.message && form.step === 'code'}
              {#if codeInvalid}
                <!-- Tied to the slots by id; focus returns to them, so it is read there. -->
                <Field.FieldError id="login-code-error" class="-mt-3"
                  >{form.message}</Field.FieldError
                >
              {:else}
                <Alert.Root variant="destructive">
                  <CircleAlertIcon />
                  <Alert.Description>{form.message}</Alert.Description>
                </Alert.Root>
              {/if}
            {/if}

            <div class="flex flex-wrap items-center gap-3">
              <!-- Charcoal, not the lamp: the ticket above is already lit. -->
              <Button type="submit" variant="cta-charcoal" size="cta-sm" pending={submitting}>
                {#if submitting}
                  <Spinner />
                {/if}
                Sign in
              </Button>

              <Button
                type="submit"
                form="resend-code"
                variant="cta-outline"
                size="cta-sm"
                class="tabular-nums"
                pending={submitting}
                disabled={resendIn > 0}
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
            <input type="hidden" name="redirect" value={redirectTo} />
          </form>
        {:else}
          <h1 class="font-display text-4xl text-balance sm:text-5xl lg:text-6xl">
            Your regulars are waiting.
          </h1>
          <p class="mt-5 max-w-[44ch] text-small leading-relaxed text-pretty text-muted-foreground">
            Sign in to see this week’s signups and the gifts your guests used. We’ll email you a
            six-digit code. There’s no password to remember.
          </p>

          <form
            method="post"
            action="?/sendOtp"
            use:enhance={onSend}
            class="mt-8 flex max-w-md flex-col gap-5"
          >
            <input type="hidden" name="redirect" value={redirectTo} />
            <Field.Field data-invalid={emailInvalid}>
              <Field.FieldLabel for="owner-email">Email</Field.FieldLabel>
              <Input
                id="owner-email"
                name="email"
                type="email"
                autocomplete="email"
                placeholder="you@yourrestaurant.com"
                required
                value={form?.email ?? ''}
                aria-invalid={emailInvalid}
                class="bg-card"
              />
              {#if emailInvalid}
                <Field.FieldError>{emailRefusal?.message}</Field.FieldError>
              {/if}
            </Field.Field>

            {#if emailRefusal?.message && !emailInvalid}
              <Alert.Root variant="destructive">
                <CircleAlertIcon />
                <Alert.Description>{emailRefusal.message}</Alert.Description>
              </Alert.Root>
            {/if}

            <Button
              type="submit"
              variant="cta"
              size="cta"
              class="w-full sm:w-auto sm:self-start"
              pending={submitting}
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
              >Try the demo</a
            >. Three minutes, no account.
          </p>
        {/if}
      </div>
    </div>

    <!-- This route has no footer, so the legal links live here. -->
    <p class="mt-10 flex flex-wrap items-center gap-x-5 gap-y-1 text-caption text-muted-foreground">
      <a href="/terms" class="underline-offset-4 hover:underline">Terms</a>
      <a href="/privacy" class="underline-offset-4 hover:underline">Privacy</a>
      <a href="mailto:{CONTACT_EMAIL}" class="underline-offset-4 hover:underline">
        {CONTACT_EMAIL}
      </a>
    </p>
  </div>
</div>

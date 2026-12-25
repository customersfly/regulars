<script lang="ts">
  import { page } from '$app/state';
  import { tick } from 'svelte';
  import { brand } from '#lib/brand.js';
  import Seo from '#lib/components/seo.svelte';
  import { Button } from '#lib/components/ui/button/index.js';
  import { Input } from '#lib/components/ui/input/index.js';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import * as InputOTP from '#lib/components/ui/input-otp/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import RotateCcwIcon from '@lucide/svelte/icons/rotate-ccw';
  import TerminalIcon from '@lucide/svelte/icons/terminal';
  import SignInArt from './sign-in-art.svelte';
  import { requestCode, verifyCode } from './login.remote';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  // "Use a different email" steps back without a request; the next code sent clears it.
  let changing = $state(false);
  // Set by a resend that worked, so the status line can say the new code is out.
  let resent = $state(false);
  let code = $state('');
  // The clock is cosmetic: the server's expiry is what holds. Zero until a code goes out
  // from this page, so a server render (or no script) states the expiry in words.
  let sentAt = $state(0);
  let now = $state(0);

  const next = $derived(page.url.searchParams.get('next') ?? '');
  // The address a code went to: from the send, or echoed back by a refused code (which is
  // how the page finds its step again after a post without JavaScript).
  const codeEmail = $derived(
    changing ? null : requestCode.result?.email || verifyCode.fields.email.value() || null,
  );
  const step = $derived(codeEmail ? 'code' : 'email');

  const emailError = $derived(requestCode.fields.email.issues());
  // A refusal about the request itself (a rate limit) has an empty path: an alert, not the field's.
  const limited = $derived(
    requestCode.fields.allIssues()?.find((issue) => issue.path.length === 0)?.message ?? null,
  );
  const codeError = $derived(resent ? undefined : verifyCode.fields.code.issues());

  const expiryMs = $derived(data.codeExpiryMinutes * 60_000);
  const remaining = $derived(sentAt ? Math.max(0, expiryMs - (now - sentAt)) : null);
  const clock = $derived.by(() => {
    if (remaining === null) return `Expires in ${data.codeExpiryMinutes} min`;
    if (remaining === 0) return 'Expired';
    const seconds = Math.ceil(remaining / 1000);
    return `Expires in ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  });
  // Spoken once when it changes; the clock itself is not a live region.
  const codeStatus = $derived(
    remaining === 0
      ? 'Expired. Send a new code.'
      : resent
        ? `A new code is on its way to ${codeEmail}.`
        : '',
  );

  $effect(() => {
    if (step !== 'code' || !sentAt) return;
    now = Date.now();
    const id = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(id);
  });

  function focusById(id: string) {
    document.getElementById(id)?.focus();
  }

  // One callback for the first send and a resend: focus follows the result.
  const onRequest = async ({ submit }: { submit: () => Promise<boolean> }) => {
    const again = step === 'code';
    if (await submit()) {
      sentAt = Date.now();
      now = sentAt;
      code = '';
      resent = again;
      changing = false;
      await tick();
      focusById('login-code');
    } else {
      resent = false;
      await tick();
      if (requestCode.fields.email.issues()) focusById('login-email');
    }
  };

  async function useDifferentEmail(event: MouseEvent) {
    event.preventDefault();
    changing = true;
    resent = false;
    sentAt = 0;
    await tick();
    const field = document.getElementById('login-email');
    if (field instanceof HTMLInputElement) {
      field.focus();
      field.select();
    }
  }

  // The slots sit on the lamp, which is the same amber in both themes, so they are pinned
  // to the light palette's card and ink; `bg-card` would be charcoal on charcoal in the dark.
  const SLOT =
    'h-13 w-10 max-[359px]:w-9 rounded-xl border-2 border-primary-foreground font-display text-2xl ' +
    'bg-[oklch(0.99_0.005_80)] text-[oklch(0.24_0.012_60)] first:rounded-l-xl last:rounded-r-xl ' +
    'sm:h-17 sm:w-14 sm:text-3xl dark:bg-[oklch(0.99_0.005_80)]';

  const NO_SCRIPT_CODE =
    '<style>#login-code{color:oklch(0.24 0.012 60)!important;caret-color:auto!important;' +
    'background:oklch(0.99 0.005 80)!important;border-radius:0.75rem;padding-inline:1rem;' +
    'letter-spacing:0.5em!important;font-size:1.75rem!important;font-family:inherit!important}</style>';

  // The gift ticket's tear line: a notch punched at each end, the page's ground showing through.
  const NOTCH = 'absolute top-0 size-[22px] -translate-y-1/2 rounded-full bg-background';
  const TEAR =
    'absolute inset-x-4 top-0 -translate-y-1/2 border-t-2 border-dashed ' +
    'border-[color-mix(in_oklab,var(--primary-foreground)_50%,transparent)]';
</script>

<Seo title="Sign in" description="Sign in to your {brand.name} dashboard." noindex />

<svelte:head>
  <!-- The slots draw the digits only once the script runs; without it the real input, laid
       over them with clear text, is shown instead so a code can still be typed. -->
  <noscript>{@html NO_SCRIPT_CODE}</noscript>
</svelte:head>

{#snippet limitAlert()}
  {#if limited}
    <Alert.Root variant="destructive">
      <CircleAlertIcon />
      <Alert.Description>{limited}</Alert.Description>
    </Alert.Root>
  {/if}
{/snippet}

<div class="flex flex-1 flex-col lg:flex-row">
  <SignInArt {step} expiryMinutes={data.codeExpiryMinutes} />

  <div class="flex flex-1 flex-col bg-background px-6 pt-10 pb-8 sm:px-10 lg:px-14 lg:py-12">
    <div class="flex flex-1 items-start lg:items-center">
      <div class="w-full max-w-lg">
        {#if codeEmail}
          <h1 class="font-display text-4xl text-balance sm:text-5xl lg:text-6xl">
            Check your inbox.
          </h1>
          <p class="mt-5 max-w-[46ch] text-small leading-relaxed text-pretty text-muted-foreground">
            If <span class="font-medium text-foreground">{codeEmail}</span> has an account, a
            six-digit code is on its way. It expires in {data.codeExpiryMinutes}&nbsp;minutes.
            <!-- A link without JavaScript (a fresh page, no code asked for); a step back with it. -->
            <a
              href={next ? `/login?next=${encodeURIComponent(next)}` : '/login'}
              class="font-medium whitespace-nowrap text-foreground underline underline-offset-4 hover:decoration-2"
              onclick={useDifferentEmail}
            >
              Use a different email
            </a>
          </p>

          <form
            {...verifyCode.enhance(async ({ submit }) => {
              resent = false;
              // A good code leaves for the dashboard; a refused one is cleared and refocused.
              if (!(await submit())) {
                code = '';
                await tick();
                focusById('login-code');
              }
            })}
            class="mt-8 flex flex-col gap-6"
          >
            <input {...verifyCode.fields.email.as('hidden', codeEmail)} />
            <input {...verifyCode.fields.next.as('hidden', next)} />

            <!-- The one lit thing on this screen: the code, on a ticket like the ones guests
                 are handed, torn along a perforation below its header. -->
            <div class="relative rounded-xl bg-primary text-primary-foreground">
              <div
                class="flex items-baseline justify-between gap-3 px-4 pt-4 pb-3.5 text-caption font-bold tracking-[0.14em] uppercase max-[359px]:px-3 max-[359px]:tracking-[0.06em] sm:px-6 sm:pt-5"
              >
                <label for="login-code" class="whitespace-nowrap">Sign-in code</label>
                <span class="whitespace-nowrap tabular-nums">{clock}</span>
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
                    name={verifyCode.fields.code.as('text').name}
                    inputId="login-code"
                    bind:value={code}
                    autocomplete="one-time-code"
                    inputmode="numeric"
                    aria-invalid={codeError ? true : undefined}
                    aria-describedby={
                      codeError
                        ? 'login-code-error login-code-status'
                        : 'login-code-hint login-code-status'
                    }
                    onComplete={() => {
                      if (!verifyCode.pending) verifyCode.element?.requestSubmit();
                    }}
                    class="gap-1.5 sm:gap-2"
                  >
                    {#snippet children({ cells })}
                      <InputOTP.Group class="gap-1.5 max-[359px]:gap-1 sm:gap-2">
                        {#each cells.slice(0, 3) as cell, i (i)}
                          <InputOTP.Slot {cell} class={SLOT} />
                        {/each}
                      </InputOTP.Group>
                      <InputOTP.Separator>
                        <span class="block h-1 w-3 rounded-full bg-primary-foreground"></span>
                      </InputOTP.Separator>
                      <InputOTP.Group class="gap-1.5 max-[359px]:gap-1 sm:gap-2">
                        {#each cells.slice(3, 6) as cell, i (i)}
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

            {#if codeError}
              <Field.Error id="login-code-error" class="-mt-3" errors={codeError} />
            {/if}

            {@render limitAlert()}

            <div class="flex flex-wrap items-center gap-3">
              <!-- Charcoal, not the lamp: the ticket above is already lit. -->
              <Button
                type="submit"
                variant="cta-charcoal"
                size="cta-sm"
                pending={verifyCode.pending > 0}
              >
                {#if verifyCode.pending}<Spinner />{/if}
                Sign in
              </Button>
              <Button
                type="submit"
                form="resend-code"
                variant="cta-outline"
                size="cta-sm"
                pending={requestCode.pending > 0}
              >
                <RotateCcwIcon />
                Send a new code
              </Button>
            </div>
          </form>

          <!-- Its own form, laid out in the row above through `form=`: forms cannot nest. -->
          <form id="resend-code" {...requestCode.enhance(onRequest)}>
            <input {...requestCode.fields.email.as('hidden', codeEmail)} />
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
            {...requestCode.enhance(onRequest)}
            novalidate
            class="mt-8 flex max-w-md flex-col gap-5"
          >
            <Field.Field data-invalid={emailError ? true : undefined}>
              <Field.Label for="login-email">Email</Field.Label>
              <Input
                {...requestCode.fields.email.as('email')}
                id="login-email"
                autocomplete="email"
                placeholder="you@yourrestaurant.com"
                required
                class="bg-card"
              />
              <Field.Error errors={emailError} />
            </Field.Field>

            {@render limitAlert()}

            <Button
              type="submit"
              variant="cta"
              size="cta"
              class="w-full sm:w-auto sm:self-start"
              pending={requestCode.pending > 0}
            >
              {#if requestCode.pending}<Spinner />{/if}
              Email me a sign-in code
              <ArrowRightIcon />
            </Button>
          </form>

          {#if import.meta.env.DEV}
            <div
              class="mt-6 flex max-w-md gap-3 rounded-xl bg-muted p-4 text-small leading-relaxed"
            >
              <TerminalIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <p>
                Running locally, the code is printed in the terminal running
                <code>npm run dev</code>. The sample logins are
                <span class="font-medium">admin@example.com</span> and
                <span class="font-medium">owner@example.com</span>.
              </p>
            </div>
          {/if}

          <p class="mt-8 text-sm text-muted-foreground">
            No account yet?
            <a href="/demo" class="font-medium text-primary-ink underline underline-offset-4">
              Try the demo
            </a>. Three minutes, no sign-in.
          </p>
        {/if}
      </div>
    </div>

    <!-- This route has no footer, so the legal links live here. -->
    <p class="mt-10 flex flex-wrap items-center gap-x-5 gap-y-1 text-caption text-muted-foreground">
      <a href="/terms" class="underline-offset-4 hover:underline">Terms</a>
      <a href="/privacy" class="underline-offset-4 hover:underline">Privacy</a>
      <a href="mailto:{brand.contactEmail}" class="underline-offset-4 hover:underline">
        {brand.contactEmail}
      </a>
    </p>
  </div>
</div>

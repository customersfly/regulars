<script lang="ts">
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import type { ActionData } from './$types';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Field from '$lib/components/ui/field';
  import * as Alert from '$lib/components/ui/alert';
  import * as Card from '$lib/components/ui/card';
  import * as Tabs from '$lib/components/ui/tabs';
  import * as InputOTP from '$lib/components/ui/input-otp';
  import Seo from '$lib/components/seo.svelte';
  import Logo from '$lib/assets/logo.svelte';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';

  let { form }: { form: ActionData } = $props();

  let submitting = $state(false);
  let code = $state('');
  let codeForm = $state<HTMLFormElement | null>(null);

  // The server tells us which step to render. 'code' means a sign-in code has
  // been sent (or was sent and mistyped); anything else is the starting form.
  let onCodeStep = $derived(form?.step === 'code');
  let redirectTo = $derived(page.url.searchParams.get('redirect') ?? '');

  function track() {
    submitting = true;
    return async ({ update }: { update: () => Promise<void> }) => {
      submitting = false;
      await update();
    };
  }
</script>

<Seo title="Sign in" description="Sign in to your CustomersFly dashboard." noindex />

<div class="flex flex-1 flex-col items-center justify-center px-4 py-10 sm:py-14">
  <div class="w-full max-w-md">
    <div class="mb-6 flex flex-col items-center gap-3 text-center">
      <Logo class="h-10 w-auto" />
      <h1 class="font-display text-3xl font-semibold">Sign in</h1>
    </div>

    {#if onCodeStep}
      <Card.Root>
        <Card.Header class="text-center">
          <Card.Title class="text-2xl">Check your email</Card.Title>
          <Card.Description class="text-base">
            If <span class="font-medium text-foreground">{form?.email}</span> has an account, a six-digit
            code is on its way. It expires in 10 minutes.
          </Card.Description>
        </Card.Header>
        <Card.Content>
          <form
            method="post"
            action="?/verifyOtp"
            bind:this={codeForm}
            use:enhance={track}
            class="flex flex-col items-center gap-5"
          >
            <input type="hidden" name="email" value={form?.email ?? ''} />
            <input type="hidden" name="redirect" value={redirectTo} />

            <InputOTP.Root
              maxlength={6}
              name="otp"
              bind:value={code}
              autocomplete="one-time-code"
              inputmode="numeric"
              disabled={submitting}
              onComplete={() => codeForm?.requestSubmit()}
            >
              {#snippet children({ cells })}
                <InputOTP.Group>
                  {#each cells.slice(0, 3) as cell (cell)}
                    <InputOTP.Slot {cell} class="size-12 text-lg" />
                  {/each}
                </InputOTP.Group>
                <InputOTP.Separator />
                <InputOTP.Group>
                  {#each cells.slice(3, 6) as cell (cell)}
                    <InputOTP.Slot {cell} class="size-12 text-lg" />
                  {/each}
                </InputOTP.Group>
              {/snippet}
            </InputOTP.Root>

            {#if form?.message}
              <Alert.Root variant="destructive">
                <CircleAlertIcon />
                <Alert.Description>{form.message}</Alert.Description>
              </Alert.Root>
            {/if}

            <Button type="submit" size="lg" class="w-full rounded-full" disabled={submitting}>
              {#if submitting}
                <Spinner />
              {/if}
              Sign in
            </Button>
          </form>

          <form method="post" action="?/sendOtp" use:enhance={track} class="mt-4 text-center">
            <input type="hidden" name="email" value={form?.email ?? ''} />
            <Button type="submit" variant="ghost" size="sm" disabled={submitting}>
              <ArrowLeftIcon />
              Send a new code
            </Button>
          </form>
        </Card.Content>
      </Card.Root>
    {:else}
      <Card.Root>
        <Card.Content class="pt-6">
          <Tabs.Root value={form?.step === 'staff' ? 'staff' : 'owner'}>
            <Tabs.List class="grid w-full grid-cols-2">
              <Tabs.Trigger value="owner">Restaurant owner</Tabs.Trigger>
              <Tabs.Trigger value="staff">Staff</Tabs.Trigger>
            </Tabs.List>

            <Tabs.Content value="owner" class="pt-6">
              <form method="post" action="?/sendOtp" use:enhance={track}>
                <Field.FieldGroup>
                  <Field.Field>
                    <Field.FieldLabel for="owner-email">Email</Field.FieldLabel>
                    <Input
                      id="owner-email"
                      name="email"
                      type="email"
                      autocomplete="email"
                      required
                      value={form?.email ?? ''}
                    />
                    <Field.FieldDescription>
                      We'll email you a six-digit code — there's no password to remember.
                    </Field.FieldDescription>
                  </Field.Field>

                  {#if form?.message && form.step !== 'staff'}
                    <Alert.Root variant="destructive">
                      <CircleAlertIcon />
                      <Alert.Description>{form.message}</Alert.Description>
                    </Alert.Root>
                  {/if}

                  <Button type="submit" size="lg" class="w-full rounded-full" disabled={submitting}>
                    {#if submitting}
                      <Spinner />
                    {/if}
                    Email me a sign-in code
                  </Button>
                </Field.FieldGroup>
              </form>
            </Tabs.Content>

            <Tabs.Content value="staff" class="pt-6">
              <form method="post" action="?/signInStaff" use:enhance={track}>
                <input type="hidden" name="redirect" value={redirectTo} />
                <Field.FieldGroup>
                  <Field.Field>
                    <Field.FieldLabel for="staff-email">Staff login</Field.FieldLabel>
                    <Input
                      id="staff-email"
                      name="email"
                      type="email"
                      autocomplete="username"
                      required
                      value={form?.step === 'staff' ? (form?.email ?? '') : ''}
                    />
                  </Field.Field>
                  <Field.Field>
                    <Field.FieldLabel for="staff-password">Password</Field.FieldLabel>
                    <Input
                      id="staff-password"
                      name="password"
                      type="password"
                      autocomplete="current-password"
                      required
                    />
                    <Field.FieldDescription>
                      Your manager has these. Stay signed in on the restaurant's phone.
                    </Field.FieldDescription>
                  </Field.Field>

                  {#if form?.message && form.step === 'staff'}
                    <Alert.Root variant="destructive">
                      <CircleAlertIcon />
                      <Alert.Description>{form.message}</Alert.Description>
                    </Alert.Root>
                  {/if}

                  <Button type="submit" size="lg" class="w-full rounded-full" disabled={submitting}>
                    {#if submitting}
                      <Spinner />
                    {/if}
                    Sign in
                  </Button>
                </Field.FieldGroup>
              </form>
            </Tabs.Content>
          </Tabs.Root>
        </Card.Content>
      </Card.Root>
    {/if}

    <p class="mt-6 text-center text-sm text-muted-foreground">
      Not a client yet? <a href="/demo" class="font-medium underline underline-offset-2"
        >Try the live demo</a
      >
    </p>
  </div>
</div>

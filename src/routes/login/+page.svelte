<script lang="ts">
  import { dev } from '$app/environment';
  import { enhance } from '$app/forms';
  import type { ActionData } from './$types';
  import { Button } from '$lib/components/ui/button';
  import Seo from '$lib/components/seo.svelte';
  import Logo from '$lib/assets/logo.svelte';

  let { form }: { form: ActionData } = $props();
</script>

<Seo title="Log in" description="Restaurant owner and staff logins are coming soon." />

<div class="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
  <Logo class="size-12" />
  <h1 class="text-3xl font-semibold">Logins are coming soon</h1>
  <p class="max-w-md text-muted-foreground">
    Owner and staff dashboards are on the way. In the meantime, see how CustomersFly turns
    first-time guests into repeat customers with the live demo.
  </p>
  <Button href="/demo" size="lg" class="mt-2">Try the live demo</Button>

  {#if dev}
    <div class="mt-12 w-full max-w-sm text-start">
      <h1>Login</h1>
      <form method="post" action="?/signInEmail" use:enhance>
        <label>
          Email
          <input
            type="email"
            name="email"
            class="mt-1 rounded-md border border-gray-300 bg-white px-3 py-2 shadow-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500 focus:outline-none"
          />
        </label>
        <label>
          Password
          <input
            type="password"
            name="password"
            class="mt-1 rounded-md border border-gray-300 bg-white px-3 py-2 shadow-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500 focus:outline-none"
          />
        </label>
        <label>
          Name (for registration)
          <input
            name="name"
            class="mt-1 rounded-md border border-gray-300 bg-white px-3 py-2 shadow-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500 focus:outline-none"
          />
        </label>
        <button class="rounded-md bg-blue-600 px-4 py-2 text-white transition hover:bg-blue-700"
          >Login</button
        >
        <button
          formaction="?/signUpEmail"
          class="rounded-md bg-blue-600 px-4 py-2 text-white transition hover:bg-blue-700"
          >Register</button
        >
      </form>
      <p class="text-red-500">{form?.message ?? ''}</p>
    </div>
  {/if}
</div>

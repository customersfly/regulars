<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import { SITE_NAME } from '$lib/constants';

  const updated = 'July 28, 2026';
</script>

<Seo title="Terms of Service" description="The terms that apply to using {SITE_NAME}." />

<!-- `max-w-2xl`: a reading measure, the same column the privacy policy uses. -->
<div class="mx-auto w-full max-w-2xl px-6 py-16 sm:py-20">
  <h1 class="font-display text-4xl font-semibold tracking-tight">Terms of Service</h1>
  <p class="mt-3 text-sm text-muted-foreground">Last updated {updated}</p>

  <div class="mt-10 flex flex-col gap-8 text-foreground/90">
    <section class="flex flex-col gap-3">
      <p>
        These terms apply when you join a restaurant's VIP club through {SITE_NAME} or use anything else
        on this site.
      </p>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="text-xl font-semibold tracking-tight">The messaging program</h2>
      <p>
        Restaurants use {SITE_NAME} to send guests a welcome offer and occasional promotions. You join
        by filling in the signup form and ticking the consent box; we do not message anyone who has not
        done that.
      </p>
      <p>
        Message frequency varies, typically up to around four messages a month. Message and data
        rates may apply. Reply <span class="font-semibold">STOP</span> to opt out or
        <span class="font-semibold">HELP</span> for help. Carriers are not liable for delayed or undelivered
        messages.
      </p>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="text-xl font-semibold tracking-tight">Offers</h2>
      <p>
        Offers are made by the restaurant, not by {SITE_NAME}. An offer is delivered as a link to
        the restaurant's own ordering site, sometimes with a code to enter at checkout. The
        restaurant decides what the offer is, any conditions on it, and honours it; we deliver it
        and keep track of whether the link has been used.
      </p>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="text-xl font-semibold tracking-tight">Your information</h2>
      <p>
        What we collect and how we use it is described in our
        <a class="font-medium underline underline-offset-4" href="/privacy">Privacy Policy</a>.
      </p>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="text-xl font-semibold tracking-tight">Acceptable use</h2>
      <p>
        Do not sign up using someone else's phone number or email address, and do not use an offer
        link or code that was not given to you.
      </p>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="text-xl font-semibold tracking-tight">No warranty</h2>
      <p>
        The service is provided as is. We do not guarantee that messages will always arrive on time,
        or at all — delivery depends on mobile carriers and email providers we do not control.
      </p>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="text-xl font-semibold tracking-tight">Changes</h2>
      <p>If we change these terms we will update the date at the top of this page.</p>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="text-xl font-semibold tracking-tight">Contact</h2>
      <p>
        Questions go to
        <a class="font-medium underline underline-offset-4" href="mailto:will@customersfly.com"
          >will@customersfly.com</a
        >.
      </p>
    </section>
  </div>
</div>

<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import { SITE_NAME } from '$lib/constants';

  // Kept in sync with the consent copy on the VIP signup form — a carrier
  // reviewer reads both and a contradiction between them is a rejection.
  const updated = 'July 28, 2026';
</script>

<Seo
  title="Privacy Policy"
  description="How {SITE_NAME} collects, uses and protects guest information."
/>

<!-- `max-w-2xl`: about 65 characters a line at this size, a reading measure
     rather than the 85 the wider column ran to. -->
<div class="mx-auto w-full max-w-2xl px-6 py-16 sm:py-20">
  <h1 class="font-display text-4xl font-semibold tracking-tight">Privacy Policy</h1>
  <p class="mt-3 text-sm text-muted-foreground">Last updated {updated}</p>

  <div class="mt-10 flex flex-col gap-8 text-foreground/90">
    <section class="flex flex-col gap-3">
      <p>
        {SITE_NAME} helps independent restaurants stay in touch with their guests. This policy explains
        what we collect when you join a restaurant's VIP club, how we use it, and how to stop hearing
        from us.
      </p>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="text-xl font-semibold tracking-tight">What we collect</h2>
      <p>When you sign up for a restaurant's VIP club we collect:</p>
      <ul class="ml-5 flex list-disc flex-col gap-1.5">
        <li>Your name</li>
        <li>Your email address</li>
        <li>Your mobile phone number</li>
        <li>Your birthday month and day, if you choose to provide it</li>
      </ul>
      <p>
        We also record which offers we have sent you, whether each message was delivered, and when
        you first use the ordering link in an offer — the link in your messages goes through our
        site on its way to the restaurant's ordering page, and that visit is recorded. It decides
        whether you get a reminder about an unused offer and when the restaurant asks you for a
        review.
      </p>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="text-xl font-semibold tracking-tight">How we use it</h2>
      <p>
        Your phone number is used to send you the welcome offer you signed up for and occasional
        promotions from the restaurant you gave it to. Your email address is used for the same
        purpose. Your birthday, if provided, is used to send you a birthday offer.
      </p>
      <p>
        We do not use your information for anything else, and we do not build profiles of you across
        restaurants.
      </p>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="text-xl font-semibold tracking-tight">We do not sell your information</h2>
      <p class="font-medium">
        We do not sell, rent, or share your personal information with third parties for their own
        marketing purposes. We do not share mobile opt-in data or consent with any third party for
        marketing.
      </p>
      <p>
        Your information is shared only with the restaurant you signed up with, and with the service
        providers who deliver messages on our behalf — currently Twilio for text messages and Resend
        for email. They may process your information only to deliver those messages.
      </p>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="text-xl font-semibold tracking-tight">Text messages</h2>
      <p>
        We only text you if you ticked the consent box when you signed up. Message frequency varies,
        typically up to around four messages a month. Message and data rates may apply.
      </p>
      <p>
        Reply <span class="font-semibold">STOP</span> to any message to opt out, or
        <span class="font-semibold">HELP</span> for help. Opting out of texts does not remove you from
        email — use the unsubscribe link in any email for that.
      </p>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="text-xl font-semibold tracking-tight">Keeping and deleting your information</h2>
      <p>
        We keep your information for as long as you are a member of a restaurant's VIP club. You can
        ask us to delete it at any time by emailing the address below, and we will do so unless we
        are required to keep it.
      </p>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="text-xl font-semibold tracking-tight">Children</h2>
      <p>
        Our service is not directed at children under 13, and we do not knowingly collect their
        information.
      </p>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="text-xl font-semibold tracking-tight">Changes</h2>
      <p>If we change this policy we will update the date at the top of this page.</p>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="text-xl font-semibold tracking-tight">Contact</h2>
      <p>
        Questions about this policy, or requests to access or delete your information, go to
        <a class="font-medium underline underline-offset-4" href="mailto:will@customersfly.com"
          >will@customersfly.com</a
        >.
      </p>
    </section>
  </div>
</div>

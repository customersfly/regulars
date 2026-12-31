<script lang="ts">
  // A starting point to adapt to your own deployment and jurisdiction, not legal advice.
  import { brand } from '#lib/brand.js';
  import { TEXT_LIMIT } from '#lib/sms.js';
  import Seo from '#lib/components/seo.svelte';
  import Legal from '#lib/components/legal.svelte';

  const updated = 'December 31, 2026';

  // Must match the section ids below, in page order.
  const sections = [
    { id: 'messaging-program', title: 'The messaging program' },
    { id: 'offers', title: 'Offers' },
    { id: 'your-information', title: 'Your information' },
    { id: 'acceptable-use', title: 'Acceptable use' },
    { id: 'no-warranty', title: 'No warranty' },
    { id: 'changes', title: 'Changes' },
    { id: 'contact', title: 'Contact' },
  ];
</script>

<Seo title="Terms of service" description="The terms that apply to using {brand.name}." />

<Legal title="Terms of service" {updated} {sections}>
  <p class="lede">
    These terms apply when you join a restaurant’s VIP club through {brand.name} or use anything
    else on this site.
  </p>

  <section id="messaging-program">
    <h2>The messaging program</h2>
    <p>
      Restaurants use {brand.name} to send guests a welcome offer, follow-ups about it (a reminder,
      a review request, an invitation to refer friends), a birthday offer and occasional promotions.
      You join by filling in the signup form and ticking the consent box; we do not message anyone
      who has not done that.
    </p>
    <p>
      Message frequency varies, up to about {TEXT_LIMIT.texts} texts a month from each restaurant.
      Message and data rates may apply. Reply <span class="font-bold">STOP</span> to opt out or
      <span class="font-bold">HELP</span> for help. Every restaurant here texts from the same
      sender, so STOP ends texts from all of them. Carriers are not liable for delayed or
      undelivered messages.
    </p>
  </section>

  <section id="offers">
    <h2>Offers</h2>
    <p>
      Offers are made by the restaurant, not by {brand.name}. An offer is delivered as a link to a
      page on this site that takes you to the restaurant’s own ordering site, lets you call it, or
      shows the gift to staff, sometimes with a code to enter at checkout. Each offer can be used
      once. The restaurant decides what the offer is and any conditions on it, and honours it; we
      deliver it and keep track of whether it has been used.
    </p>
    <p>
      Where a restaurant runs a referral reward, it decides the reward and how many a guest can
      earn. A reward is earned when a friend who joined through your link first uses their welcome
      offer.
    </p>
  </section>

  <section id="your-information">
    <h2>Your information</h2>
    <p>
      What we collect and how we use it is described in our
      <a href="/privacy">privacy policy</a>.
    </p>
  </section>

  <section id="acceptable-use">
    <h2>Acceptable use</h2>
    <p>
      Do not sign up using someone else’s phone number or email address, and do not use an offer
      link or code that was not given to you.
    </p>
  </section>

  <section id="no-warranty">
    <h2>No warranty</h2>
    <p>
      The service is provided as is. We do not guarantee that messages will always arrive on time,
      or at all. Delivery depends on mobile carriers and email providers we do not control.
    </p>
  </section>

  <section id="changes">
    <h2>Changes</h2>
    <p>If we change these terms we will update the date at the top of this page.</p>
  </section>

  <section id="contact">
    <h2>Contact</h2>
    <p>
      Questions go to
      <a href="mailto:{brand.contactEmail}">{brand.contactEmail}</a>.
    </p>
  </section>
</Legal>

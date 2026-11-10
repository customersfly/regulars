<script lang="ts">
  import Seo from '#lib/components/seo.svelte';
  import Legal from '#lib/components/legal.svelte';
  import { CONTACT_EMAIL, SITE_NAME } from '#lib/constants.js';

  const updated = 'July 28, 2026';

  // Must match the section ids below, in page order.
  const sections = [
    { id: 'messaging-program', title: 'The messaging program' },
    { id: 'offers', title: 'Offers' },
    { id: 'your-information', title: 'Your information' },
    { id: 'acceptable-use', title: 'Acceptable use' },
    { id: 'no-warranty', title: 'No warranty' },
    { id: 'changes', title: 'Changes' },
    { id: 'contact', title: 'Contact' }
  ];
</script>

<Seo title="Terms of Service" description="The terms that apply to using {SITE_NAME}." />

<Legal title="Terms of Service" {updated} {sections}>
  <p class="lede">
    These terms apply when you join a restaurant's VIP club through {SITE_NAME} or use anything else on
    this site.
  </p>

  <section id="messaging-program">
    <h2>The messaging program</h2>
    <p>
      Restaurants use {SITE_NAME} to send guests a welcome offer and occasional promotions. You join by
      filling in the signup form and ticking the consent box; we do not message anyone who has not done
      that.
    </p>
    <p>
      Message frequency varies, typically up to around six messages a month. Message and data rates
      may apply. Reply <span class="font-bold">STOP</span> to opt out or
      <span class="font-bold">HELP</span> for help. Carriers are not liable for delayed or undelivered
      messages.
    </p>
  </section>

  <section id="offers">
    <h2>Offers</h2>
    <p>
      Offers are made by the restaurant, not by {SITE_NAME}. An offer is delivered as a link to the
      restaurant's own ordering site, sometimes with a code to enter at checkout. The restaurant
      decides what the offer is, any conditions on it, and honours it; we deliver it and keep track
      of whether the link has been used.
    </p>
  </section>

  <section id="your-information">
    <h2>Your information</h2>
    <p>
      What we collect and how we use it is described in our
      <a href="/privacy">Privacy Policy</a>.
    </p>
  </section>

  <section id="acceptable-use">
    <h2>Acceptable use</h2>
    <p>
      Do not sign up using someone else's phone number or email address, and do not use an offer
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
      <a href="mailto:{CONTACT_EMAIL}">{CONTACT_EMAIL}</a>.
    </p>
  </section>
</Legal>

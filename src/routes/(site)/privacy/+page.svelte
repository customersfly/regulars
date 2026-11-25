<script lang="ts">
  import Seo from '#lib/components/seo.svelte';
  import Legal from '#lib/components/legal.svelte';
  import { CONTACT_EMAIL, SITE_NAME } from '#lib/constants.js';

  // Kept in sync with the consent copy on the VIP signup form — a carrier
  // reviewer reads both and a contradiction between them is a rejection.
  const updated = 'November 10, 2026';

  // Must match the section ids below, in page order.
  const sections = [
    { id: 'what-we-collect', title: 'What we collect' },
    { id: 'how-we-use-it', title: 'How we use it' },
    { id: 'no-selling', title: 'We do not sell your information' },
    { id: 'text-messages', title: 'Text messages' },
    { id: 'keeping-and-deleting', title: 'Keeping and deleting your information' },
    { id: 'children', title: 'Children' },
    { id: 'changes', title: 'Changes' },
    { id: 'contact', title: 'Contact' }
  ];
</script>

<Seo
  title="Privacy Policy"
  description="How {SITE_NAME} collects, uses and protects guest information."
/>

<Legal title="Privacy Policy" {updated} {sections}>
  <p class="lede">
    {SITE_NAME} helps independent restaurants stay in touch with their guests. This policy explains what
    we collect when you join a restaurant's VIP club, how we use it, and how to stop hearing from us.
  </p>

  <section id="what-we-collect">
    <h2>What we collect</h2>
    <p>When you sign up for a restaurant's VIP club we collect:</p>
    <ul>
      <li>Your name</li>
      <li>Your email address</li>
      <li>Your mobile phone number</li>
      <li>Your birthday month and day, if you choose to provide it</li>
    </ul>
    <p>
      We also record which offers we have sent you, whether each message was delivered, and when you
      first use the ordering link in an offer. The link in your messages goes through our site on
      its way to the restaurant's ordering page, and that visit is recorded. It decides whether you
      get a reminder about an unused offer and when the restaurant asks you for a review.
    </p>
  </section>

  <section id="how-we-use-it">
    <h2>How we use it</h2>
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

  <section id="no-selling">
    <h2>We do not sell your information</h2>
    <p class="font-medium">
      We do not sell, rent, or share your personal information with third parties for their own
      marketing purposes. We do not share mobile opt-in data or consent with any third party for
      marketing.
    </p>
    <p>
      Your information is shared only with the restaurant you signed up with, and with the service
      providers who deliver messages on our behalf, currently Twilio for text messages and Resend
      for email. They may process your information only to deliver those messages.
    </p>
    <p>
      One thing reaches another guest: your first name. If you join through a friend's link, that
      friend is told your first name when you use your welcome gift, and anyone who opens a link you
      share sees yours.
    </p>
    <p>
      Our own pages about the service (the home page, the restaurants page, the demo and the contact
      page) use Google Analytics to count visits. It is not loaded on a restaurant's signup page, on
      the links in your messages or on the unsubscribe pages, so it never sees what you give a
      restaurant.
    </p>
  </section>

  <section id="text-messages">
    <h2>Text messages</h2>
    <p>
      We only text you if you ticked the consent box when you signed up. Message frequency varies,
      typically up to around six messages a month. Message and data rates may apply.
    </p>
    <p>
      Reply <span class="font-bold">STOP</span> to any message to opt out, or
      <span class="font-bold">HELP</span> for help. Opting out of texts does not remove you from email.
      Use the unsubscribe link in any email for that.
    </p>
  </section>

  <section id="keeping-and-deleting">
    <h2>Keeping and deleting your information</h2>
    <p>
      We keep your information for as long as you are a member of a restaurant's VIP club. You can
      ask us to delete it at any time by emailing the address below, and we will do so unless we are
      required to keep it.
    </p>
  </section>

  <section id="children">
    <h2>Children</h2>
    <p>
      Our service is not directed at children under 13, and we do not knowingly collect their
      information.
    </p>
  </section>

  <section id="changes">
    <h2>Changes</h2>
    <p>If we change this policy we will update the date at the top of this page.</p>
  </section>

  <section id="contact">
    <h2>Contact</h2>
    <p>
      Questions about this policy, or requests to access or delete your information, go to
      <a href="mailto:{CONTACT_EMAIL}">{CONTACT_EMAIL}</a>.
    </p>
  </section>
</Legal>

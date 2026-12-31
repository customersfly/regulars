<script lang="ts">
  // A starting point to adapt to your own deployment and jurisdiction, not legal advice.
  import { brand } from '#lib/brand.js';
  import { TEXT_LIMIT } from '#lib/sms.js';
  import Seo from '#lib/components/seo.svelte';
  import Legal from '#lib/components/legal.svelte';

  // Keep in step with the consent copy on the signup page: a carrier reviewer reads both.
  const updated = 'December 31, 2026';

  // Must match the section ids below, in page order.
  const sections = [
    { id: 'what-we-collect', title: 'What we collect' },
    { id: 'how-we-use-it', title: 'How we use it' },
    { id: 'no-selling', title: 'We do not sell your information' },
    { id: 'text-messages', title: 'Text messages' },
    { id: 'keeping-and-deleting', title: 'Keeping and deleting your information' },
    { id: 'children', title: 'Children' },
    { id: 'changes', title: 'Changes' },
    { id: 'contact', title: 'Contact' },
  ];
</script>

<Seo
  title="Privacy policy"
  description="How {brand.name} collects, uses and protects guest information."
/>

<Legal title="Privacy policy" {updated} {sections}>
  <p class="lede">
    Restaurants use {brand.name} to stay in touch with their guests. This policy explains what we
    collect when you join a restaurant’s VIP club, how we use it, and how to stop hearing from us.
  </p>

  <section id="what-we-collect">
    <h2>What we collect</h2>
    <p>When you sign up for a restaurant’s VIP club we collect:</p>
    <ul>
      <li>Your name</li>
      <li>Your email address</li>
      <li>Your mobile phone number</li>
      <li>Your birthday month and day, if you choose to provide it</li>
    </ul>
    <p>
      We also record when you gave and withdrew consent for email and texts, and how you found the
      club: the restaurant’s own code, a partner business’s code or a friend’s link. For each offer
      we record which gift you picked and when you first used it: tapping through to order online,
      tapping to call, or showing it to staff. For each message we record the address or number it
      went to, whether our email or text provider accepted it, and, for email, whether it bounced or
      was reported as spam. We do not record whether you open an email.
    </p>
    <p>
      Your IP address is used to limit repeated signups, sign-ins, form messages and taps, and is
      kept in the counters that do so. If you ask to be contacted from the demo, we keep the name,
      email and phone you give us. Guests who join the demo restaurant are deleted after a week, by
      an hourly clean-up or, where that is switched off, the next time someone opens or joins the
      demo.
    </p>
  </section>

  <section id="how-we-use-it">
    <h2>How we use it</h2>
    <p>
      We use your email address and phone number to send you, on behalf of the restaurant you
      joined: the welcome offer you signed up for, a reminder if you have not used it, a request for
      a review after you have, an invitation to refer friends and a thank-you gift when one uses
      theirs, a birthday offer if you gave your birthday, and occasional offers and news from that
      restaurant.
    </p>
    <p>
      We do not use your information for anything else, and we do not combine what you give one
      restaurant with what you give another.
    </p>
    <p>
      If you write to us through the contact form, your message reaches us by email and your address
      is used only to reply. This site keeps no copy of the message.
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
      providers that run this service for us: the companies that deliver our email and text
      messages, host this site and store its database. They may process your information only to
      provide those services.
    </p>
    <p>
      One thing reaches another guest: your first name. If you join through a friend’s link, that
      friend is told your first name when you use your welcome gift, and anyone who opens a link you
      share sees yours.
    </p>
  </section>

  <section id="text-messages">
    <h2>Text messages</h2>
    <p>
      We only text you if you ticked the consent box when you signed up. Message frequency varies,
      up to about {TEXT_LIMIT.texts} texts a month from each restaurant. Message and data rates may
      apply.
    </p>
    <p>
      Reply <span class="font-bold">STOP</span> to any message to opt out, or
      <span class="font-bold">HELP</span> for help. Opting out of texts does not remove you from
      email. Use the unsubscribe link in any email for that.
    </p>
    <p>
      Every restaurant here texts from the same sender, so STOP ends texts from all of them. To get
      texts again, text START to the same number, then sign up with the restaurant again.
    </p>
  </section>

  <section id="keeping-and-deleting">
    <h2>Keeping and deleting your information</h2>
    <p>
      We keep your information for as long as you are a member of a restaurant’s VIP club. You can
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
      <a href="mailto:{brand.contactEmail}">{brand.contactEmail}</a>.
    </p>
  </section>
</Legal>

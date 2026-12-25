<script lang="ts">
  import { brand } from '#lib/brand.js';
  import Callout from './callout.svelte';
  import Topic from './topic.svelte';
</script>

<div class="flex flex-col gap-8">
  <Topic id="before-you-start" title="Before you start">
    <p>
      Have the restaurant’s Google listing, the owner’s email, the ordering site, the gift wording
      and any till code ready. Confirm whether guests redeem online, in store or both. Texts go out
      through this deployment’s one Twilio Messaging Service; there is no per-restaurant sender to
      set up.
    </p>
  </Topic>

  <ol class="flex list-none flex-col gap-8">
    <Topic id="create" title="Create the restaurant" n={1}>
      <p>
        Start from <a href="/admin">Restaurants</a> in the console. With a Google Places key set,
        search for the restaurant first: it fills the name, address, timezone, review link and place
        ID. Without one, enter them by hand.
      </p>
      <ul>
        <li>
          <strong>Name:</strong> include a form in Latin letters. Texts can only carry those, and
          the name is how a guest knows who is writing.
        </li>
        <li>
          <strong>Slug:</strong> check it before saving. It is permanent and printed in every QR
          code.
        </li>
        <li>
          <strong>First welcome gift:</strong> wording the restaurant will honour. Owners can add up
          to five choices later in Campaigns.
        </li>
        <li>
          <strong>Promo code:</strong> optional. The till must accept it; {brand.name} does not
          check it.
        </li>
        <li>
          <strong>Redemption mode:</strong> decides which actions guests see. Only an admin can
          change it later, and the change reaches links already delivered.
        </li>
        <li>
          <strong>Ordering URL:</strong> needed for the online modes unless a phone for orders is
          given. Use the general ordering page, not the restaurant’s homepage or a page for one
          gift.
        </li>
        <li>
          <strong>Phone for orders:</strong> optional, for a restaurant that takes orders by phone.
          It adds a Call to order door, on its own where there is no ordering URL; the owner can add
          or clear it later in Settings.
        </li>
        <li>
          <strong>Reply-to and postal address:</strong> use the restaurant’s own. Without a
          reply-to, guest replies are lost; without an address, guest email footers carry the
          deployment’s own address from <code>src/lib/brand.ts</code>.
        </li>
        <li>
          <strong>Google review link and timezone:</strong> check both. The link turns review
          requests on and must be a full http(s) address; the timezone sets every local time the
          restaurant sends at.
        </li>
        <li><strong>Logo:</strong> optional. Without one, the restaurant gets a monogram.</li>
      </ul>
      <Callout title="Creating a restaurant sets up birthdays and referrals too">
        The birthday campaign starts on, using the welcome gift’s wording without its promo code.
        Check that offer with the restaurant; owners edit it in Campaigns. Refer a friend is set up
        with a “$5 off $15” reward and switched off. Agree the reward with the restaurant, change it
        if they want something else, then turn it on from its Campaigns page.
      </Callout>
    </Topic>

    <Topic id="give-access" title="Give the owner access" n={2}>
      <p>
        Add the owner’s email on the restaurant’s page in the console. An existing owner can gain
        another restaurant, and a restaurant can have several owners. They sign in at
        <a href="/login">/login</a> with a code sent to that address.
      </p>
      <p>
        Removing an owner revokes only that restaurant. It keeps the account and any other
        restaurants, sends no notification, and takes effect on their next request.
      </p>
    </Topic>

    <Topic id="qr-and-card" title="Print the QR code" n={3}>
      <p>
        <strong>QR &amp; print</strong> gives the signup QR as SVG or PNG. Hand the SVG to whoever
        designs the table card, then upload the finished PDF there. The app stores it and owners can
        download it for reprints. Scan the printed card before placing it.
      </p>
      <p>
        For a local business displaying a card, add a <strong>partner code</strong> on the same
        page. Its fixed key credits new signups through that link; it does not change the welcome
        gifts. Each partner has its own QR and PDF. Retiring a code hides it from the active list
        but keeps crediting future scans. An unknown key still lets the guest sign up, as direct.
      </p>
    </Topic>

    <Topic id="handover" title="Hand over" n={4}>
      <p>
        Give the owner their sign-in address and the printed cards. Walk them through their
        dashboard: Campaigns controls offers and messages; Settings controls the ordering site,
        reply-to, logo and guest-page colour. Admins use those same screens for the owner’s fields.
      </p>
      <p>
        Explain which texts are on, that texts cost money, and that STOP blocks every restaurant on
        the shared sender. If staff will honour gifts at the counter, show them the in-store
        countdown in the demo. Owners can download their own reprints.
      </p>
    </Topic>
  </ol>

  <Topic id="verify" title="Check the setup">
    <p>
      Before the first guest, make sure the restaurant has an owner, an ordering site or phone for
      the online modes, a postal address, a review link and a reply-to. A missing review link means
      no review requests. A missing online destination removes that gift’s online button; a call or
      an in-store redemption can still work.
    </p>
    <p>
      Sign up with an inbox and phone you control, check both messages arrive, then use the gift and
      look at the owner’s results. A welcome that arrives does not prove the follow-ups will: check
      that the schedule is on and that <a href="/admin/jobs">Jobs</a> in the console shows the
      hourly job running.
    </p>
    <Callout tone="note" title="Review history starts with the first reading">
      Creating a restaurant fetches no starting count. The review-count refresh needs a Google place
      ID, a Places key and the schedule on. Its first reading is the baseline; later readings show
      the change.
    </Callout>
  </Topic>
</div>

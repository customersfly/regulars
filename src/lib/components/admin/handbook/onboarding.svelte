<script lang="ts">
  import Callout from './callout.svelte';
  import Step from './step.svelte';
</script>

<div class="flex flex-col gap-8">
  <div class="flex flex-col gap-3">
    <h4 id="before-you-start" data-handbook-anchor class="scroll-mt-24 text-[22px] font-bold">
      Before you start
    </h4>
    <p>
      Have the restaurant's Google listing, owner email, ordering site, gift wording and any POS
      code ready. Confirm whether guests redeem online, in store or both. Text sending uses the
      platform's shared number; there is no per-restaurant sender setup.
    </p>
  </div>

  <ol class="flex list-none flex-col gap-8">
    <Step id="create" n={1} title="Create the restaurant">
      <p>
        Open <a class="font-medium underline underline-offset-4" href="/admin/restaurants/new"
          >New restaurant</a
        >. The form has three steps and saves only on Create restaurant. Search Google first: it
        fills the name, address, timezone, review link and place ID, derives a slug and suggests a
        website while the ordering URL is empty. Without Places configured, enter the fields
        manually.
      </p>
      <ul class="ml-5 flex list-disc flex-col gap-1.5">
        <li>
          <strong>Slug:</strong> check it before saving. It is permanent and printed in every QR code.
        </li>
        <li>
          <strong>First welcome gift:</strong> enter wording the restaurant will honour. Owners can add
          up to five choices later in Campaigns.
        </li>
        <li>
          <strong>Promo code:</strong> optional, 2-16 letters, digits or dashes. The POS must accept it;
          CustomersFly does not validate it.
        </li>
        <li>
          <strong>Redemption mode:</strong> decides which actions guests see. Only CustomersFly can change
          it later, including for links already delivered.
        </li>
        <li>
          <strong>Ordering URL:</strong> required for online modes. Use the general ordering page, not
          the listing's homepage or a gift-specific page.
        </li>
        <li>
          <strong>Reply-to and postal address:</strong> use the restaurant's own details. A missing reply-to
          loses replies; a missing address uses CustomersFly's email-footer address.
        </li>
        <li>
          <strong>Google review link and timezone:</strong> check both. The link enables review requests;
          the timezone controls local scheduling.
        </li>
        <li>
          <strong>Logo:</strong> optional PNG, JPEG or WebP up to 2 MB. It keeps its proportions; without
          one, the restaurant gets a monogram.
        </li>
      </ul>
      <p>Check the signup and message previews before saving.</p>
      <Callout title="Creation enables birthday offers too">
        The birthday campaign starts on email and text with the welcome gift's wording, but without
        its promo code. Check that offer with the restaurant. Owners edit it through Campaigns. If
        an absent birthday campaign is later repaired by an admin settings save, it starts off.
        Creation also sets up Refer a friend with a "$5 off $15" reward, switched off. Agree the
        reward with the restaurant, change it if they want something else, then turn it on from its
        Campaigns page through Owner view.
      </Callout>
    </Step>

    <Step id="invite-owner" n={2} title="Invite the owner">
      <p>
        On the restaurant's Manage page, use <strong>Owner access → Invite owner</strong>. Existing
        owners can gain another restaurant, and a restaurant can have several owners. The email
        links to login, where they request a code. An admin address cannot also be invited as an
        owner; use a separate address for testing.
      </p>
      <p>
        <strong>Remove</strong> revokes only that restaurant's membership. It keeps the account and other
        restaurants, sends no notification, and takes effect on the next protected request.
      </p>
    </Step>

    <Step id="qr-and-card" n={3} title="Print the QR code">
      <p>
        <strong>QR &amp; print</strong> provides the signup QR as SVG or PNG. Copy the table-card prompt
        and give it with the SVG to your design agent. Upload the finished half-Letter (5.5 × 8.5 in)
        PDF, up to 10 MB. The app stores the design; owners download it for reprints. Scan the printed
        card before placing it.
      </p>
      <p>
        For a local business displaying a card, add a <strong>Partner code</strong> on the same tab. Its
        fixed key credits new signups through that link; it does not change the welcome gifts. Each partner
        has its own QR, card prompt and PDF. Retiring a key hides it from the active list but keeps attribution
        for future scans. Unknown keys still allow signup as direct.
      </p>
    </Step>

    <Step id="handover" n={4} title="Hand over">
      <p>
        Give the owner their login address and printed cards. Show <strong>Owner view</strong>:
        Campaigns controls offers and messages; Settings controls the ordering URL, reply-to, logo
        and guest-page ink. Admins use those same screens for owner-field edits.
      </p>
      <p>
        Explain which texts are enabled, that messages cost money, and that STOP blocks every
        restaurant on the shared number. Show staff the demo's in-store countdown if they will
        honour gifts at the counter. Owners can download their own reprints.
      </p>
    </Step>
  </ol>

  <div class="flex flex-col gap-3">
    <h4 id="verify" data-handbook-anchor class="scroll-mt-24 text-[22px] font-bold">
      Verify the setup
    </h4>
    <p>
      Check <a class="font-medium underline underline-offset-4" href="/admin">/admin</a> for setup gaps:
      owner access, ordering site for online modes, postal address, review link and reply-to. A missing
      review link suppresses review requests. A missing online destination causes a 404 on a direct redirect
      or removes that gift's online button; in-store redemption can still work.
    </p>
    <p>
      Test signup with an inbox and phone you control, verify delivery, then check the owner's
      results after using the gift. If submission fails, inspect the field errors and browser
      validation. Check each Scheduled jobs status separately; welcome delivery does not prove
      scheduled sending works.
    </p>
    <Callout tone="note" title="Review history starts with the first successful refresh">
      Creation does not fetch a baseline. The scheduled job needs a Google place ID and configured
      Places access. Its first reading establishes the starting count; later readings show the
      change.
    </Callout>
  </div>
</div>

<script lang="ts">
  import Callout from './callout.svelte';
  import Topic from './topic.svelte';
</script>

<div class="flex flex-col gap-8">
  <Topic id="what-they-see" title="Results">
    <p>
      An owner with one restaurant lands on its results; accounts with several get a
      <a href="/dashboard">chooser</a>. Admins open the same dashboard through Owner view. A band
      above every screen carries the restaurant's mark, its name, a status chip, Switch restaurant
      and the Results, Campaigns and Settings tabs.
    </p>
    <p>
      Tiles show lifetime VIP signups, welcome-offer clicks or in-store redemptions and the use
      rate. Redemption mode determines which actions appear, so a restaurant sees three or four
      tiles. Each count shows its change over the selected period. VIP signups is the highlighted
      tile: it is the number the page is about. Google review figures sit on the New Google reviews
      chart below, which states the total, the starting count and the reading date.
    </p>
    <Callout tone="note" title="Results follows the welcome offer">
      Birthday and one-time offers have their own campaign results. The dashboard chooser and admin
      restaurant cards count clicks across all offers, so their figures can be higher.
    </Callout>
    <p>
      The 7 / 30 / 90 day control scopes changes and charts. Shorter ranges group by day; 90 days
      groups by week. Every chart has a View as table option; the signups table also lists offer
      clicks and redemptions per period. Restaurants with partner codes, or with guests who joined
      through a friend's link, also have a Signups by source table for that range, with Referrals as
      its own row.
    </p>
    <p>
      A Recent activity list beside the signups chart shows the last six real events: new signups
      and where they scanned or who referred them, offer links tapped, gifts shown in store, and
      Google review counts that moved. It is not scoped by the range control, and it is empty on the
      demo restaurant, whose figures are generated rather than counted.
    </p>
  </Topic>

  <Topic id="the-numbers" title="Rates and counts">
    <ul>
      <li>
        <strong>Click-through rate:</strong> clicked welcome offers divided by issued welcome offers.
      </li>
      <li>
        <strong>Redemption rate:</strong> redeemed welcome offers divided by issued welcome offers.
      </li>
      <li>
        <strong>Offer use rate:</strong> welcome offers used through either action, counted once, divided
        by issued welcome offers.
      </li>
      <li><strong>Net new reviews:</strong> latest Google total minus the first recorded total.</li>
    </ul>
    <p>
      A restaurant shows the one rate its redemption mode names, and every "used" figure (the
      campaign pages, the source table, partner codes) counts by that same door. After a mode
      change, the old door's clicks or taps stay in their own tile but stop counting as uses.
    </p>
    <p>
      Unused offers stay in the denominator. Clicks and guest redemption taps do not confirm an
      order or staff approval. Review changes are not attributed to campaigns. Revenue and
      review-link clicks are not reported.
    </p>
  </Topic>

  <Topic id="review-baseline" title="Review history">
    <p>
      The scheduled job refreshes Google totals roughly daily for unpaused restaurants with a place
      ID and configured Places access. The first successful reading is the baseline; figures
      describe the latest reading, not a live count. Until history exists, the dashboard reports
      that it is tracking.
    </p>
    <p>
      A day without a reading carries the previous level. A lower count is shown as a decrease. A
      range without an opening baseline shows an insufficient-history message; try a shorter range.
    </p>
  </Topic>

  <Topic id="owner-editable" title="Settings">
    <ul>
      <li>
        <strong>Ordering site:</strong> the fallback destination when a gift has no link of its own. Optional
        for in-store-only restaurants.
      </li>
      <li><strong>Reply-to:</strong> where guest email replies arrive.</li>
      <li>
        <strong>Logo:</strong> upload, replace or remove. Without one, guest pages and emails show a monogram.
      </li>
      <li>
        <strong>Ink:</strong> one of eight guest-page colours on cream paper. Guest emails use it too.
      </li>
    </ul>
    <p>
      CustomersFly edits the restaurant name, address, timezone, Google details and redemption mode
      through Manage. The slug cannot change. Gift wording, codes and links belong in Campaigns.
    </p>
  </Topic>

  <Topic id="owner-campaigns" title="Campaigns">
    <p>
      Owners and admins share the Campaigns page, reached through Owner view. Automation pages show
      a row of figures, message previews, gifts and switches; gifts are edited in a dialog. A By
      offer table appears once multiple gifts have been offered: Offered counts guests given the
      choice, Picked counts their selections.
    </p>
    <p>
      Owners can edit, add, reorder, retire or restore welcome gifts, with up to five active and at
      least one remaining. Retiring preserves issued gifts and results. Welcome sends those gifts as
      a choice; birthdays have a single editable gift. Welcome is always on; birthdays can be
      switched off.
    </p>
    <p>
      Refer a friend is the third automation. It starts switched off for every restaurant, because
      the restaurant has to honour the reward: turn it on from this page once they have agreed to
      it. Guests who joined at the restaurant itself (not through a partner code) are sent a
      personal link about an hour after using their welcome gift (the next morning, after a late
      dinner). The Google review request still follows a day after the visit, as before. A friend
      who joins through the link gets the ordinary welcome offer. When that friend uses it, the
      guest who invited them is sent the reward: "$5 off $15" unless the owner has changed it, once
      per friend, up to the reward limit on the page (five by default). The restaurant has to honour
      the reward, so check the wording with them. The page also counts guests invited, friends
      joined and friends who used their gift.
    </p>
    <ul>
      <li>
        <strong>Welcome, birthday, referral and welcome review-request texts:</strong> start on (the referral
        programme itself starts off). One switch covers the referral invite and its rewards.
      </li>
      <li>
        <strong>Reminder texts:</strong> start off, separately on welcome, birthday and Refer a friend,
        whose reminder follows an unused reward.
      </li>
      <li><strong>One-time campaign texts:</strong> chosen per campaign, initially off.</li>
    </ul>
    <p>
      Enabling a text switch asks for confirmation and names its audience. Welcome texts reach
      future new signups; reminder, review and referral switches can reach guests already within
      their windows on the next hourly pass. A paused restaurant's campaigns do not send.
    </p>
  </Topic>

  <Topic id="owner-qr" title="Downloads and partners">
    <p>
      The dashboard provides the signup QR as PNG and the table-card PDF when an admin has uploaded
      one. Owners can reprint these files; changes to the card design go through CustomersFly.
    </p>
    <p>
      Active partner codes appear read-only on Campaigns with signups, gift-use counts, QR PNGs and
      uploaded cards. New partnerships and card changes go through CustomersFly.
    </p>
  </Topic>
</div>

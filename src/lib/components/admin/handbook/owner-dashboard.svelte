<script lang="ts">
  import Callout from './callout.svelte';
  import Topic from './topic.svelte';
</script>

<div class="flex flex-col gap-8">
  <Topic id="what-they-see">
    <p>
      An owner with one restaurant lands on its results; accounts with several get a
      <a href="/dashboard">chooser</a>. Admins open the same dashboard through Owner view. A band
      above every screen carries the restaurant’s mark, its name, a status chip (Live, Messages
      paused or Demo) and the Results, Campaigns and Settings tabs. With more than one restaurant,
      the name itself opens the switcher.
    </p>
    <p>
      Until the first signup, Results leads with Get your first VIP: the signup code, its PNG and
      the table card if one is ready, then a short list of what will appear. No charts, tiles or
      range control show until there is something to count.
    </p>
    <p>
      Tiles show lifetime VIP signups, welcome-offer clicks or in-store redemptions and the use
      rate, each marked “all time”. Redemption mode determines which actions appear, so a restaurant
      sees three or four tiles. Each count says its change in the selected range (“116 in the last
      30 days, up 66% on the 30 before”). VIP signups is the highlighted tile: it is the number the
      page is about. The count tiles are also tabs: choosing one draws its series in the one chart
      below them. Google review figures sit on the New Google reviews chart, which states the total,
      the starting count and the reading date.
    </p>
    <Callout tone="note" title="Results follows the welcome offer">
      Birthday and one-time offers have their own campaign results. The dashboard chooser and admin
      restaurant cards count clicks across all offers, so their figures can be higher.
    </Callout>
    <p>
      The 7 / 30 / 90 day control (on the tab row, or above the tiles on a phone) scopes changes and
      charts. Shorter ranges group by day; 90 days groups by week. Every chart has a View as table
      option. Restaurants with partner codes, or with guests who joined through a friend’s link,
      also have a Signups by source table for that range, with Referrals as its own row.
    </p>
    <p>
      A Recent activity list beside the chart shows the last six real events: new signups and where
      they scanned or who referred them, offer links tapped, gifts shown in store, and Google review
      counts that moved. It is not scoped by the range control, and it is empty on the demo
      restaurant, whose figures are generated rather than counted.
    </p>
  </Topic>

  <Topic id="the-numbers">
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
      A restaurant shows the one rate its redemption mode names, and every “used” figure (the
      campaign pages, the source table, partner codes) counts by that same door. After a mode
      change, the old door’s clicks or taps stay in their own tile but stop counting as uses.
    </p>
    <p>
      Unused offers stay in the denominator. Clicks and guest redemption taps do not confirm an
      order or staff approval. Review changes are not attributed to campaigns. Revenue and
      review-link clicks are not reported.
    </p>
  </Topic>

  <Topic id="review-baseline">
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

  <Topic id="owner-editable">
    <ul>
      <li>
        <strong>Ordering site:</strong> the fallback destination when a gift has no link of its own. Optional
        for in-store-only restaurants, and for one with a phone for orders: with no site, a gift without
        its own link offers the call alone.
      </li>
      <li>
        <strong>Phone for orders:</strong> optional while there is an ordering site. Set, it adds a Call
        to order door beside Order online on every offer link; cleared, the door goes. It cannot be cleared
        while it is the only way to order. In-store-only restaurants have no use for it.
      </li>
      <li><strong>Reply-to:</strong> where guest email replies arrive.</li>
      <li>
        <strong>Your look:</strong> the ink (one of eight guest-page colours on cream paper, used by guest
        emails too) and the logo (upload, replace or remove; without one, a monogram). The preview follows
        the swatch being chosen; nothing changes for guests until Save ink.
      </li>
    </ul>
    <p>
      CustomersFly edits the restaurant name, address, timezone, Google details and redemption mode
      through Manage. The slug cannot change. Gift wording, codes and links belong in Campaigns.
    </p>
  </Topic>

  <Topic id="owner-campaigns">
    <p>
      Owners and admins share the Campaigns page, reached through Owner view. It lists one-time
      campaigns first, then the always-on automations, the offer library and any partner codes.
      Automation pages show a row of figures, message previews, gifts and switches; gifts are edited
      in a dialog, and moving or retiring one is in the row’s menu. A By offer table appears once
      multiple gifts have been offered: Offered counts guests given the choice, Picked counts their
      selections.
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
      guest who invited them is sent the reward: “$5 off $15” unless the owner has changed it, once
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
      In the one-time composer, Send lights only once the campaign is saved and matches the form;
      with unsaved changes it says to save first. Choose Send now or Schedule, then confirm in a
      dialog that repeats the channel, subject or text, offer, time and recipients. A scheduled
      campaign can still be stopped. Once a campaign starts, its page becomes a record: how many it
      reached, then exactly what went out.
    </p>
    <p>
      Enabling a text switch asks for confirmation and names its audience. Welcome texts reach
      future new signups; reminder, review and referral switches can reach guests already within
      their windows on the next hourly pass. A paused restaurant’s campaigns do not send.
    </p>
  </Topic>

  <Topic id="owner-qr">
    <p>
      The Print card at the foot of Results provides the signup QR as PNG and the table-card PDF
      when an admin has uploaded one; until then the card reads “Not ready yet”, with a line to ask
      us about it. Owners can reprint these files; changes to the card design go through
      CustomersFly.
    </p>
    <p>
      Active partner codes appear read-only on Campaigns with signups, gift-use counts, QR PNGs and
      uploaded cards. New partnerships and card changes go through CustomersFly.
    </p>
  </Topic>
</div>

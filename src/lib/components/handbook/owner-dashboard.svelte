<script lang="ts">
  import { REWARD_LOOKBACK_DAYS, STAGE_TIMING } from '#lib/stages.js';
  import Callout from './callout.svelte';
  import { clockHour } from '#lib/wall-clock.js';
  import Topic from './topic.svelte';

  const invite = STAGE_TIMING['referral-invite'].hours ?? { from: 0, to: 24 };
</script>

<div class="flex flex-col gap-8">
  <Topic id="what-they-see" title="Results">
    <p>
      An owner with one restaurant lands on its results; an account with several gets a
      <a href="/dashboard">chooser</a>. Admins land on the console when they sign in and open the
      same dashboard from there. Every screen carries the Results, Campaigns and Settings tabs.
    </p>
    <p>
      Results shows lifetime signups, welcome-offer clicks or in-store redemptions and the use rate.
      The redemption mode decides which actions appear. Each count says its change over the selected
      range (“116 in the last 30 days, up 66% on the 30 before”), and choosing a tile draws its
      series in the chart below. The 7, 30 and 90 day control scopes the changes and the charts, and
      the page’s address keeps the choice, so a reload or a shared link shows the same range.
    </p>
    <Callout tone="note" title="Results follows the welcome offer">
      Birthday and one-time offers have their own figures on their campaign pages, so a count across
      every offer can be higher than the one on Results.
    </Callout>
  </Topic>

  <Topic id="the-numbers" title="Rates and counts">
    <ul>
      <li>
        <strong>Click-through rate:</strong> clicked welcome offers divided by issued welcome
        offers.
      </li>
      <li>
        <strong>Redemption rate:</strong> redeemed welcome offers divided by issued welcome offers.
      </li>
      <li>
        <strong>Offer use rate:</strong> welcome offers used through either action, counted once,
        divided by issued welcome offers.
      </li>
      <li>
        <strong>Net new reviews:</strong> the latest Google total minus the first recorded one.
      </li>
    </ul>
    <p>
      A restaurant shows the one rate its redemption mode names, and every “used” figure counts by
      that same door: a click for online, a redemption in store, either for both. After a mode
      change, the old door’s clicks or taps stay in their own tile but stop counting as uses.
    </p>
    <p>
      Unused offers stay in the denominator. Clicks and guest redemption taps do not confirm an
      order or staff approval. Review changes are not credited to campaigns. Revenue is not
      reported.
    </p>
  </Topic>

  <Topic id="review-history" title="Review history">
    <p>
      When the schedule is on and a Google Places key is set, the review-count refresh reads the
      Google total for every unpaused restaurant with a place ID. The first reading is the baseline;
      the figures describe the latest reading, not a live count. Until there is a reading, the
      dashboard says there are no review counts yet.
    </p>
    <p>
      A day without a reading carries the previous level. A lower count shows as a decrease. A range
      that starts before the baseline cannot show a change; a shorter range can.
    </p>
  </Topic>

  <Topic id="owner-settings" title="Settings">
    <ul>
      <li>
        <strong>Ordering site:</strong> where the online door lands when a gift has no link of its
        own. Optional for in-store-only restaurants, and for one with a phone for orders: with no
        site, a gift without its own link offers the call alone.
      </li>
      <li>
        <strong>Phone for orders:</strong> optional while there is an ordering site. Set, it adds a
        Call to order door beside Order online; cleared, the door goes. It cannot be cleared while
        it is the only way to order.
      </li>
      <li><strong>Reply-to:</strong> where guests’ email replies arrive.</li>
      <li>
        <strong>Look:</strong> the guest-page colour (one of a fixed set on cream paper, used by
        guest emails too) and the logo (upload, replace or remove; without one, a monogram).
      </li>
    </ul>
    <p>
      Admins edit the restaurant’s name, address, timezone, Google details and redemption mode in
      the console. The slug never changes. Gift wording, codes and links belong in Campaigns.
    </p>
  </Topic>

  <Topic id="owner-campaigns" title="Campaigns">
    <p>
      Owners and admins share the Campaigns page. It holds the one-time campaigns, the always-on
      automations (the welcome, birthdays and Refer a friend) and the gift library, the gifts a
      one-time campaign can attach.
    </p>
    <p>
      Owners can edit, add, reorder, retire or restore welcome gifts, with up to five active and at
      least one left. Retiring keeps issued gifts and their results. The welcome offers its gifts as
      a choice; birthdays have one gift. The welcome is always on; birthdays can be switched off.
    </p>
    <p>
      Refer a friend starts switched off for every restaurant, because the restaurant has to honour
      the reward: turn it on once they have agreed to it. Guests who did not join through a partner
      code are sent a personal link about an hour after using their welcome gift (the next morning,
      after a late dinner). A friend who joins through the link gets the ordinary welcome offer.
      When that friend uses it, the guest who invited them is sent the reward, once per friend, up
      to the cap on the page (five by default, at most 50).
    </p>
    <ul>
      <li>
        <strong>Welcome, birthday, referral and review-request texts:</strong> start on (the
        referral programme itself starts off).
      </li>
      <li><strong>Reminder texts:</strong> start off.</li>
      <li><strong>One-time campaign texts:</strong> chosen per campaign.</li>
    </ul>
    <p>
      Turning on reminder, review or referral texts can reach guests already inside those windows on
      the next hourly run. Referral invites go out from {clockHour(invite.from)} to
      {clockHour(invite.to)} restaurant time, so a late one waits for the morning. Turning on
      referral texts also texts guests the rewards they have not used yet, for up to
      {REWARD_LOOKBACK_DAYS} days after the friend’s visit, even if the email already went. The
      switch says how many texts are due before you confirm. A paused restaurant’s campaigns do not
      send.
    </p>
  </Topic>

  <Topic id="owner-downloads" title="Downloads and partners">
    <p>
      Results carries the signup QR as a PNG and, once an admin has uploaded one, the table-card
      PDF, for reprints. The Refer a friend page lists the live partner codes with each one’s
      signups, QR and card. Changes to the card design, and new or retired partner codes, go through
      whoever runs this deployment.
    </p>
  </Topic>
</div>

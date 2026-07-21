# CustomersFly Functional Specification

The required customer flow and system functionality for the full product. See [product-spec.md](product-spec.md) for the product overview and positioning.

## End-to-End Flow

```
Guest scans VIP QR
        ↓
Completes branded signup form
        ↓
Customer saved in database
        ↓
Welcome email triggered (Resend)
        ↓
Reminder sent four days later
        ↓
Guest returns
        ↓
Staff confirms redemption
        ↓
Return visit recorded
        ↓
Review request triggered
        ↓
Owner sees results in dashboard
```

## 1. VIP Signup

Each restaurant needs a branded signup page with its own QR code.

Example: `customersfly.com/fioritaly/vip`

Collect:

- First name
- Email
- Phone number
- Birthday
- Marketing consent
- Restaurant location
- Signup date and time

After submission:

1. Save the customer in the database.
2. Check for duplicate email or phone number.
3. Add or update the contact in Resend.
4. Trigger the restaurant's welcome-offer email.
5. Show a confirmation page.

Confirmation message:

> You're officially a FiorItaly VIP. Check your email for your complimentary gift.

## 2. Unique Offer

Every new signup should receive a unique offer code or redemption link.

Example: `FIO-7X42P9`

The system should record:

- Customer
- Restaurant
- Offer
- Date issued
- Expiration date
- Redemption status
- Redemption date

The same offer cannot be redeemed twice.

## 3. Redemption Process

When the customer returns, staff should be able to:

1. Scan the customer's redemption QR code or enter the offer code.
2. See whether the offer is valid.
3. Press **Confirm Redemption**.
4. Optionally enter the customer's check amount.
5. See a confirmation that the offer has been used.

The staff page should be extremely simple and work well on a phone.

## 4. Email Automation Connection

Do not build a custom email platform. Send all email through Resend. Sequence timing (e.g. the 4-day reminder) is driven by the app, using scheduled sends where appropriate.

The initial sequence should be:

```
VIP signup
→ Welcome offer immediately
→ Reminder after 4 days
→ Customer redeems
→ Review request the following day
```

Customer status tags should include:

- `VIP-New`
- `Welcome-Sent`
- `Reminder-Sent`
- `Offer-Redeemed`
- `Review-Requested`

When the offer is redeemed, the system should update the customer and trigger the review-request sequence.

## 5. Review Request

After a confirmed redemption, send the restaurant's Google review link.

Track:

- Review request sent
- Review link clicked

Do not mark the review as completed unless there is reliable confirmation. Google usually will not automatically identify which email subscriber posted a review.

## 6. Restaurant Dashboard

The owner should see:

- Total VIP signups
- New signups this week
- Welcome offers sent
- Offers redeemed
- Redemption rate
- Confirmed repeat visits
- Revenue recorded from redemptions
- Review requests sent
- Review-link clicks
- Starting Google review count
- Current Google review count
- Net new Google reviews

The main calculations are:

```
Redemption rate = Offers redeemed ÷ Valid offers issued
Net new Google reviews = Current reviews − Starting reviews
```

Google review totals can be manually entered in the first version.

## 7. CustomersFly Admin Dashboard

CustomersFly needs to be able to:

- Create a restaurant account
- Upload a restaurant logo
- Add restaurant information
- Enter the Google review link
- Create or change the VIP offer
- Set the offer expiration period
- Generate signup and redemption QR codes
- View customers by restaurant
- View and correct redemptions
- Manually enter Google review totals
- Export customer and performance data to CSV
- Pause a restaurant's campaign

## User Roles

The system should have four roles:

| Role | Capabilities |
| --- | --- |
| **Guest** | Signs up and receives an offer. |
| **Restaurant staff** | Validates and confirms redemptions. |
| **Restaurant owner** | Views that restaurant's dashboard. |
| **CustomersFly administrator** | Manages every restaurant and account. |

Restaurant owners and staff must only see data belonging to their own restaurant.

## Important Requirements

- Mobile-friendly signup and redemption pages
- One-time offer redemption
- Duplicate-contact handling
- Timestamped customer activity
- Email and phone marketing consent recorded
- Unsubscribe status respected
- Secure login for staff, owners, and CustomersFly
- Data export available
- Error logging if Resend fails
- Ability to retry a failed Resend send or contact sync
- Support multiple restaurants from the beginning

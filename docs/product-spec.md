# CustomersFly Product Overview

CustomersFly is a customer-retention system designed to help independent restaurants turn first-time guests into repeat customers.

> **Slogan:** "Turning first-time guests into repeat customers"

## The Problem

Restaurants already serve hundreds of customers, but many have no consistent way to stay connected with those customers after they leave.

## Vision

Give the restaurant a simple system for:

- Collecting customer information
- Encouraging another visit
- Generating reviews
- Showing the owner what results were produced

## Customer Experience

1. **Sign-up** — A guest visits the restaurant and scans a QR code to join the restaurant's VIP or birthday club. They enter basic information such as their name, email address, phone number, and birthday.
2. **Welcome offer** — After signing up, the guest receives a welcome message with a special offer by email and by text, such as a complimentary appetizer, dessert, or drink on their next visit.
3. **Return visit** — The offer gives the customer a reason to return. When the customer comes back, the restaurant records that the offer was redeemed so the same offer cannot be used repeatedly.
4. **Ongoing engagement** — After the visit, the customer receives a request to leave a Google review. In later phases, the restaurant can also send birthday offers, slow-night promotions, new menu announcements, and offers designed to bring inactive customers back via other automation emails.

## Owner Dashboard

The restaurant owner logs in to a simple dashboard — and receives a monthly email summary — showing results such as:

- New VIP members
- Offers sent and redeemed
- Returning customers
- Reviews generated
- Campaign performance
- Revenue influenced: check amounts recorded at redemption, plus an estimate for redemptions where no amount was recorded

## Positioning

CustomersFly is not intended to be another general marketing agency. It focuses on building a direct relationship between the restaurant and its customers rather than leaving the restaurant dependent on social media, delivery apps, paid advertisements, or customers simply remembering to return.

In simple terms, CustomersFly helps restaurants:

- Collect customer information
- Give customers a reason to come back
- Track when they return
- Continue building the relationship

## Scope & Phasing

**Phase 1 — the public demo.** The first thing built is not a client system but the pitch: a homepage with a "Try the live demo" CTA leading to a self-guided walkthrough of the full loop for a fictional restaurant. The visitor signs up as a guest, receives the real welcome email, redeems their own offer playing the staff role, and sees the result land in a sample owner dashboard. Demo visitors who run a restaurant can opt in to be contacted, making the demo the sales-lead channel used to land the first clients — and building it forces the core guest-facing pages to exist before any real restaurant is onboarded.

**Phase 2 — the core loop.** Signup, welcome offer, four-day reminder, in-restaurant redemption, review request at redemption, owner dashboard, and admin dashboard for real restaurant clients. Messaging runs on both channels: every restaurant's welcome text sends from the shared verified toll-free number, broadcasts can go by email, text, or both, and the follow-up sequence and birthday offers text by default for newly provisioned restaurants (the birthday automation still starts as a draft, so the owner decides when it runs at all). One location per restaurant.

**Phase 3.** Per-restaurant sender numbers (each restaurant registered as its own brand), a guest preference centre, SMS delivery-status ingestion, win-back campaigns for inactive customers, and multi-location support.

See [functional-spec.md](functional-spec.md) for the full behavior and build order.

## Delivery Model

CustomersFly initially provides this as a **managed service**, meaning the restaurant does not need to build or operate the system itself. CustomersFly sets it up, manages the campaigns, tracks the results, and helps the restaurant improve the system over time.

## Our Differentiator

CustomersFly is the **done-for-you repeat-customer system for independent restaurants**. We collect guest information, create reasons for them to return, track redemptions, and show owners what worked.

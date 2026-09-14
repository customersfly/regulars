import BuildingIcon from '@lucide/svelte/icons/building-2';
import GiftIcon from '@lucide/svelte/icons/gift';
import ImageIcon from '@lucide/svelte/icons/image';
import MessagesSquareIcon from '@lucide/svelte/icons/messages-square';
import type { Component } from 'svelte';

/**
 * The restaurant form, divided into the four things it actually decides.
 *
 * One list because two surfaces render the same fields in the same order and
 * must not disagree about which group a field is in: the create form walks
 * these as steps (`/admin/restaurants/new`), and the settings form stacks them
 * as sections with a rail down the side (`/admin/restaurants/[id]`). A field
 * moved between groups moves on both pages, and `restaurant-fields.svelte` —
 * the one component that holds the markup — takes a `section` from here and
 * renders that group alone.
 *
 * The blurbs are written for the *settings* page, where each section is a card
 * with a heading; the create form overrides them per step, because a step is
 * addressed to somebody who has not seen the restaurant yet.
 */
export type RestaurantSectionId = 'identity' | 'offer' | 'brand' | 'contact';

export interface RestaurantSection {
  id: RestaurantSectionId;
  /** Terse enough for the settings rail. */
  label: string;
  /** The section's own heading. */
  title: string;
  blurb: string;
  icon: Component;
}

export const RESTAURANT_SECTIONS: readonly RestaurantSection[] = [
  {
    id: 'identity',
    label: 'The restaurant',
    title: 'The restaurant',
    blurb:
      'Who this is, where its signup page lives, the clock its send times are read against, and the address the law puts in the footer of every guest email.',
    icon: BuildingIcon
  },
  {
    id: 'offer',
    label: 'Welcome offer',
    title: 'Welcome offer',
    blurb:
      'What a guest is given the moment they sign up, whether they use it online, at the counter or either, and the ordering site the online door sends them to.',
    icon: GiftIcon
  },
  {
    id: 'brand',
    label: 'Logo',
    title: 'Logo',
    blurb:
      'The mark at the top of the signup page and of every guest email. Without one, guests see the restaurant\u2019s initial \u2014 the same initial in both places.',
    icon: ImageIcon
  },
  {
    id: 'contact',
    label: 'Replies & reviews',
    title: 'Replies & reviews',
    blurb:
      'Where a guest who replies ends up, and where the review request sends them. Both are optional, and both quietly do nothing when empty.',
    icon: MessagesSquareIcon
  }
];

/**
 * The same groups as the settings page renders them — the **provisioning
 * facts** alone (decisions.md §54).
 *
 * Once a restaurant exists, what its guests are shown is the owner's: the
 * welcome offers, the ordering site, the reply-to address and the logo are
 * edited on the owner dashboard, which an admin reaches through Owner view
 * (§38). So the settings page drops the `brand` group entirely and renders
 * `offer` and `contact` reduced to the one admin field each still holds — the
 * redemption mode and the Google review link. The ids are the create form's,
 * so the setup checklist's anchors and the scroll-spy keep working.
 */
export const SETTINGS_SECTIONS: readonly RestaurantSection[] = [
  RESTAURANT_SECTIONS[0],
  {
    id: 'offer',
    label: 'Redemption',
    title: 'How guests redeem',
    blurb:
      'Whether an offer link opens the ordering site, a page for staff, or both. Set by us, because it changes what every link already in guests’ inboxes does.',
    icon: GiftIcon
  },
  {
    id: 'contact',
    label: 'Reviews',
    title: 'Reviews',
    blurb:
      'Where the review request sends a guest a day or two after they use their gift. Without it, no review request is ever sent.',
    icon: MessagesSquareIcon
  }
];

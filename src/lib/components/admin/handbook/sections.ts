import ClipboardListIcon from '@lucide/svelte/icons/clipboard-list';
import GaugeIcon from '@lucide/svelte/icons/gauge';
import LayoutDashboardIcon from '@lucide/svelte/icons/layout-dashboard';
import RouteIcon from '@lucide/svelte/icons/route';
import type { Component } from 'svelte';

/**
 * The handbook, divided into the four questions it answers.
 *
 * One list because three things read it and none of them may disagree: the
 * rail down the side of `/admin/handbook`, the section headings on the page
 * itself, and `sections.spec.ts`, which fails the suite when a rail row names
 * an anchor no heading carries.
 *
 * The section headings are rendered by the page from `title` here, so those
 * four cannot drift by construction. The *topic* headings are written in the
 * section components, where the prose is — which is the drift the spec exists
 * to catch.
 *
 * `label` is what the rail shows and is terse for that reason; `title` is the
 * heading on the page and may be longer.
 */
export interface HandbookTopic {
  /** The heading's `id`, its `#hash`, and the rail row's target. */
  id: string;
  label: string;
}

export interface HandbookSection {
  id: string;
  label: string;
  title: string;
  blurb: string;
  icon: Component;
  topics: readonly HandbookTopic[];
}

export const HANDBOOK_SECTIONS: readonly HandbookSection[] = [
  {
    id: 'how-it-works',
    label: 'How it works',
    title: 'How the product works',
    blurb:
      'The loop a guest walks, the two doors a gift can go through and what each proves, what runs on a schedule, and who can do what.',
    icon: RouteIcon,
    topics: [
      { id: 'the-loop', label: 'The loop' },
      { id: 'what-we-measure', label: 'What a click proves' },
      { id: 'the-schedules', label: 'The three schedules' },
      { id: 'channels', label: 'Email and text' },
      { id: 'roles', label: 'Who can do what' }
    ]
  },
  {
    id: 'onboarding',
    label: 'Onboarding',
    title: 'Onboarding a restaurant',
    blurb:
      'Four steps from an empty console to a restaurant taking signups, and the traps that are cheap to hit and expensive to undo.',
    icon: ClipboardListIcon,
    topics: [
      { id: 'before-you-start', label: 'Before the first step' },
      { id: 'create', label: '1 — Create it' },
      { id: 'invite-owner', label: '2 — Invite the owner' },
      { id: 'qr-and-card', label: '3 — Print the code' },
      { id: 'handover', label: '4 — Hand over' },
      { id: 'verify', label: 'Verifying it worked' }
    ]
  },
  {
    id: 'owner-dashboard',
    label: 'The owner dashboard',
    title: 'What the owner sees',
    blurb:
      'The surface a restaurant is handed at the end of an onboarding, what its numbers mean, and which of them are theirs to change.',
    icon: LayoutDashboardIcon,
    topics: [
      { id: 'what-they-see', label: 'What they land on' },
      { id: 'the-numbers', label: 'The two formulas' },
      { id: 'review-baseline', label: 'Why reviews start at zero' },
      { id: 'owner-editable', label: 'What they can change' },
      { id: 'owner-campaigns', label: 'Their campaigns' },
      { id: 'owner-qr', label: 'Their printable files' }
    ]
  },
  {
    id: 'running-it',
    label: 'Running it',
    title: 'Running it day to day',
    blurb:
      'The check that takes a minute, the worklists nothing drains on its own, and the failures the system cannot report to itself.',
    icon: GaugeIcon,
    topics: [
      { id: 'daily-check', label: 'The daily check' },
      { id: 'failed-sends', label: 'Failed sends' },
      { id: 'sms-reality', label: 'What SMS will not tell you' },
      { id: 'opt-outs', label: 'Opt-outs' },
      { id: 'pausing', label: 'Pausing a restaurant' },
      { id: 'broadcasts', label: 'One-time campaigns' },
      { id: 'records-exports', label: 'Records and exports' },
      { id: 'leads', label: 'Demo leads' },
      { id: 'where-the-rest-lives', label: 'Where the rest lives' }
    ]
  }
];

import ClipboardListIcon from '@lucide/svelte/icons/clipboard-list';
import GaugeIcon from '@lucide/svelte/icons/gauge';
import LayoutDashboardIcon from '@lucide/svelte/icons/layout-dashboard';
import RouteIcon from '@lucide/svelte/icons/route';
import type { Component } from 'svelte';
import HowItWorks from './how-it-works.svelte';
import Onboarding from './onboarding.svelte';
import OwnerDashboard from './owner-dashboard.svelte';
import RunningIt from './running-it.svelte';

/**
 * The handbook's sections, their rail and their bodies, read by the page and
 * by `sections.spec.ts`. Topic headings are written in the bodies, so they can
 * drift from this list; the spec is what catches that.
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
  body: Component;
  topics: readonly HandbookTopic[];
}

export const HANDBOOK_SECTIONS: readonly HandbookSection[] = [
  {
    id: 'how-it-works',
    label: 'How it works',
    title: 'How the product works',
    blurb: 'Signup, gifts, messaging, measurement and access.',
    icon: RouteIcon,
    body: HowItWorks,
    topics: [
      { id: 'the-loop', label: 'The loop' },
      { id: 'the-journey', label: 'From scan to review' },
      { id: 'what-we-measure', label: 'What we measure' },
      { id: 'the-schedules', label: 'The three schedules' },
      { id: 'channels', label: 'Email and text' },
      { id: 'roles', label: 'Who can do what' }
    ]
  },
  {
    id: 'onboarding',
    label: 'Onboarding',
    title: 'Onboarding a restaurant',
    blurb: 'Create, invite, print and hand over. Verify the setup before the first guest.',
    icon: ClipboardListIcon,
    body: Onboarding,
    topics: [
      { id: 'before-you-start', label: 'Before the first step' },
      { id: 'create', label: '1 · Create it' },
      { id: 'invite-owner', label: '2 · Invite the owner' },
      { id: 'qr-and-card', label: '3 · Print the code' },
      { id: 'handover', label: '4 · Hand over' },
      { id: 'verify', label: 'Verifying it worked' }
    ]
  },
  {
    id: 'owner-dashboard',
    label: 'The owner dashboard',
    title: 'What the owner sees',
    blurb: 'Results, settings, campaigns and downloads.',
    icon: LayoutDashboardIcon,
    body: OwnerDashboard,
    topics: [
      { id: 'what-they-see', label: 'What they land on' },
      { id: 'the-numbers', label: 'Rates and counts' },
      { id: 'review-baseline', label: 'Review history' },
      { id: 'owner-editable', label: 'What they can change' },
      { id: 'owner-campaigns', label: 'Their campaigns' },
      { id: 'owner-qr', label: 'Their printable files' }
    ]
  },
  {
    id: 'running-it',
    label: 'Running it',
    title: 'Running it day to day',
    blurb: 'Job health, failed sends, consent, campaigns and records.',
    icon: GaugeIcon,
    body: RunningIt,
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

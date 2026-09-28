import ClipboardListIcon from '@lucide/svelte/icons/clipboard-list';
import GaugeIcon from '@lucide/svelte/icons/gauge';
import LayoutDashboardIcon from '@lucide/svelte/icons/layout-dashboard';
import RouteIcon from '@lucide/svelte/icons/route';
import type { Component } from 'svelte';
import HowItWorks from './how-it-works.svelte';
import Onboarding from './onboarding.svelte';
import OwnerDashboard from './owner-dashboard.svelte';
import RunningIt from './running-it.svelte';
import { HANDBOOK_TOPICS, type HandbookTopicId } from './topics';

/**
 * The handbook's sections, their rail and their bodies, read by the page and
 * by `sections.spec.ts`. A section's title and each topic's heading are named
 * once (here and in `topics.ts`), and the page, the rail and the prose all
 * print that one name; the spec checks that the prose never writes its own.
 */
export interface HandbookTopic {
  /** The heading's `id`, its `#hash`, and the rail row's target. */
  id: HandbookTopicId;
  title: string;
}

export interface HandbookSection {
  id: string;
  /** The section's heading and its row in the contents: one name for both. */
  title: string;
  blurb: string;
  icon: Component;
  body: Component;
  topics: readonly HandbookTopic[];
}

export const HANDBOOK_SECTIONS: readonly HandbookSection[] = [
  {
    id: 'how-it-works',
    title: 'How it works',
    blurb: 'Signup, gifts, messaging, measurement and access.',
    icon: RouteIcon,
    body: HowItWorks,
    topics: topicsOf([
      'the-loop',
      'the-journey',
      'what-we-measure',
      'the-schedules',
      'channels',
      'roles'
    ])
  },
  {
    id: 'onboarding',
    title: 'Onboarding a restaurant',
    blurb: 'Create, invite, print and hand over. Verify the setup before the first guest.',
    icon: ClipboardListIcon,
    body: Onboarding,
    topics: topicsOf([
      'before-you-start',
      'create',
      'invite-owner',
      'qr-and-card',
      'handover',
      'verify'
    ])
  },
  {
    id: 'owner-dashboard',
    title: 'What the owner sees',
    blurb: 'Results, settings, campaigns and downloads.',
    icon: LayoutDashboardIcon,
    body: OwnerDashboard,
    topics: topicsOf([
      'what-they-see',
      'the-numbers',
      'review-baseline',
      'owner-editable',
      'owner-campaigns',
      'owner-qr'
    ])
  },
  {
    id: 'running-it',
    title: 'Running it day to day',
    blurb: 'Job health, failed sends, consent, campaigns and records.',
    icon: GaugeIcon,
    body: RunningIt,
    topics: topicsOf([
      'daily-check',
      'failed-sends',
      'sms-reality',
      'opt-outs',
      'pausing',
      'broadcasts',
      'records-exports',
      'leads',
      'where-the-rest-lives'
    ])
  }
];

function topicsOf(ids: readonly HandbookTopicId[]): readonly HandbookTopic[] {
  return ids.map((id) => ({ id, title: HANDBOOK_TOPICS[id] }));
}

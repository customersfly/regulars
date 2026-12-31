<script lang="ts">
  import { brand } from '#lib/brand.js';
  import { scrollSpy } from '#lib/attachments/scroll-spy.js';
  import HowItWorks from '#lib/components/handbook/how-it-works.svelte';
  import Onboarding from '#lib/components/handbook/onboarding.svelte';
  import OwnerDashboard from '#lib/components/handbook/owner-dashboard.svelte';
  import RunningIt from '#lib/components/handbook/running-it.svelte';
  import Seo from '#lib/components/seo.svelte';
  import TabRail from '#lib/components/tab-rail.svelte';
  import ClipboardListIcon from '@lucide/svelte/icons/clipboard-list';
  import GaugeIcon from '@lucide/svelte/icons/gauge';
  import LayoutDashboardIcon from '@lucide/svelte/icons/layout-dashboard';
  import RouteIcon from '@lucide/svelte/icons/route';

  /** In page order: each id is its `<section>`'s, and the rail lists them. */
  const SECTIONS = [
    {
      id: 'how-it-works',
      title: 'How it works',
      blurb: 'Signup, gifts, messaging, measurement and access.',
      icon: RouteIcon,
      body: HowItWorks,
    },
    {
      id: 'onboarding',
      title: 'Onboarding a restaurant',
      blurb: 'Create, give access, print and hand over. Check the setup before the first guest.',
      icon: ClipboardListIcon,
      body: Onboarding,
    },
    {
      id: 'owner-dashboard',
      title: 'What the owner sees',
      blurb: 'Results, settings, campaigns and downloads.',
      icon: LayoutDashboardIcon,
      body: OwnerDashboard,
    },
    {
      id: 'running-it',
      title: 'Running it day to day',
      blurb: 'The schedule, failed sends, consent, campaigns and records.',
      icon: GaugeIcon,
      body: RunningIt,
    },
  ];

  // Before the observer speaks, the first section is current: on the server and at first paint.
  let current = $state(SECTIONS[0].id);
</script>

<Seo title="Handbook" description="How {brand.name} works, and how to run it." noindex />

<div class="flex flex-col gap-2">
  <h1 class="font-display text-4xl text-balance sm:text-5xl">Handbook</h1>
  <p class="max-w-prose text-small leading-relaxed text-pretty text-muted-foreground">
    How {brand.name} works, how a restaurant gets onto it, and what running this deployment
    involves.
  </p>
</div>

<!-- Below `lg` the contents column is hidden and this rail stands in, staying under the site
     header for the whole of a long page. -->
<div class="sticky top-17 z-10 -mx-4 mt-6 bg-background px-4 py-2 sm:-mx-6 sm:px-6 lg:hidden">
  <TabRail
    label="Handbook sections"
    tabs={SECTIONS.map((section) => ({
      href: `#${section.id}`,
      label: section.title,
      current: current === section.id,
    }))}
    currentAs="true"
    class="py-1"
  />
</div>

<div class="mt-6 grid gap-6 lg:mt-10 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-12">
  <nav aria-label="Handbook contents" class="hidden lg:block">
    <ul class="sticky top-24 flex flex-col gap-2">
      {#each SECTIONS as section (section.id)}
        {const here = $derived(current === section.id)}
        <li>
          <!-- The section being read is a card; the rest sit flat on the ground. -->
          <a
            href="#{section.id}"
            aria-current={here ? 'true' : undefined}
            class={[
              'flex items-center gap-2 rounded-xl px-2.5 py-2 text-sm',
              here ? 'bg-card font-bold shadow-hard' : 'font-medium',
            ]}
          >
            <section.icon class="size-4 shrink-0" aria-hidden="true" />
            <span class="truncate">{section.title}</span>
          </a>
        </li>
      {/each}
    </ul>
  </nav>

  <!-- 38rem: about 70 characters of body type, a reading measure. -->
  <div
    class="flex max-w-[38rem] min-w-0 flex-col gap-14"
    {@attach scrollSpy(
      SECTIONS.map(({ id }) => id),
      '-20% 0px -79% 0px',
      (id) => (current = id),
    )}
  >
    {#each SECTIONS as section (section.id)}
      <section id={section.id} class="max-lg:scroll-mt-32 lg:scroll-mt-24">
        <h2 class="font-display text-2xl text-balance">{section.title}</h2>
        <p class="mt-2 text-small leading-relaxed text-pretty text-muted-foreground">
          {section.blurb}
        </p>
        <div class="body mt-6 text-base leading-relaxed">
          <section.body />
        </div>
      </section>
    {/each}
  </div>
</div>

<style>
  /* Every list, link and code span in the prose, set once here rather than on each element. */
  .body :global(ul) {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
    margin-inline-start: 1.25rem;
    list-style: disc;
  }

  .body :global(a) {
    font-weight: 500;
    text-decoration-line: underline;
    text-underline-offset: 4px;
  }

  .body :global(code) {
    overflow-wrap: anywhere;
  }
</style>

<script lang="ts">
  import Logo from '#lib/assets/logo.svelte';
  import { CONTACT_EMAIL, SITE_NAME, TAGLINE } from '#lib/constants.js';
  import { PRACTICE_LANDING, RESTAURANT_LANDING } from '#lib/components/landing/sections.js';

  /**
   * `app` is the footer for /dashboard and /admin (the site layout decides): one
   * row, the legal links and a way to reach us. The full footer is a pitch (the
   * product's sections, the demo, "run a restaurant?") and on a signed-in
   * page it is addressed to someone who is not there. `practice` is the
   * practice landing's footer, where the pitch is to a medical practice and
   * the restaurant product is one link.
   */
  let { app = false, practice = false }: { app?: boolean; practice?: boolean } = $props();

  const year = new Date().getFullYear();

  const legal = [
    { title: 'Privacy', href: '/privacy' },
    { title: 'Terms', href: '/terms' }
  ];
  const appLinks = [...legal, { title: 'Contact', href: '/contact' }];
  const sectionLinks = (landing: typeof RESTAURANT_LANDING) =>
    landing.sections.map(({ id, title }) => ({ title, href: `${landing.path}#${id}` }));

  // The full footer, once per audience. Sign-in is the restaurant product's,
  // so the practice footer leaves it out.
  const FOOTERS = {
    restaurant: {
      home: RESTAURANT_LANDING.path,
      blurb: `${TAGLINE}. Set up, sent and watched by us, for independent restaurants.`,
      invite:
        'Run a restaurant? Write to us and we’ll come to you. Every account is one we create.',
      madeFor: 'Made for independent restaurants.',
      columns: [
        {
          title: 'Product',
          links: [...sectionLinks(RESTAURANT_LANDING), { title: 'Try the demo', href: '/demo' }]
        },
        {
          title: 'Account',
          links: [
            { title: 'Sign in', href: '/login' },
            { title: 'Contact', href: '/contact' },
            ...legal
          ]
        }
      ]
    },
    practice: {
      home: PRACTICE_LANDING.path,
      blurb:
        'A finished website, a current Google profile and a monthly report, for medical practices about to open.',
      invite: 'Opening a practice? Write to us.',
      madeFor: 'Made for new medical practices.',
      columns: [
        {
          title: 'For practices',
          links: sectionLinks(PRACTICE_LANDING)
        },
        {
          title: 'Company',
          links: [
            { title: 'Contact', href: PRACTICE_LANDING.contact },
            { title: 'For restaurants', href: RESTAURANT_LANDING.path },
            ...legal
          ]
        }
      ]
    }
  };
  const footer = $derived(FOOTERS[practice ? 'practice' : 'restaurant']);
</script>

{#if app}
  <footer class="border-t">
    <div
      class="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-5 text-sm text-muted-foreground sm:px-6"
    >
      <p>&copy; {year} {SITE_NAME}</p>
      <nav aria-label="Legal and contact">
        <ul class="flex items-center gap-2">
          {#each appLinks as { title, href }, i (href)}
            <li class="flex items-center gap-2">
              {#if i > 0}
                <span aria-hidden="true">&middot;</span>
              {/if}
              <a class="transition-colors hover:text-foreground" {href}>{title}</a>
            </li>
          {/each}
        </ul>
      </nav>
    </div>
  </footer>
{:else}
  <footer class="px-6 pb-8 sm:px-10 lg:px-14">
    <!-- Plain type on the ground, ruled off above. The Lamp footer is an index,
         not a surface: no card, no tint, no dots down the link lists. -->
    <div class="mx-auto w-full max-w-6xl border-t-2 border-border pt-8">
      <div class="grid gap-8 lg:grid-cols-[1.5fr_1fr_1fr_1.3fr]">
        <div class="flex flex-col items-start gap-3">
          <a class="flex items-center gap-2 font-display text-lg" href={footer.home}>
            <span class="flex" aria-hidden="true"><Logo class="size-6 text-foreground" /></span>
            {SITE_NAME}
          </a>
          <p class="max-w-xs text-caption leading-relaxed text-pretty text-muted-foreground">
            {footer.blurb}
          </p>
        </div>

        {#each footer.columns as { title, links } (title)}
          <!-- Column heads are h2: the footer follows each page's own h1 and h2s. -->
          <nav class="flex flex-col gap-2.5" aria-label={title}>
            <h2 class="text-sm font-bold">{title}</h2>
            {#each links as { title: linkTitle, href } (href)}
              <a
                class="w-fit text-sm text-muted-foreground transition-colors hover:text-foreground"
                {href}
              >
                {linkTitle}
              </a>
            {/each}
          </nav>
        {/each}

        <div class="flex flex-col gap-2.5">
          <h2 class="text-sm font-bold">Talk to us</h2>
          <a
            class="w-fit font-display text-xl transition-colors hover:text-primary-ink"
            href="mailto:{CONTACT_EMAIL}"
          >
            {CONTACT_EMAIL}
          </a>
          <p class="text-caption leading-relaxed text-muted-foreground">
            {footer.invite}
          </p>
          <p class="text-caption leading-relaxed text-muted-foreground">Belmont, Massachusetts</p>
        </div>
      </div>

      <div
        class="mt-8 flex flex-col justify-between gap-2 border-t border-border pt-5 text-caption text-muted-foreground sm:flex-row"
      >
        <p>&copy; {year} {SITE_NAME}</p>
        <p>{footer.madeFor}</p>
      </div>
    </div>
  </footer>
{/if}

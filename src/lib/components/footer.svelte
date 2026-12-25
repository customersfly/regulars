<script lang="ts">
  import { brand } from '#lib/brand.js';
  import { APP_FOOTER_LINKS, FOOTER_COLUMNS } from '#lib/navigation.js';
  import Mark from './mark.svelte';

  /**
   * `app` is the footer for /dashboard and /admin: one row, the legal links and a way to
   * reach us. The full footer is an index of the public site, addressed to a visitor.
   */
  let { app = false }: { app?: boolean } = $props();

  const year = new Date().getFullYear();
  const repoHost = new URL(brand.repoUrl).host.replace(/^www\./, '');
</script>

{#if app}
  <footer class="border-t">
    <div
      class="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-5 text-sm text-muted-foreground sm:px-6"
    >
      <p>&copy; {year} {brand.name}</p>
      <nav aria-label="Legal and contact">
        <ul class="flex items-center gap-2">
          {#each APP_FOOTER_LINKS as { title, href }, i (href)}
            <li class="flex items-center gap-2">
              {#if i > 0}<span aria-hidden="true">&middot;</span>{/if}
              <a class="transition-colors hover:text-foreground" {href}>{title}</a>
            </li>
          {/each}
        </ul>
      </nav>
    </div>
  </footer>
{:else}
  <footer class="px-6 pb-8 sm:px-10 lg:px-14">
    <!-- Plain type on the ground, ruled off above: an index, not a surface. -->
    <div class="mx-auto w-full max-w-6xl border-t-2 border-border pt-8">
      <div class="grid gap-8 lg:grid-cols-[1.5fr_1fr_1fr_1.3fr]">
        <div class="flex flex-col items-start gap-3">
          <a class="flex items-center gap-2 font-display text-xl" href="/">
            <Mark class="size-7" />
            {brand.name}
          </a>
          <p class="max-w-xs text-caption leading-relaxed text-muted-foreground">
            {brand.tagline} Open-source guest retention for independent restaurants.
          </p>
        </div>

        {#each FOOTER_COLUMNS as { title, links } (title)}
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
            class="w-fit font-display text-xl break-all transition-colors hover:text-primary-ink"
            href="mailto:{brand.contactEmail}"
          >
            {brand.contactEmail}
          </a>
          <p class="text-caption leading-relaxed text-muted-foreground">
            Running it for your own restaurant, or thinking about it? Write and we’ll help.
          </p>
          <p class="text-caption leading-relaxed text-muted-foreground">{brand.town}</p>
        </div>
      </div>

      <div
        class="mt-8 flex flex-col justify-between gap-2 border-t border-border pt-5 text-caption text-muted-foreground sm:flex-row"
      >
        <p>&copy; {year} {brand.name} · MIT licensed</p>
        <a class="w-fit transition-colors hover:text-foreground" href={brand.repoUrl}>
          The source on {repoHost}
        </a>
      </div>
    </div>
  </footer>
{/if}

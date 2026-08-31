<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import SlideShell from './slide-shell.svelte';
  import { GENERIC, GENERIC_PLACEMENTS, type PlacementGroup } from './prospects';
  import type { SlideProps } from './slides';

  let { prospect = null, index = 0 }: SlideProps = $props();

  const who = $derived(prospect ?? GENERIC);
  const placements = $derived(prospect?.placements ?? GENERIC_PLACEMENTS);

  const GROUPS: { key: PlacementGroup; title: (name: string) => string }[] = [
    { key: 'yours', title: (name) => `At ${name}` },
    { key: 'neighbours', title: () => 'Next door' },
    { key: 'institutions', title: () => 'Around town' }
  ];

  const sections = $derived(
    GROUPS.map((g) => ({ ...g, items: placements.filter((p) => p.group === g.key) })).filter(
      (g) => g.items.length
    )
  );
</script>

<SlideShell eyebrow="Where the codes go" {index}>
  {#snippet title()}
    <!-- Built from the profile, never written into the markup: this line named
         one prospect's street for a while, on the branch every prospect takes. -->
    {#if prospect}
      Every door within a block of {who.shortName}.
    {:else}
      Wherever a guest is already waiting.
    {/if}
  {/snippet}
  {#snippet lede()}
    One offer, one signup page, one QR code — printed wherever people already stand still, ranked
    by how many eyes pass it. We print and place them for you; the pieces themselves are at the
    end.
  {/snippet}

  <div class="grid gap-5 lg:grid-cols-3">
    {#each sections as { key, title, items }, g (key)}
      <div use:reveal={240 + g * 100} class="rounded-3xl border bg-card p-5">
        <p class="text-xs font-semibold tracking-[0.2em] text-muted-foreground uppercase">
          {title(who.shortName)}
        </p>
        <ol class="mt-4 flex flex-col divide-y">
          {#each items as p (p.tier)}
            <li class="flex gap-4 py-3 first:pt-0 last:pb-0">
              <span
                class="w-8 shrink-0 font-display text-[2rem] leading-none font-semibold text-primary-ink/25 tabular-nums"
                aria-hidden="true"
              >
                {p.tier}
              </span>
              <div class="min-w-0">
                <p class="font-semibold tracking-tight">{p.place}</p>
                {#if p.traffic}
                  <p class="mt-1 text-xs leading-snug text-primary-ink">{p.traffic}</p>
                {/if}
                <p class="mt-1 text-xs leading-snug text-muted-foreground">{p.audience}</p>
                {#if !p.hook}
                  <!-- The restaurant's own placements show their line on the pieces slide. -->
                  <p class="mt-1.5 text-xs leading-snug text-foreground/80 italic">
                    &ldquo;{p.wording}&rdquo;
                  </p>
                {/if}
              </div>
            </li>
          {/each}
        </ol>
      </div>
    {/each}
  </div>
</SlideShell>

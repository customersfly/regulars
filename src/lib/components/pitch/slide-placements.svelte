<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import { GENERIC, GENERIC_PLACEMENTS, type PlacementGroup } from './prospects';
  import type { SlideProps } from './slides';

  let { prospect = null }: SlideProps = $props();

  const who = $derived(prospect ?? GENERIC);
  const placements = $derived(prospect?.placements ?? GENERIC_PLACEMENTS);

  const GROUPS: { key: PlacementGroup; title: (name: string) => string }[] = [
    { key: 'yours', title: (name) => `At ${name}` },
    { key: 'neighbours', title: () => 'Next door' },
    { key: 'institutions', title: () => 'Around town' }
  ];

  const sections = $derived(
    GROUPS.map((g) => ({
      ...g,
      items: placements.filter((p) => p.group === g.key)
    })).filter((g) => g.items.length)
  );
</script>

<div class="mx-auto w-full max-w-6xl px-6 py-16">
  <div class="max-w-2xl">
    <p use:reveal class="text-sm font-semibold tracking-[0.2em] text-primary-ink uppercase">
      Where the codes go
    </p>
    <h2
      use:reveal={80}
      class="mt-4 font-display text-[clamp(2.2rem,5.5vw,3.8rem)] leading-[1.06] font-semibold tracking-tight text-balance"
    >
      {#if prospect}
        Every door on Trapelo Road.
      {:else}
        Wherever a guest is already waiting.
      {/if}
    </h2>
    <p use:reveal={160} class="mt-6 text-lg leading-relaxed text-pretty text-muted-foreground">
      One offer, one signup page, one QR code — printed wherever people already stand still.
      Ranked by how many eyes pass it. We print and place these for you; the pieces are at the
      end.
    </p>
  </div>

  <div class="mt-8 grid gap-4 lg:grid-cols-3">
    {#each sections as { key, title, items }, g (key)}
      <div use:reveal={240 + g * 100} class="rounded-3xl border bg-card p-4">
        <p class="text-xs font-semibold tracking-[0.18em] text-muted-foreground uppercase">
          {title(who.shortName)}
        </p>
        <ol class="mt-4 flex flex-col divide-y">
          {#each items as p (p.tier)}
            <li class="flex gap-3.5 py-2.5 first:pt-0 last:pb-0">
              <span
                class="w-7 shrink-0 font-display text-2xl leading-none font-semibold text-border tabular-nums"
              >
                {p.tier}
              </span>
              <div class="min-w-0">
                <p class="text-sm font-semibold tracking-tight">{p.place}</p>
                {#if p.traffic}
                  <p class="mt-0.5 text-xs leading-snug text-primary-ink">{p.traffic}</p>
                {/if}
                <p class="mt-0.5 text-xs leading-snug text-muted-foreground">{p.audience}</p>
                {#if !p.hook}
                  <!-- The restaurant's own placements show their line on the pieces slide. -->
                  <p class="mt-1 text-xs leading-snug text-foreground/80 italic">“{p.wording}”</p>
                {/if}
              </div>
            </li>
          {/each}
        </ol>
      </div>
    {/each}
  </div>
</div>

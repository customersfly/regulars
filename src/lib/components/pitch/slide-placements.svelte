<script lang="ts">
  import { reveal } from '#lib/attachments/reveal.js';
  import SlideShell from './slide-shell.svelte';
  import { PLACEMENTS, SAMPLE, type PlacementGroup } from './sample.js';

  let { index }: { index: number } = $props();

  const GROUPS: { key: PlacementGroup; title: string }[] = [
    { key: 'yours', title: `At ${SAMPLE.name}` },
    { key: 'neighbours', title: 'Next door' },
    { key: 'institutions', title: 'Around town' },
  ];

  // The rank runs across the groups, so it is the placement's place in the whole list.
  const sections = GROUPS.map((group) => ({
    ...group,
    items: PLACEMENTS.flatMap((placement, i) =>
      placement.group === group.key ? [{ ...placement, rank: i + 1 }] : [],
    ),
  }));
</script>

<SlideShell eyebrow="Where the codes go" {index}>
  {#snippet title()}
    Wherever a guest is already waiting.
  {/snippet}
  {#snippet lede()}
    One offer, one signup page, one QR code, printed wherever people already stand still, ranked by
    how many eyes pass it. The pieces themselves are at the end.
  {/snippet}

  <div class="grid gap-5 lg:grid-cols-3">
    {#each sections as { key, title, items }, g (key)}
      <div {@attach reveal(240 + g * 100)} class="rounded-3xl bg-background p-5 shadow-hard">
        <p class="font-bold">{title}</p>
        <ol class="mt-3.5 flex flex-col divide-y divide-muted">
          {#each items as placement (placement.rank)}
            <li class="flex gap-4 py-2.5 first:pt-0 last:pb-0">
              <!-- A faint ranking mark, drawn as generated content; the list is ordered. -->
              <span
                class="w-8 shrink-0 font-display text-[2rem] leading-none text-foreground/15 before:content-[attr(data-n)]"
                data-n={placement.rank}
                aria-hidden="true"
              ></span>
              <div class="min-w-0">
                <p class="font-bold">{placement.place}</p>
                <p class="mt-0.5 text-xs leading-snug text-muted-foreground">
                  {placement.audience}
                </p>
                {#if placement.wording}
                  <!-- The restaurant's own pieces show their line on the pieces slide. -->
                  <p class="mt-1.5 text-xs leading-snug text-muted-foreground">
                    &ldquo;{placement.wording}&rdquo;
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

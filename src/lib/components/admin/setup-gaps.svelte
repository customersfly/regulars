<script lang="ts">
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import { Badge } from '$lib/components/ui/badge';
  import type { SetupCheck, SetupCheckKey, SetupState } from '$lib/server/setup-state';

  /**
   * What a restaurant still needs, rendered the same way in the list and on
   * the detail page so the two can never disagree about "ready".
   *
   * `chips` is the list card: each gap a wrapping pill, so a restaurant with
   * four of them stays one glanceable line rather than growing the card past
   * its neighbours. `full` adds the consequence under each, which is the whole
   * point of the detail page — a gap nobody can act on is just a dot.
   * `compact` is the original table cell: labels only, stacked. `checklist` is
   * the settings page's opening panel: **every** check, settled ones ticked
   * beside outstanding ones, each outstanding one linking to the section that
   * repairs it — a list of five with two left is progress, where a list of the
   * two alone is only ever a complaint.
   *
   * `checklist` is the one variant that needs the checks it is *not* being
   * given: `SetupState` carries the gaps, and the full list lives in
   * `$lib/server/setup-state`, which a component cannot import from. So the
   * page's load hands `SETUP_CHECKS` over as `checks` — the same array, from
   * the same module the verdict came from, rather than a second copy of the
   * copy.
   *
   * Deliberately muted rather than destructive. Every restaurant created five
   * minutes ago has gaps by construction, so red would be permanent on new
   * rows and teach the eye to skip the column — the same reasoning the
   * scheduled-jobs card records for its deliberately-not-red "Never run".
   */
  let {
    state,
    variant = 'compact',
    checks = [],
    targets = {}
  }: {
    state: SetupState;
    variant?: 'compact' | 'full' | 'chips' | 'checklist';
    /** Required by `checklist`, ignored by every other variant. */
    checks?: readonly SetupCheck[];
    /**
     * Where the fix for each outstanding check lives, when there is one. An
     * `external` target is on another surface — the owner's Settings — and
     * opens in a new tab, marked as leaving the page (decisions.md §54).
     */
    targets?: Partial<Record<SetupCheckKey, { href: string; external?: boolean }>>;
  } = $props();

  // Membership rather than a second evaluation of the rules: the verdict is
  // `setupGaps`'s to make, and this only asks which side of it a check is on.
  let outstanding = $derived(
    new Set<SetupCheckKey>(state.kind === 'gaps' ? state.gaps.map((gap) => gap.key) : [])
  );
</script>

{#if state.kind === 'demo'}
  <span class="text-sm text-muted-foreground">Not applicable</span>
{:else if variant === 'checklist'}
  <!-- Every check, in `SETUP_CHECKS` order, whichever side of the verdict it
       fell on. A settled one is a tick and its name; an outstanding one keeps
       the consequence and gains the way to fix it, because this panel opens
       the page the repair happens on. -->
  <ul class="flex flex-col divide-y">
    {#each checks as check (check.key)}
      {@const missing = outstanding.has(check.key)}
      {@const target = targets[check.key]}
      <li class="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
        {#if missing}
          <CircleAlertIcon class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        {:else}
          <CircleCheckIcon class="mt-0.5 size-4 shrink-0 text-primary-ink" />
        {/if}
        <div class="min-w-0 flex-1">
          <p class={missing ? 'text-sm font-medium' : 'text-sm text-muted-foreground'}>
            {missing ? check.label : check.have}
          </p>
          {#if missing}
            <p class="mt-0.5 text-xs leading-relaxed text-muted-foreground">{check.consequence}</p>
          {/if}
        </div>
        {#if missing && target}
          <!-- Named per check: five links reading "Fix" is five identical
               stops for anyone tabbing the list. -->
          <a
            href={target.href}
            target={target.external ? '_blank' : undefined}
            rel={target.external ? 'noopener' : undefined}
            aria-label={target.external
              ? `Fix in Owner view: ${check.label}`
              : `Fix: ${check.label}`}
            class="inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            {target.external ? 'Fix in Owner view' : 'Fix'}
            {#if target.external}<ArrowUpRightIcon class="size-3" />{/if}
          </a>
        {/if}
      </li>
    {/each}
  </ul>
{:else if state.kind === 'ready'}
  {#if variant === 'chips'}
    <!-- The one place "ready" is stated as a sentence rather than a badge: in
         the card it sits where a list of gaps otherwise would, and a lone pill
         reading "Ready" there looks like the first of several. -->
    <p class="flex items-center gap-1.5 text-sm text-muted-foreground">
      <CircleCheckIcon class="size-4 shrink-0 text-primary-ink" />
      Nothing outstanding
    </p>
  {:else}
    <Badge variant="secondary" class="rounded-full">Ready</Badge>
  {/if}
{:else if variant === 'chips'}
  <ul class="flex flex-wrap gap-1.5">
    {#each state.gaps as gap (gap.key)}
      <li>
        <span
          class="flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground"
        >
          <CircleAlertIcon class="size-3 shrink-0" />
          {gap.label}
        </span>
      </li>
    {/each}
  </ul>
{:else if variant === 'full'}
  <!-- Two columns past a phone: the consequences are a paragraph each, and five
       of them in one column is a wall the eye stops reading three gaps in.
       Each cell is an independent item, so a grid changes nothing about the
       order they are read in. -->
  <ul class="grid gap-3 sm:grid-cols-2 sm:gap-x-6">
    {#each state.gaps as gap (gap.key)}
      <li class="h-full rounded-lg border bg-background/40 p-3 text-sm">
        <span class="flex items-center gap-1.5 font-medium">
          <CircleAlertIcon class="size-3.5 shrink-0 text-muted-foreground" />
          {gap.label}
        </span>
        <p class="mt-1 text-xs text-muted-foreground">{gap.consequence}</p>
      </li>
    {/each}
  </ul>
{:else}
  <ul class="flex flex-col gap-0.5">
    {#each state.gaps as gap (gap.key)}
      <li class="text-sm">
        <span class="flex items-center gap-1.5 text-muted-foreground">
          <CircleAlertIcon class="size-3.5 shrink-0" />
          {gap.label}
        </span>
      </li>
    {/each}
  </ul>
{/if}

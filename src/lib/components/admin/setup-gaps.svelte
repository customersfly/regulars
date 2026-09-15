<script lang="ts">
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import { Badge } from '$lib/components/ui/badge';
  import type { SetupCheck, SetupCheckKey, SetupState } from '$lib/server/setup-state';

  /**
   * What a restaurant still needs, in four variants: `chips` (list card),
   * `full` (detail page, with consequences), `compact` (table cell) and
   * `checklist` (settings page, every check). `checklist` needs the full
   * `SETUP_CHECKS` list as `checks`, because a component cannot import it from
   * `$lib/server`. Muted, not destructive: every new restaurant has gaps.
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
    /** Where each outstanding check is fixed; `external` opens the owner's Settings in a new tab. */
    targets?: Partial<Record<SetupCheckKey, { href: string; external?: boolean }>>;
  } = $props();

  // Membership only: the verdict is `setupGaps`'s to make.
  let outstanding = $derived(
    new Set<SetupCheckKey>(state.kind === 'gaps' ? state.gaps.map((gap) => gap.key) : [])
  );
</script>

{#if state.kind === 'demo'}
  <span class="text-sm text-muted-foreground">Not applicable</span>
{:else if variant === 'checklist'}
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
          <!-- Named per check, or a screen reader hears "Fix" five times. -->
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

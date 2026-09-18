<script lang="ts">
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import CheckIcon from '@lucide/svelte/icons/check';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import Chip from '$lib/components/admin/chip.svelte';
  import { OUTLINE_BUTTON } from '$lib/components/admin/buttons';
  import { Button } from '$lib/components/ui/button';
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
  <span class="text-[13px] text-muted-foreground">Not applicable</span>
{:else if variant === 'checklist'}
  <ul class="flex flex-col divide-y divide-background">
    {#each checks as check (check.key)}
      {@const missing = outstanding.has(check.key)}
      {@const target = targets[check.key]}
      <li class="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
        {#if missing}
          <CircleAlertIcon class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        {:else}
          <CheckIcon class="size-5 shrink-0" aria-hidden="true" />
        {/if}
        <div class="min-w-0 flex-1">
          <p class={['text-sm font-semibold', missing && 'text-muted-foreground']}>
            {missing ? `${check.label}: ${check.consequence}` : check.have}
          </p>
        </div>
        {#if missing && target}
          <!-- Named per check, or a screen reader hears "Fix" five times. -->
          <Button
            href={target.href}
            target={target.external ? '_blank' : undefined}
            rel={target.external ? 'noopener' : undefined}
            aria-label={target.external
              ? `Fix in Owner view: ${check.label}`
              : `Fix: ${check.label}`}
            variant="outline"
            size="cta-sm"
            class="shrink-0 {OUTLINE_BUTTON}"
          >
            {target.external ? 'Fix in Owner view' : 'Fix'}
            {#if target.external}<ArrowUpRightIcon class="size-3" />{/if}
          </Button>
        {/if}
      </li>
    {/each}
  </ul>
{:else if state.kind === 'ready'}
  {#if variant === 'chips'}
    <Chip size="sm">
      <CheckIcon class="size-3.5 shrink-0" aria-hidden="true" />
      Nothing outstanding
    </Chip>
  {:else}
    <Chip size="sm">Ready</Chip>
  {/if}
{:else if variant === 'chips'}
  <ul class="flex flex-wrap gap-1.5">
    {#each state.gaps as gap (gap.key)}
      <li>
        <Chip size="sm" class="text-muted-foreground">
          <CircleAlertIcon class="size-3.5 shrink-0" aria-hidden="true" />
          {gap.label}
        </Chip>
      </li>
    {/each}
  </ul>
{:else if variant === 'full'}
  <ul class="grid gap-3 sm:grid-cols-2 sm:gap-x-6">
    {#each state.gaps as gap (gap.key)}
      <li class="h-full rounded-xl bg-background p-3.5">
        <span class="flex items-center gap-2 text-sm font-bold">
          <CircleAlertIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          {gap.label}
        </span>
        <p class="mt-1 text-[13px] leading-relaxed text-muted-foreground">{gap.consequence}</p>
      </li>
    {/each}
  </ul>
{:else}
  <ul class="flex flex-col gap-1">
    {#each state.gaps as gap (gap.key)}
      <li>
        <span class="flex items-center gap-1.5 text-[13px] text-muted-foreground">
          <CircleAlertIcon class="size-3.5 shrink-0" aria-hidden="true" />
          {gap.label}
        </span>
      </li>
    {/each}
  </ul>
{/if}

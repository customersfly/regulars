<script lang="ts">
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import CheckIcon from '@lucide/svelte/icons/check';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import { Button } from '#lib/components/ui/button/index.js';
  import type { SetupCheck, SetupCheckKey } from '#lib/server/setup-state.js';

  /**
   * Every setup check, settled or not, each gap with what it silently stops
   * and where it is fixed. `checks` travels with the page data: a component
   * cannot import `#lib/server`.
   */
  let {
    checks,
    gaps,
    targets
  }: {
    checks: readonly SetupCheck[];
    gaps: readonly SetupCheck[];
    /** `external` opens the owner's Settings in a new tab. */
    targets: Record<SetupCheckKey, { href: string; external?: boolean }>;
  } = $props();

  let missing = $derived(new Set(gaps.map((gap) => gap.key)));
</script>

<ul class="flex flex-col divide-y divide-background">
  {#each checks as check (check.key)}
    {@const target = targets[check.key]}
    <li class="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
      {#if missing.has(check.key)}
        <CircleAlertIcon class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <p class="min-w-0 flex-1 text-sm text-muted-foreground">
          <span class="font-semibold text-foreground">{check.label}.</span>
          {check.consequence}
        </p>
        <Button
          href={target.href}
          target={target.external ? '_blank' : undefined}
          rel={target.external ? 'noopener' : undefined}
          variant="cta-outline"
          size="cta-sm"
        >
          Fix<span class="sr-only"
            >: {check.label}{target.external ? ' (opens in a new tab)' : ''}</span
          >
          {#if target.external}<ArrowUpRightIcon data-icon="inline-end" aria-hidden="true" />{/if}
        </Button>
      {:else}
        <CheckIcon class="size-5 shrink-0" aria-hidden="true" />
        <p class="min-w-0 flex-1 text-sm font-semibold">{check.have}</p>
      {/if}
    </li>
  {/each}
</ul>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { page } from '$app/state';
  import * as Command from '#lib/components/ui/command/index.js';
  import * as Popover from '#lib/components/ui/popover/index.js';
  import CheckIcon from '@lucide/svelte/icons/check';
  import { cn } from '#lib/utils.js';

  interface Restaurant {
    id: string;
    slug: string;
    name: string;
  }

  /**
   * "Switch restaurant" for the restaurant band (owner dashboard and admin console):
   * a searchable list that opens the same section under another restaurant. The
   * band draws its own trigger and names where a restaurant's pages live.
   */
  let {
    restaurants,
    current,
    baseOf,
    trigger
  }: {
    restaurants: readonly Restaurant[];
    current: Restaurant;
    /** A restaurant's own pages, the prefix every section of the band sits under. */
    baseOf: (restaurant: Restaurant) => string;
    /** The button, given the trigger's props: a disclosure button, not a combobox. */
    trigger: Snippet<[Record<string, unknown>]>;
  } = $props();

  const uid = $props.id();
  let open = $state(false);

  /** The same section under another restaurant; anything deeper names a record and is dropped. */
  function switchTo(restaurant: Restaurant): string {
    const [section] = page.url.pathname.slice(baseOf(current).length).split('/').filter(Boolean);
    return `${baseOf(restaurant)}${section ? `/${section}` : ''}`;
  }
</script>

<Popover.Root bind:open>
  <!-- bits-ui points `aria-controls` at a dialog and supplies the aria attributes. -->
  <Popover.Trigger>
    {#snippet child({ props })}
      {@render trigger(props)}
    {/snippet}
  </Popover.Trigger>
  <Popover.Content class="p-0" align="start">
    <Command.Root>
      <!-- A combobox names the list it filters (bits-ui leaves it off). -->
      <Command.Input
        placeholder="Search restaurants…"
        aria-label="Search restaurants"
        aria-controls="{uid}-list"
      />
      <Command.List id="{uid}-list">
        <Command.Empty>No restaurant found.</Command.Empty>
        <Command.Group value="restaurants">
          {#each restaurants as rest (rest.id)}
            <!-- Keyed on the slug, which is unique; two restaurants can share a name. -->
            <Command.LinkItem
              value={rest.slug}
              keywords={[rest.name]}
              href={switchTo(rest)}
              onSelect={() => (open = false)}
              aria-current={rest.id === current.id ? 'true' : undefined}
            >
              <CheckIcon class={cn(rest.id !== current.id && 'text-transparent')} />
              <span class="truncate">{rest.name}</span>
            </Command.LinkItem>
          {/each}
        </Command.Group>
      </Command.List>
    </Command.Root>
  </Popover.Content>
</Popover.Root>

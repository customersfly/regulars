<script lang="ts" module>
  // Most restaurants here are in the United States, so its zones lead, east to west.
  const US_ZONES = [
    'America/New_York',
    'America/Chicago',
    'America/Denver',
    'America/Phoenix',
    'America/Los_Angeles',
    'America/Anchorage',
    'Pacific/Honolulu',
  ];

  /** The zone's everyday name, "Eastern Time", where the runtime knows one. */
  function generic(zone: string): string | null {
    try {
      const name = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longGeneric' })
        .formatToParts(new Date(0))
        .find((part) => part.type === 'timeZoneName')?.value;
      return name && !name.startsWith('GMT') ? name : null;
    } catch {
      return null;
    }
  }
</script>

<script lang="ts">
  import { zoneLabel } from '#lib/format.js';
  import * as Command from '#lib/components/ui/command/index.js';
  import { describedBy, getFieldContext } from '#lib/components/ui/field/field-context.svelte.js';
  import * as Popover from '#lib/components/ui/popover/index.js';
  import CheckIcon from '@lucide/svelte/icons/check';
  import ChevronsUpDownIcon from '@lucide/svelte/icons/chevrons-up-down';

  /**
   * The restaurant's time zone, picked from the zones the server's runtime lists, searchable by
   * city, region or name, the United States first. A Places lookup may fill in a zone's other
   * name, which is as good. A hidden input posts the name, so it sits in a remote form like any
   * field.
   */
  let {
    value = $bindable(),
    zones,
    name,
    id,
    invalid = false,
  }: {
    value: string;
    /** Every IANA zone the server supports. */
    zones: readonly string[];
    name: string;
    id: string;
    invalid?: boolean;
  } = $props();

  // A hint or error in the same `Field` describes the button, as it would an input.
  const field = getFieldContext();

  const uid = $props.id();
  let open = $state(false);

  let groups = $derived.by(() => {
    const known = new Set(zones);
    const us = US_ZONES.filter((zone) => known.has(zone));
    const rest = zones.filter((zone) => !US_ZONES.includes(zone));
    return [
      { heading: 'United States', zones: us },
      { heading: 'Everywhere else', zones: rest },
    ].filter((group) => group.zones.length);
  });
  let names = $derived(new Map(zones.map((zone) => [zone, generic(zone)])));
</script>

<input type="hidden" {name} {value} />
<Popover.Root bind:open>
  <Popover.Trigger>
    {#snippet child({ props })}
      <!-- Drawn as the field it opens onto; the label's "for" is this id. -->
      <button
        {...props}
        type="button"
        {id}
        data-invalid={invalid || undefined}
        aria-describedby={describedBy(undefined, field)}
        class="flex min-h-12 w-full min-w-0 items-center gap-2.5 rounded-xl border-2 border-input bg-background px-3.5 py-2 text-left text-base transition-colors data-invalid:border-destructive sm:max-w-xs md:text-small"
      >
        <span class="min-w-0 flex-1 truncate">
          {#if value}
            {zoneLabel(value)}
            <span class="text-muted-foreground">· {value}</span>
          {:else}
            <span class="text-muted-foreground">Choose a time zone</span>
          {/if}
        </span>
        <ChevronsUpDownIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
    {/snippet}
  </Popover.Trigger>
  <Popover.Content class="w-(--bits-popover-anchor-width) min-w-72 p-0" align="start">
    <Command.Root>
      <Command.Input
        placeholder="A city, region or zone"
        aria-label="Search time zones"
        aria-controls="{uid}-list"
      />
      <Command.List id="{uid}-list">
        <Command.Empty>No time zone has that name. Try the nearest large city.</Command.Empty>
        {#each groups as group (group.heading)}
          <Command.Group heading={group.heading} value={group.heading}>
            {#each group.zones as zone (zone)}
              <Command.Item
                value={zone}
                keywords={[zoneLabel(zone), names.get(zone) ?? '']}
                onSelect={() => {
                  value = zone;
                  open = false;
                }}
              >
                <CheckIcon class={[zone !== value && 'opacity-0']} />
                <span class="flex min-w-0 flex-col">
                  <span class="truncate">{zoneLabel(zone)}</span>
                  <span class="truncate text-xs text-muted-foreground">
                    {[names.get(zone), zone].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </Command.Item>
            {/each}
          </Command.Group>
        {/each}
      </Command.List>
    </Command.Root>
  </Popover.Content>
</Popover.Root>

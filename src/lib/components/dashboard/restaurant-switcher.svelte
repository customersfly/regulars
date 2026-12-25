<script lang="ts">
  import { page } from '$app/state';
  import * as Command from '#lib/components/ui/command/index.js';
  import * as Popover from '#lib/components/ui/popover/index.js';
  import CheckIcon from '@lucide/svelte/icons/check';
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';

  interface Choice {
    id: string;
    name: string;
    slug: string;
  }

  /**
   * The band's name as a switcher: a searchable list that opens the same section of another
   * restaurant's dashboard. Rendered inside the band's `h1`, so the button is the heading.
   */
  let { restaurants, current }: { restaurants: readonly Choice[]; current: Choice } = $props();

  const SEARCH_FROM = 6;
  const uid = $props.id();
  let open = $state(false);

  /** The same section under another restaurant; anything deeper names a record and is dropped. */
  function switchTo(r: Choice): string {
    const rest = page.url.pathname.slice(`/dashboard/${current.slug}`.length);
    const [section] = rest.split('/').filter(Boolean);
    return `/dashboard/${r.slug}${section ? `/${section}` : ''}`;
  }
</script>

<Popover.Root bind:open>
  <Popover.Trigger>
    {#snippet child({ props })}
      <button {...props} type="button" class="group/name rounded-xl text-left text-balance">
        <!-- No spoken suffix: it would join the heading's name; the trigger says it opens a popup. -->
        {current.name}
        <ChevronDownIcon
          class="ms-0.5 inline-block size-6 align-[-0.12em] text-muted-foreground transition-[color,rotate] group-hover/name:text-foreground group-aria-expanded/name:rotate-180 motion-reduce:transition-none sm:size-7"
          aria-hidden="true"
        />
      </button>
    {/snippet}
  </Popover.Trigger>
  <Popover.Content class="p-0" align="start">
    <Command.Root>
      <!-- A handful is read at a glance; a search box earns its place past that. -->
      {#if restaurants.length >= SEARCH_FROM}
        <Command.Input
          placeholder="Search restaurants…"
          aria-label="Search restaurants"
          aria-controls="{uid}-list"
        />
      {/if}
      <Command.List id="{uid}-list">
        <Command.Empty>No restaurant has that name.</Command.Empty>
        <Command.Group value="restaurants">
          {#each restaurants as r (r.id)}
            <!-- Valued by the slug, which is unique; two restaurants can share a name. -->
            <Command.LinkItem
              value={r.slug}
              keywords={[r.name]}
              href={switchTo(r)}
              onSelect={() => (open = false)}
              aria-current={r.id === current.id ? 'true' : undefined}
            >
              <CheckIcon class={[r.id !== current.id && 'opacity-0']} />
              <span class="truncate">{r.name}</span>
            </Command.LinkItem>
          {/each}
        </Command.Group>
      </Command.List>
    </Command.Root>
  </Popover.Content>
</Popover.Root>

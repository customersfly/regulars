<script lang="ts">
  import { onDestroy } from 'svelte';
  import { isHttpError } from '@sveltejs/kit';
  import * as Command from '#lib/components/ui/command/index.js';
  import * as Popover from '#lib/components/ui/popover/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import SearchIcon from '@lucide/svelte/icons/search';
  import type { PlaceDetails, PlaceSuggestion } from '#lib/server/places.js';
  import { placeDetails, suggestPlaces } from './places.remote';

  let { label, onselect }: { label: string; onselect: (details: PlaceDetails) => void } = $props();

  let open = $state(false);
  let query = $state('');
  let suggestions = $state.raw<PlaceSuggestion[]>([]);
  let loading = $state(false);
  let problem = $state<string | null>(null);

  // One token spans "type, then pick", so Google bills it as a single session.
  let sessionToken = crypto.randomUUID();
  let timer: ReturnType<typeof setTimeout> | undefined;
  // The latest search; an answer to any earlier one is dropped.
  let latest = 0;

  onDestroy(() => clearTimeout(timer));

  const messageOf = (e: unknown) =>
    isHttpError(e) ? e.body.message : 'Place search is unavailable. Fill in the fields by hand.';

  // Debounced, and only the latest search may answer, so a slow earlier answer never
  // replaces the suggestions for what is typed now.
  function search() {
    clearTimeout(timer);
    problem = null;
    const run = ++latest;
    const q = query.trim();
    if (q.length < 2) {
      suggestions = [];
      loading = false;
      return;
    }
    loading = true;
    timer = setTimeout(async () => {
      try {
        const found = await suggestPlaces({ input: q, sessionToken });
        if (run !== latest) return;
        suggestions = found;
      } catch (e) {
        if (run !== latest) return;
        suggestions = [];
        problem = messageOf(e);
      } finally {
        if (run === latest) loading = false;
      }
    }, 250);
  }

  async function choose(suggestion: PlaceSuggestion) {
    open = false;
    query = '';
    suggestions = [];
    // A lookup still waiting its 250 ms would be billed and then dropped.
    clearTimeout(timer);
    ++latest;
    loading = true;
    try {
      onselect(await placeDetails({ placeId: suggestion.placeId, sessionToken }));
      problem = null;
    } catch (e) {
      problem = messageOf(e);
    } finally {
      loading = false;
      sessionToken = crypto.randomUUID();
    }
  }
</script>

<Popover.Root bind:open>
  <Popover.Trigger>
    {#snippet child({ props })}
      <!-- Drawn as the field it opens onto; the label is the fields' "for" this id. -->
      <button
        {...props}
        type="button"
        id="place-search"
        class="flex min-h-12 w-full min-w-0 items-center gap-2.5 rounded-xl border-2 border-input bg-background px-3.5 py-2 text-left text-base text-muted-foreground transition-colors md:text-small"
      >
        <SearchIcon class="size-4 shrink-0" aria-hidden="true" />
        <span class="min-w-0 flex-1 truncate">{label}</span>
        {#if loading && !open}<Spinner class="size-4 shrink-0" />{/if}
      </button>
    {/snippet}
  </Popover.Trigger>
  <Popover.Content class="w-(--bits-popover-anchor-width) min-w-72 p-0" align="start">
    <Command.Root shouldFilter={false}>
      <Command.Input
        bind:value={query}
        oninput={search}
        placeholder="The restaurant’s name and town"
      />
      <Command.List>
        <Command.Empty>
          {#if loading}
            Searching…
          {:else if query.trim().length < 2}
            Type at least two letters.
          {:else if problem}
            {problem}
          {:else}
            No restaurant found.
          {/if}
        </Command.Empty>
        <Command.Group value="places">
          {#each suggestions as suggestion (suggestion.placeId)}
            <Command.Item value={suggestion.placeId} onSelect={() => choose(suggestion)}>
              <div class="flex min-w-0 flex-col">
                <span class="truncate font-semibold">{suggestion.mainText}</span>
                <span class="truncate text-xs text-muted-foreground">
                  {suggestion.secondaryText}
                </span>
              </div>
            </Command.Item>
          {/each}
        </Command.Group>
      </Command.List>
    </Command.Root>
  </Popover.Content>
</Popover.Root>

{#if problem && !open}
  <p class="text-sm text-destructive">{problem}</p>
{/if}

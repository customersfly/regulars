<script lang="ts">
  import { onDestroy } from 'svelte';
  import * as Command from '$lib/components/ui/command';
  import * as Popover from '$lib/components/ui/popover';
  import { Spinner } from '$lib/components/ui/spinner';
  import SearchIcon from '@lucide/svelte/icons/search';
  import type { PlaceDetails, PlaceSuggestion } from '$lib/server/places';

  let { label, onselect }: { label: string; onselect: (details: PlaceDetails) => void } = $props();

  let open = $state(false);
  let query = $state('');
  let suggestions = $state.raw<PlaceSuggestion[]>([]);
  let loading = $state(false);
  let problem = $state<string | null>(null);

  // One token spans "type, then pick", so Google bills it as a single session.
  let sessionToken = crypto.randomUUID();
  let pending: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  onDestroy(() => {
    clearTimeout(timer);
    pending?.abort();
  });

  // A lapsed session redirects to the login page, which fetch follows and
  // reports as 200, so only a JSON answer counts.
  async function postJson<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal
    });
    if (!response.headers.get('content-type')?.includes('application/json')) {
      throw new Error('Your session has expired. Reload the page and sign in again.');
    }
    const data = await response.json();
    if (!response.ok) throw new Error(data?.message ?? 'Place search is unavailable.');
    return data;
  }

  const messageOf = (e: unknown) =>
    e instanceof Error ? e.message : 'Place search is unavailable.';

  // Debounced, and each keystroke aborts the last request, so a slow earlier
  // answer never replaces the suggestions for what is typed now.
  function search() {
    clearTimeout(timer);
    pending?.abort();
    const q = query.trim();
    if (q.length < 2) {
      suggestions = [];
      loading = false;
      return;
    }
    const controller = new AbortController();
    pending = controller;
    loading = true;
    timer = setTimeout(async () => {
      try {
        const data = await postJson<{ suggestions: PlaceSuggestion[] }>(
          '/admin/api/places/suggest',
          { input: q, sessionToken },
          controller.signal
        );
        suggestions = data.suggestions;
        problem = null;
      } catch (e) {
        if (controller.signal.aborted) return;
        suggestions = [];
        problem = messageOf(e);
      } finally {
        if (pending === controller) loading = false;
      }
    }, 250);
  }

  async function choose(suggestion: PlaceSuggestion) {
    open = false;
    query = '';
    suggestions = [];
    loading = true;
    try {
      onselect(
        await postJson<PlaceDetails>('/admin/api/places/details', {
          placeId: suggestion.placeId,
          sessionToken
        })
      );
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
      <!-- Drawn as the field it opens onto; the label is `restaurant-fields`' "for" this id. -->
      <button
        {...props}
        type="button"
        id="place-search"
        class="flex min-h-12 w-full min-w-0 items-center gap-2.5 rounded-xl border-2 border-input bg-background px-3.5 py-2 text-left text-base text-muted-foreground transition-colors outline-none focus-visible:border-ring md:text-[15px]"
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
        placeholder="The restaurant's name and town"
      />
      <Command.List>
        <Command.Empty>
          {#if loading}
            Searching…
          {:else if query.trim().length < 2}
            Type at least two letters.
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

{#if problem}
  <p class="text-sm text-destructive">{problem}</p>
{/if}

<script lang="ts">
  import { Input } from '$lib/components/ui/input';
  import { Spinner } from '$lib/components/ui/spinner';
  import SearchIcon from '@lucide/svelte/icons/search';

  interface Suggestion {
    placeId: string;
    mainText: string;
    secondaryText: string;
  }

  export interface PlaceDetails {
    placeId: string;
    name: string;
    address: string;
    timeZone: string;
    reviewUrl: string;
    /** The listing's own website; prefills an empty ordering-site field. */
    websiteUri: string;
    rating: number | null;
    userRatingCount: number | null;
  }

  let { onselect }: { onselect: (details: PlaceDetails) => void } = $props();

  let query = $state('');
  let suggestions = $state<Suggestion[]>([]);
  let highlighted = $state(-1);
  let loading = $state(false);
  let problem = $state<string | null>(null);
  // One token spans the whole "type, then pick" interaction so Google bills it
  // as a single session; a fresh one starts after each selection.
  let sessionToken = $state(crypto.randomUUID());

  // Our own endpoints sit behind the admin guard, which redirects rather than
  // 401s when a session lapses — fetch follows that into the login page and
  // reports 200. So never trust the status alone; require JSON back.
  async function postJson<T>(url: string, body: unknown, signal: AbortSignal): Promise<T> {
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
    return data as T;
  }

  // Debounce on the query alone. The cleanup both cancels the pending timer and
  // aborts a request already in flight, so a slower earlier response can never
  // overwrite the suggestions for what is now typed.
  $effect(() => {
    const q = query.trim();
    if (q.length < 2) {
      suggestions = [];
      loading = false;
      return;
    }
    const controller = new AbortController();
    loading = true;
    const timer = setTimeout(async () => {
      try {
        const data = await postJson<{ suggestions: Suggestion[] }>(
          '/admin/api/places/suggest',
          { input: q, sessionToken },
          controller.signal
        );
        suggestions = data.suggestions;
        highlighted = -1;
        problem = null;
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
        suggestions = [];
        problem = (e as Error).message;
      } finally {
        loading = false;
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  });

  async function choose(suggestion: Suggestion) {
    // Clearing the query first stops the debounce effect from firing another
    // search for the name we just filled in.
    query = '';
    suggestions = [];
    loading = true;
    try {
      const details = await postJson<PlaceDetails>(
        '/admin/api/places/details',
        { placeId: suggestion.placeId, sessionToken },
        new AbortController().signal
      );
      onselect(details);
      problem = null;
    } catch (e) {
      problem = (e as Error).message;
    } finally {
      loading = false;
      sessionToken = crypto.randomUUID();
    }
  }

  function onkeydown(event: KeyboardEvent) {
    if (suggestions.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      highlighted = (highlighted + 1) % suggestions.length;
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      highlighted = (highlighted - 1 + suggestions.length) % suggestions.length;
    } else if (event.key === 'Enter' && highlighted >= 0) {
      // Only swallow Enter when a suggestion is actually highlighted, so the
      // key still submits the form the rest of the time.
      event.preventDefault();
      choose(suggestions[highlighted]);
    } else if (event.key === 'Escape') {
      suggestions = [];
    }
  }
</script>

<div class="relative">
  <div class="relative">
    <SearchIcon
      class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
    />
    <Input
      bind:value={query}
      {onkeydown}
      autocomplete="off"
      role="combobox"
      aria-expanded={suggestions.length > 0}
      aria-controls="place-suggestions"
      placeholder="Search Google for the restaurant…"
      class="pl-9"
    />
    {#if loading}
      <Spinner class="absolute top-1/2 right-3 size-4 -translate-y-1/2" />
    {/if}
  </div>

  {#if suggestions.length > 0}
    <ul
      id="place-suggestions"
      role="listbox"
      class="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border bg-popover shadow-lg"
    >
      {#each suggestions as suggestion, i (suggestion.placeId)}
        <li role="option" aria-selected={i === highlighted}>
          <button
            type="button"
            class="block w-full px-3 py-2 text-left hover:bg-muted {i === highlighted
              ? 'bg-muted'
              : ''}"
            onmouseenter={() => (highlighted = i)}
            onclick={() => choose(suggestion)}
          >
            <span class="block text-sm font-medium">{suggestion.mainText}</span>
            <span class="block text-xs text-muted-foreground">{suggestion.secondaryText}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

{#if problem}
  <p class="mt-2 text-sm text-destructive">{problem}</p>
{/if}

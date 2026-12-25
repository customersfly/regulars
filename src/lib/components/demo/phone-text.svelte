<script lang="ts">
  import { countOf } from '#lib/format.js';

  /**
   * A text as the guest receives it: who sent it, then the received bubble, as on the landing
   * page. `live` makes its link a real one: only the visitor's own message goes anywhere.
   */
  let {
    from,
    body,
    segments,
    live = false,
  }: { from: string; body: string; segments: number; live?: boolean } = $props();

  let parts = $derived.by(() => {
    const match = live ? body.match(/https?:\/\/\S+/) : null;
    if (!match || match.index === undefined) return { before: body, url: null, after: '' };
    return {
      before: body.slice(0, match.index),
      url: match[0],
      after: body.slice(match.index + match[0].length),
    };
  });
</script>

<div class="flex w-full max-w-80 flex-col gap-1.5">
  <p class="pl-3.5 text-caption font-bold">{from} &middot; text message</p>
  <div class="flex min-w-0 items-end gap-1.5">
    <svg
      class="size-3.5 shrink-0 text-card"
      viewBox="0 0 14 14"
      aria-hidden="true"
      fill="currentColor"
    >
      <path d="M14 0v14C8 14 3 12 0 8c6 0 11-3 14-8z" />
    </svg>
    <p
      class="min-w-0 rounded-[1.25rem] rounded-bl-md bg-card px-4 py-3.5 text-caption leading-relaxed [overflow-wrap:anywhere] text-card-foreground shadow-hard sm:text-small"
    >
      {parts.before}{#if parts.url}
        <a
          href={parts.url}
          class="text-primary-ink underline underline-offset-2"
          data-sveltekit-preload-data={false}
        >
          {parts.url}
        </a>
      {/if}{parts.after}
    </p>
  </div>
  <p class="pl-5 text-caption text-muted-foreground">
    {countOf(segments, 'segment')}, {body.length} characters
  </p>
</div>

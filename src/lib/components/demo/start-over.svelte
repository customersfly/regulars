<script lang="ts">
  import RotateCcwIcon from '@lucide/svelte/icons/rotate-ccw';
  import { startAgain } from './demo.remote.js';

  /** "Start over" as a quiet link: a form, since it forgets the visitor's demo guest. */
  let { class: className = '' }: { class?: string } = $props();
</script>

<form
  {...startAgain.enhance(async ({ submit }) => {
    await submit();
    // The site scrolls smoothly, which would glide the redirect's jump to the top all the way
    // up from this button. Land there at once, on the start's heading.
    window.scrollTo({ top: 0, behavior: 'instant' });
    document.querySelector<HTMLElement>('#demo-start')?.focus({ preventScroll: true });
  })}
  class={['inline-flex', className]}
>
  <button
    type="submit"
    class="inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-sm font-medium underline underline-offset-4 hover:decoration-2"
  >
    <RotateCcwIcon class="size-3.5" aria-hidden="true" />
    Start over as a new guest
  </button>
</form>

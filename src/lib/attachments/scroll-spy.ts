import type { Attachment } from 'svelte/attachments';

/**
 * Reports which of the elements with these ids sits under a thin band of the viewport.
 * `rootMargin` shapes the band: keep it thin enough that at most one element intersects,
 * or the current one flickers between two. Attach it to the nav that lists the ids.
 */
export function scrollSpy(
  ids: readonly string[],
  rootMargin: string,
  onCurrent: (id: string) => void,
): Attachment {
  return () => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) onCurrent(entry.target.id);
      },
      { rootMargin },
    );
    for (const id of ids) {
      const element = document.getElementById(id);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  };
}

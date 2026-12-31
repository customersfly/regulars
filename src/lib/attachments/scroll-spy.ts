import type { Attachment } from 'svelte/attachments';

/**
 * Reports which of the elements with these ids sits under a thin band of the viewport.
 * `rootMargin` shapes the band: keep it thin enough that at most one element intersects,
 * or the current one flickers between two. `onOutside` reports each one that is not under it,
 * at the start and as it leaves; without it the last one seen stays current.
 */
export function scrollSpy(
  ids: readonly string[],
  rootMargin: string,
  onCurrent: (id: string) => void,
  onOutside?: (id: string) => void,
): Attachment {
  return () => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          if (isIntersecting) onCurrent(target.id);
          else onOutside?.(target.id);
        }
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

/**
 * Reports which of the elements with these ids is under a thin band of the
 * viewport: the later one in `ids` while the band straddles two, and `''` when
 * it holds none (above the first, past the last, or between two that do not
 * touch). `rootMargin` shapes the band. Call inside an `$effect` and return the
 * disconnect it hands back.
 */
export function spyOn(
  ids: readonly string[],
  rootMargin: string,
  onCurrent: (id: string) => void
): () => void {
  // Every element under the band, not only the last to enter: scrolling back
  // out of one leaves its neighbour current without that neighbour re-entering.
  const under = new Set<string>();
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting) under.add(target.id);
        else under.delete(target.id);
      }
      onCurrent(ids.findLast((id) => under.has(id)) ?? '');
    },
    { rootMargin }
  );
  for (const id of ids) {
    const element = document.getElementById(id);
    if (element) observer.observe(element);
  }
  return () => observer.disconnect();
}

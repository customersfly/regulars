/**
 * Reports which of the elements with these ids is under a thin band of the
 * viewport. `rootMargin` shapes the band: keep it thin enough that at most one
 * element intersects, or the current one flickers between two. Call inside an
 * `$effect` and return the disconnect it hands back.
 */
export function spyOn(
  ids: readonly string[],
  rootMargin: string,
  onCurrent: (id: string) => void
): () => void {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) if (entry.isIntersecting) onCurrent(entry.target.id);
    },
    { rootMargin }
  );
  for (const id of ids) {
    const element = document.getElementById(id);
    if (element) observer.observe(element);
  }
  return () => observer.disconnect();
}

import type { Attachment } from 'svelte/attachments';

let observer: IntersectionObserver | undefined;

function sharedObserver() {
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-revealed');
        observer?.unobserve(entry.target);
      }
    },
    { threshold: 0.15, rootMargin: '0px 0px -40px 0px' },
  );
  return observer;
}

/**
 * The pitch deck's entrance: fades an element in the first time it scrolls into view,
 * through the `reveal` utility, which it applies itself so content stays visible without
 * JS. Pass a delay in ms to stagger siblings. Nothing outside the deck uses it.
 */
export function reveal(delay = 0): Attachment<HTMLElement> {
  return (node) => {
    node.classList.add('reveal', 'js-reveal');
    if (delay) node.style.setProperty('--reveal-delay', `${delay}ms`);

    // Already on screen at mount: two frames so the hidden state paints first and the
    // entrance still plays.
    const rect = node.getBoundingClientRect();
    if (rect.top < window.innerHeight && rect.bottom > 0) {
      requestAnimationFrame(() => requestAnimationFrame(() => node.classList.add('is-revealed')));
      return;
    }

    const io = sharedObserver();
    io.observe(node);
    return () => io.unobserve(node);
  };
}

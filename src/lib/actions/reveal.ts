import type { Action } from 'svelte/action';

let observer: IntersectionObserver | undefined;

function getObserver() {
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-revealed');
          observer?.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.15, rootMargin: '0px 0px -40px 0px' }
  );
  return observer;
}

/**
 * Fades an element in the first time it scrolls into view, through the
 * `reveal` utility in layout.css, which it applies itself. Pass a delay in ms
 * to stagger siblings.
 */
export const reveal: Action<HTMLElement, number | undefined> = (node, delay = 0) => {
  node.classList.add('reveal', 'js-reveal');
  if (delay) node.style.setProperty('--reveal-delay', `${delay}ms`);

  // Elements already in the viewport at mount (above the fold) reveal without
  // waiting on the observer — double rAF so the hidden state paints first and
  // the entrance transition still plays.
  const rect = node.getBoundingClientRect();
  if (rect.top < window.innerHeight && rect.bottom > 0) {
    requestAnimationFrame(() => requestAnimationFrame(() => node.classList.add('is-revealed')));
    return;
  }

  const io = getObserver();
  io.observe(node);
  return {
    destroy() {
      io.unobserve(node);
    }
  };
};

import type { Action } from 'svelte/action';

/**
 * A horizontal tab rail that admits it scrolls.
 *
 * The segmented rails on the owner dashboard, the admin console, a
 * restaurant's band, the handbook and the demo dashboard all scroll sideways
 * on a phone rather than wrapping into two rows — which is right, except that
 * at 390px the strip simply ended mid-word with nothing to say more tabs lay
 * beyond it. "Failed sends" and "Handbook" were tabs nobody knew existed.
 *
 * Two things fix that, and this action owns both:
 *
 * - **The current tab is brought into view.** Opening "QR & print" on a phone
 *   used to land with that tab scrolled off the right edge, so the rail marked
 *   nothing the reader could see. It is centred when it sits outside the
 *   scroller's box — on mount, on resize, and whenever `aria-current` moves
 *   (a layout's rail survives navigation; the handbook's moves on scroll).
 *   Only when outside: a rail that re-centres on every change jumps under the
 *   thumb that just tapped it. `scrollLeft` is set directly rather than through
 *   `scrollIntoView`, which also scrolls the *page* to reveal the element and
 *   would yank a reader back up to the band from halfway down the results.
 * - **A clipped edge says so.** `data-fade-start` / `data-fade-end` are set on
 *   the scroller while content is hidden on that side, and the `rail-fade`
 *   utility in `layout.css` turns each into a fading edge. The attributes are
 *   the contract; the look lives in the stylesheet.
 *
 * Put it on the element that carries `overflow-x-auto`, and give that element
 * no background or border of its own — the mask fades everything it paints.
 */
export const rail: Action<HTMLElement> = (node) => {
  let frame = 0;

  function reveal() {
    // `aria-current="false"` is a valid value that means "not current".
    const current = node.querySelector<HTMLElement>('[aria-current]:not([aria-current="false"])');
    if (!current) return;
    const box = node.getBoundingClientRect();
    const item = current.getBoundingClientRect();
    if (item.left >= box.left && item.right <= box.right) return;
    node.scrollLeft += item.left + item.width / 2 - (box.left + box.width / 2);
  }

  function fade() {
    // A pixel of slack: fractional widths leave scrollLeft a hair short of its
    // maximum, which would keep a fade on an edge with nothing past it.
    const max = node.scrollWidth - node.clientWidth;
    node.toggleAttribute('data-fade-start', node.scrollLeft > 1);
    node.toggleAttribute('data-fade-end', node.scrollLeft < max - 1);
  }

  function update() {
    frame = 0;
    reveal();
    fade();
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(update);
  }

  // Resizing the scroller, or its track growing (a count badge appearing),
  // changes both what is clipped and whether the current tab is in view.
  const resize = new ResizeObserver(schedule);
  resize.observe(node);
  if (node.firstElementChild) resize.observe(node.firstElementChild);

  const mutation = new MutationObserver(schedule);
  mutation.observe(node, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['aria-current']
  });

  node.addEventListener('scroll', fade, { passive: true });
  update();

  return {
    destroy() {
      if (frame) cancelAnimationFrame(frame);
      resize.disconnect();
      mutation.disconnect();
      node.removeEventListener('scroll', fade);
    }
  };
};

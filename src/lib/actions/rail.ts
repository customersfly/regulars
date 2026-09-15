import type { Action } from 'svelte/action';

/**
 * A horizontal tab rail that admits it scrolls: the `aria-current` tab is
 * scrolled into view when it sits outside the box, and `data-fade-start` /
 * `data-fade-end` mark a clipped edge for the `rail-fade` utility in
 * `layout.css`. Put it on the `overflow-x-auto` element, with no background or
 * border of its own, since the mask fades everything it paints.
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
    // Not `scrollIntoView`, which also scrolls the page to the band.
    node.scrollLeft += item.left + item.width / 2 - (box.left + box.width / 2);
  }

  function fade() {
    // A pixel of slack: fractional widths leave scrollLeft a hair short of its maximum.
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

  // The track growing (a count badge appearing) changes what is clipped too.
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

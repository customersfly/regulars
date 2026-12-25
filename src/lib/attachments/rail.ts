import type { Attachment } from 'svelte/attachments';

/**
 * A horizontal tab rail that admits it scrolls: the `aria-current` tab is scrolled into
 * view when it sits outside the box, and `data-fade-start` / `data-fade-end` mark a clipped
 * edge for the `rail-fade` utility. Attach it to the `overflow-x-auto` element, which has
 * no background or border of its own, since the mask fades everything it paints.
 */
export const rail: Attachment<HTMLElement> = (node) => {
  let frame = 0;

  function reveal() {
    const current = node.querySelector<HTMLElement>('[aria-current]:not([aria-current="false"])');
    if (!current) return;
    const box = node.getBoundingClientRect();
    const item = current.getBoundingClientRect();
    // A tab under a fade is half hidden, so it counts as outside. An edge only fades
    // once there is more to scroll that way.
    const max = node.scrollWidth - node.clientWidth;
    const fadeWidth = 2.5 * parseFloat(getComputedStyle(document.documentElement).fontSize);
    const start = box.left + (node.scrollLeft > 1 ? fadeWidth : 0);
    const end = box.right - (node.scrollLeft < max - 1 ? fadeWidth : 0);
    if (item.left >= start && item.right <= end) return;
    // Not `scrollIntoView`, which would also scroll the page to the rail.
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

  // The track growing (a count appearing) changes what is clipped too.
  const resize = new ResizeObserver(schedule);
  resize.observe(node);
  if (node.firstElementChild) resize.observe(node.firstElementChild);

  const mutation = new MutationObserver(schedule);
  mutation.observe(node, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['aria-current'],
  });

  node.addEventListener('scroll', fade, { passive: true });
  update();

  return () => {
    if (frame) cancelAnimationFrame(frame);
    resize.disconnect();
    mutation.disconnect();
    node.removeEventListener('scroll', fade);
  };
};

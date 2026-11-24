import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';
import { createTV } from 'tailwind-variants/lite';

/**
 * The type sizes `layout.css` adds to Tailwind's scale. Without them the merge
 * reads `text-caption` as a colour and drops it beside `text-muted-foreground`.
 */
const twMerge = extendTailwindMerge({
  extend: { theme: { text: ['caption', 'small', 'lede'] } }
});

/**
 * `tailwind-variants` with the same merge rules as `cn`: the lite entry has no
 * merger of its own and calls ours, so the bundle carries one.
 */
export const tv = createTV({ twMerge });

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** A link's host, the part a reader checks at a glance. One that will not parse is shown as typed. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type WithoutChild<T> = T extends { child?: any } ? Omit<T, 'child'> : T;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type WithoutChildren<T> = T extends { children?: any } ? Omit<T, 'children'> : T;
export type WithoutChildrenOrChild<T> = WithoutChildren<WithoutChild<T>>;
export type WithElementRef<T, U extends HTMLElement = HTMLElement> = T & { ref?: U | null };

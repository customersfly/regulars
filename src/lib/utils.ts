import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';
import { createTV } from 'tailwind-variants';

/**
 * The type sizes `layout.css` adds to Tailwind's scale. Without them the merge
 * reads `text-caption` as a colour and drops it beside `text-muted-foreground`.
 */
const twMergeConfig = { extend: { theme: { text: ['caption', 'small', 'lede'] } } };

const twMerge = extendTailwindMerge(twMergeConfig);

/** `tailwind-variants` with the same merge rules as `cn`. */
export const tv = createTV({ twMergeConfig });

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

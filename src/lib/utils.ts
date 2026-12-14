import { createCn } from 'cn/config';
import { createTV } from 'tailwind-variants/config';

/**
 * The type sizes `layout.css` adds to Tailwind's scale. Without them the merge
 * reads `text-caption` as a colour and drops it beside `text-muted-foreground`.
 */
const extend = { theme: { text: ['caption', 'small', 'lede'] } };

export const cn = createCn({ extend });

/** `tailwind-variants` with the same merge rules as `cn` (it bundles its own merger). */
export const tv = createTV({ twMergeConfig: { extend } });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type WithoutChild<T> = T extends { child?: any } ? Omit<T, 'child'> : T;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type WithoutChildren<T> = T extends { children?: any } ? Omit<T, 'children'> : T;
export type WithoutChildrenOrChild<T> = WithoutChildren<WithoutChild<T>>;
export type WithElementRef<T, U extends HTMLElement = HTMLElement> = T & { ref?: U | null };

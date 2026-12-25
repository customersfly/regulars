/**
 * Puts what a save stored into the form's fields, so it reads as saved. A field typed in again
 * since `sent` was taken keeps the newer edit.
 */
export function reseed<T extends object>(fields: T, sent: T, stored: Partial<T>): void {
  for (const key of Object.keys(stored) as (keyof T)[]) {
    if (fields[key] === sent[key]) fields[key] = stored[key] as T[keyof T];
  }
}

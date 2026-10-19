import type { RemoteForm, RemoteFormInput } from '$app/server';

/**
 * One instance of a remote form, from `.for(key)`. A page whose data follows a
 * param keys its forms by it: Kit keeps a form's values, issues and result for
 * the whole visit, so a shared instance would carry one restaurant's into the next.
 */
export type Keyed<Input extends RemoteFormInput | void, Output> = Omit<
  RemoteForm<Input, Output>,
  'for'
>;

/** Any remote form, or one instance of it from `.for(id)`: all this module reads is its issues. */
type WithIssues = { fields: Pick<RemoteForm<void, unknown>['fields'], 'allIssues'> };

/**
 * The refusal about a remote form as a whole (`invalid('...')` with a plain
 * string, so its path is empty), or null. A field's own problem stays with
 * the field: `form.fields.name.issues()`.
 */
export function formIssue(form: WithIssues): string | null {
  return form.fields.allIssues()?.find((issue) => issue.path.length === 0)?.message ?? null;
}

/**
 * What a control that keeps its own `bind:value` takes from `field.as(...)`:
 * the name the form reads it under and its invalid state, never Kit's `value`
 * getter, which a binding cannot sit beside (the server renderer refuses to
 * redefine it). Read inside the template, so `aria-invalid` stays reactive.
 */
export function bound<P extends { name: string; 'aria-invalid'?: unknown }>(
  props: P | undefined
): Partial<Pick<P, 'name' | 'aria-invalid'>> {
  // A field the form's schema does not have (the settings form's owner fields) spreads nothing.
  return props ? { name: props.name, 'aria-invalid': props['aria-invalid'] } : {};
}

/**
 * Submits from an `enhance` callback, true only when the form answered with a
 * result: a redirect (a lapsed session's login) also resolves `submit()` true,
 * with no result, and must not read as a save.
 */
export async function succeeded(form: {
  submit: () => Promise<boolean>;
  readonly result: unknown;
}): Promise<boolean> {
  return (await form.submit()) && form.result !== undefined;
}

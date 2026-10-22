import type { RemoteFormField } from '$app/server';

/** The part of a remote form this module reads: its issues. */
type WithIssues = {
  fields: { allIssues(): { path: PropertyKey[]; message: string }[] | undefined };
};

/** The first thing wrong with a remote form, its field's or its own, or null: for a place that says one thing. */
export function firstIssue(form: {
  fields: { allIssues(): { message: string }[] | undefined };
}): string | null {
  return form.fields.allIssues()?.[0]?.message ?? null;
}

/**
 * What a control that keeps its own `bind:value` takes from a field: its name
 * and invalid state, never `.as()`'s `value` getter, which cannot sit beside a
 * binding (the server renderer refuses to redefine it).
 */
export function named(field: RemoteFormField<string>) {
  const attributes = field.as('text');
  return { name: attributes.name, 'aria-invalid': attributes['aria-invalid'] };
}

/**
 * The refusal about a remote form as a whole (`invalid('...')` with a plain
 * string, so its path is empty), or null. A field's own problem stays with
 * the field: `form.fields.name.issues()`.
 */
export function formIssue(form: WithIssues): string | null {
  return form.fields.allIssues()?.find((issue) => issue.path.length === 0)?.message ?? null;
}

/**
 * Submits from an `enhance` callback and says whether the form answered: a
 * redirect (a lapsed session sent to log in) also resolves `submit()` true,
 * with no result, and must not read as a save.
 */
export async function succeeded(form: {
  submit(): Promise<boolean>;
  readonly result: unknown;
}): Promise<boolean> {
  return (await form.submit()) && form.result !== undefined;
}

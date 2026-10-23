import type { RemoteFormField } from '$app/server';

/** The part of a remote form, or of the instance an `enhance` callback gets, that reports issues. */
export interface FormIssues {
  fields: { allIssues(): { path: PropertyKey[]; message: string }[] | undefined };
}

/** The instance an `enhance` callback gets, as far as a page reads it. */
export interface EnhancedForm extends FormIssues {
  element: HTMLFormElement;
  submit(): Promise<boolean>;
  readonly result: unknown;
}

/** The first thing wrong with a remote form, its field's or its own, or null: for a place that says one thing. */
export const firstIssue = (form: FormIssues): string | null =>
  form.fields.allIssues()?.[0]?.message ?? null;

/** What a field's own error shows: its first issue, or null. */
export const fieldIssue = (field: { issues(): { message: string }[] | undefined }): string | null =>
  field.issues()?.[0]?.message ?? null;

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
export const formIssue = (form: FormIssues): string | null =>
  form.fields.allIssues()?.find((issue) => issue.path.length === 0)?.message ?? null;

/**
 * Submits from an `enhance` callback and says whether the form answered: a
 * redirect (a lapsed session sent to log in) also resolves `submit()` true,
 * with no result, and must not read as a save.
 */
export async function succeeded(form: Pick<EnhancedForm, 'submit' | 'result'>): Promise<boolean> {
  return (await form.submit()) && form.result !== undefined;
}

import type { RemoteForm } from '$app/server';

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

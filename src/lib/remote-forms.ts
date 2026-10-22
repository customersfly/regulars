/** The part of a remote form this module reads: its issues. */
type WithIssues = {
  fields: { allIssues(): { path: PropertyKey[]; message: string }[] | undefined };
};

/**
 * The refusal about a remote form as a whole (`invalid('...')` with a plain
 * string, so its path is empty), or null. A field's own problem stays with
 * the field: `form.fields.name.issues()`.
 */
export function formIssue(form: WithIssues): string | null {
  return form.fields.allIssues()?.find((issue) => issue.path.length === 0)?.message ?? null;
}

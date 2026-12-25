/** The issues a remote form reports, read the way the console's forms show them. */
interface Reported {
  fields: { allIssues(): { message: string; path: (string | number)[] }[] | undefined };
}

/** The first message on each top-level field. */
export function fieldIssues(form: Reported): Record<string, string> {
  const out: Record<string, string> = {};
  for (const { path, message } of form.fields.allIssues() ?? []) {
    const field = path[0];
    if (field !== undefined && !(field in out)) out[field] = message;
  }
  return out;
}

/** The refusal that belongs to no field: `invalid('...')` with a plain string. */
export function formIssue(form: Reported): string | undefined {
  return form.fields.allIssues()?.find((issue) => issue.path.length === 0)?.message;
}

interface Named {
  fields: object;
}

/**
 * The `name` Kit gives a field of a remote form (the field plus the form's id), for a control
 * drawn by a shared component that does not know which form it is in. Kit refuses any other.
 */
export function fieldName(form: Named, field: string, type: 'text' | 'file' = 'text'): string {
  const fields = form.fields as Record<string, { as(type: string): { name: string } }>;
  return fields[field].as(type).name;
}

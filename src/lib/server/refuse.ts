import { invalid } from '@sveltejs/kit';

/**
 * Turns a plain function's `[field, message]` problems into a remote form's refusal: each on
 * its field, and `'form'` as the form's own message. `issue` is the handler's second argument.
 */
export function refuse(issue: unknown, problems: readonly (readonly [string, string])[]): never {
  const fields = issue as Record<string, (message: string) => StandardIssue>;
  invalid(
    ...problems.map(([field, message]) => (field === 'form' ? message : fields[field](message))),
  );
}

type StandardIssue = Exclude<Parameters<typeof invalid>[0], string>;

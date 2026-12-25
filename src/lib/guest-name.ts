/**
 * The name a person is greeted by. Names are stored in full, as typed: what speaks to someone
 * takes the first word through here, what is about them shows it whole.
 */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? '';
}

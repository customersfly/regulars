/** SvelteKit's `error` and `redirect` throw; this reads what they threw, or null for nothing. */
export async function thrownBy(
  fn: () => unknown
): Promise<{ status?: number; location?: string } | null> {
  try {
    await fn();
    return null;
  } catch (e) {
    return e as { status?: number; location?: string };
  }
}

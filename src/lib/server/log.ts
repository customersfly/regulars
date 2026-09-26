/** Logs a caught failure as `context: message`, the shape every server log line takes. */
export function logError(context: string, e: unknown): void {
  console.error(`${context}: ${e instanceof Error ? e.message : String(e)}`);
}

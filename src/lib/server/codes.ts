/**
 * An unguessable bearer token, 24 random bytes as base64url: an offer's
 * `/go/{token}` link, and a guest's unsubscribe token.
 */
export function generateOfferToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

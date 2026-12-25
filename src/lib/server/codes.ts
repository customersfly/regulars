/**
 * An unguessable bearer token, 24 random bytes as unpadded base64url (32 characters): an
 * offer's `/go/{token}` link and a guest's unsubscribe token.
 */
export function generateToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

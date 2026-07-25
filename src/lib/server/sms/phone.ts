// US phone normalization for SMS. Deliberately small and dependency-free: the
// demo is US-only, and libphonenumber would put ~150KB of metadata into every
// worker isolate to parse numbers whose shape we already know.

// North American numbering plan: area code and exchange both start 2–9.
const NANP = /^[2-9]\d{2}[2-9]\d{6}$/;

/**
 * Normalizes a typed phone number to E.164, or null when it isn't recognizable.
 * Callers treat null as "this guest has no SMS channel" — never as a validation
 * error, since a rejection here is as likely to be this parser being narrow as
 * the guest mistyping.
 */
export function toE164(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();

  // Already international: trust the country code and check only the coarse
  // shape. E.164 allows at most 15 digits, and no country code starts with 0.
  if (trimmed.startsWith('+')) {
    const digits = trimmed.slice(1).replace(/\D/g, '');
    return digits.length >= 8 && digits.length <= 15 && digits[0] !== '0' ? `+${digits}` : null;
  }

  const digits = trimmed.replace(/\D/g, '');
  // A leading 1 is the US country code typed without the plus.
  const national = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  return NANP.test(national) ? `+1${national}` : null;
}

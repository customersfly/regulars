// US phone normalization, dependency-free: libphonenumber would put ~150KB of
// metadata into every worker isolate. Shared, not `server/`: the admin create
// form repeats the rule in the browser so a bad number lands beside its field.

// North American numbering plan: area code and exchange both start 2–9.
const NANP = /^[2-9]\d{2}[2-9]\d{6}$/;

/**
 * Normalizes a typed phone number to E.164, or null when it isn't recognizable.
 * Callers treat null as "no SMS channel", never as a validation error.
 */
export function toE164(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();

  if (trimmed.startsWith('+')) {
    const digits = trimmed.slice(1).replace(/\D/g, '');
    // A +1 number is held to the same NANP rule as an unprefixed one, or typing
    // the plus would be a way past validation.
    if (digits.startsWith('1')) {
      const national = digits.slice(1);
      return NANP.test(national) ? `+1${national}` : null;
    }
    // Any other country: only the coarse E.164 shape (at most 15 digits, no leading 0).
    return digits.length >= 8 && digits.length <= 15 && digits[0] !== '0' ? `+${digits}` : null;
  }

  const digits = trimmed.replace(/\D/g, '');
  // A leading 1 is the US country code typed without the plus.
  const national = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  return NANP.test(national) ? `+1${national}` : null;
}

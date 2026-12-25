// US phone normalisation without libphonenumber, whose metadata would weigh down every Worker.
// Shared with the browser so a form can refuse a bad number beside its field.

// North American numbering plan: area code and exchange both start 2-9.
const NANP = /^[2-9]\d{2}[2-9]\d{6}$/;

/**
 * A typed phone number as E.164, or null when it is not recognisable. Callers treat null as
 * "no SMS channel", never as a validation error.
 */
export function toE164(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();

  if (trimmed.startsWith('+')) {
    const digits = trimmed.slice(1).replace(/\D/g, '');
    // A +1 number meets the same rule as an unprefixed one, or the plus would bypass it.
    if (digits.startsWith('1')) {
      const national = digits.slice(1);
      return NANP.test(national) ? `+1${national}` : null;
    }
    // Elsewhere only the coarse E.164 shape: at most 15 digits, no leading 0.
    return digits.length >= 8 && digits.length <= 15 && digits[0] !== '0' ? `+${digits}` : null;
  }

  const digits = trimmed.replace(/\D/g, '');
  // A leading 1 is the country code typed without the plus.
  const national = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  return NANP.test(national) ? `+1${national}` : null;
}

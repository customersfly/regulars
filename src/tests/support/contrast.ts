/**
 * WCAG contrast for `oklch()` colours, so a palette's promises are measured in
 * specs rather than eyeballed: oklch to linear sRGB (clamped to the gamut) to
 * relative luminance.
 */
export function luminance(value: string): number {
  const [L, C, h] = value
    .replace(/oklch\(|\)/g, '')
    .trim()
    .split(/\s+/)
    .map(Number);
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const r = clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  const g = clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  const bl = clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
}

export function contrast(x: string, y: string): number {
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Relative luminance of a `#rrggbb` colour: the email palette, which mail
 * clients need in hex, so its transcriptions are measured as written.
 */
export function hexLuminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast between two `#rrggbb` colours. */
export function hexContrast(x: string, y: string): number {
  const [hi, lo] = [hexLuminance(x), hexLuminance(y)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
}

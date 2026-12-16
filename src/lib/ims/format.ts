// How weights, money and dates are shown. Indian digit grouping throughout.

const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 });
const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 });
const dateTime = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const dateOnly = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' });

export const formatNumber = (value: number): string => number.format(value);
export const formatMoney = (value: number): string => money.format(value);
export const formatDateTime = (iso: string): string => dateTime.format(new Date(iso));
export const formatDate = (iso: string): string => dateOnly.format(new Date(iso));

/** "30,000 kg (30 t)" */
export const formatWeight = (kg: number): string => `${number.format(kg)} kg (${number.format(kg / 1000)} t)`;

/** Like formatWeight, always with a sign, for changes. */
export const formatChange = (kg: number): string =>
  `${kg > 0 ? '+' : '−'}${formatWeight(Math.abs(kg))}`;

/** The value a datetime-local input needs, in the viewer's own time zone. */
export function toLocalInput(iso: string | Date): string {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export type WeightUnit = 'kg' | 't';

/**
 * Read a weight someone typed, as kg. Empty is null; `undefined` means it is
 * not a number. Commas and spaces are grouping: "30,000" is thirty thousand.
 */
export function parseWeight(text: string, unit: WeightUnit): number | null | undefined {
  const value = parseAmount(text);
  if (value === null || value === undefined) return value;
  // Rounded to grams, so 29.8 t is 29800 and not 29800.000000000004.
  return Math.round(value * (unit === 't' ? 1_000_000 : 1000)) / 1000;
}

export function parseAmount(text: string): number | null | undefined {
  const digits = text.replace(/[,\s]/g, '');
  if (!digits) return null;
  return /^(\d+\.?\d*|\.\d+)$/.test(digits) ? Number(digits) : undefined;
}

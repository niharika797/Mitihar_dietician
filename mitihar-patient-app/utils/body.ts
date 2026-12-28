// The limits the server accepts for a patient's body details, shared by sign-up and Edit profile.
export const HEIGHT = { min: 100, max: 250 };
export const WEIGHT = { min: 25, max: 300 };
export const MIN_AGE = 18;
export const MAX_AGE = 120;

/** "72,5" and "72.5" are both 72.5. NaN for anything that isn't a number. */
export const toNumber = (text: string): number => (text.trim() ? Number(text.trim().replace(",", ".")) : NaN);

export const inRange = (text: string, { min, max }: { min: number; max: number }): boolean => {
  const n = toNumber(text);
  return n >= min && n <= max;
};

/** What is wrong with a birth date, or undefined. Day, month and year are numbers as text. */
export function birthDateError(day: string, month: string, year: string, today = new Date()): string | undefined {
  const [d, m, y] = [Number(day), Number(month), Number(year)];
  const date = new Date(y, m - 1, d);
  if (date.getMonth() !== m - 1 || date.getDate() !== d) return "This date doesn't exist";
  const hadBirthday = today.getMonth() > m - 1 || (today.getMonth() === m - 1 && today.getDate() >= d);
  const age = today.getFullYear() - y - (hadBirthday ? 0 : 1);
  if (age < MIN_AGE) return `You must be ${MIN_AGE} or older to use Mitihar`;
  if (age > MAX_AGE) return "Check the year";
}

export const isoDate = (day: string, month: string, year: string): string =>
  `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;

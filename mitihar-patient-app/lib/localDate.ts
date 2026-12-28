// "YYYY-MM-DD" in the phone's own timezone. toISOString() is UTC, so in India
// it returns yesterday until 05:30.
export function localDate(d: Date = new Date()): string {
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

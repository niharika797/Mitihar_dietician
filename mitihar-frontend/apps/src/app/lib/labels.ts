/** Plain words and dates for the screens. Nothing here changes what is sent to the server. */

/** Readable fallback for a value nobody has named yet: "soft_delete" becomes "Soft delete". */
const words = (raw: string) => {
  const s = raw.replace(/[_-]+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const named = (names: Record<string, string>) => (raw: string | null | undefined) => (raw ? names[raw] ?? words(raw) : '');

export const SLOTS: [string, string][] = [
  ['main_dish', 'Main dish'], ['sabzi', 'Sabzi'], ['dal_protein', 'Dal or protein'], ['grain', 'Roti or rice'],
  ['one_pot', 'One-pot meal'], ['snack_item', 'Snack'], ['accompaniment', 'Side'], ['condiment', 'Chutney or pickle'],
  ['beverage', 'Drink'],
];
export const slotLabel = named(Object.fromEntries(SLOTS));

export const sourceLabel = named({
  '6k_dataset': 'Recipe collection', excel: 'Recipe collection', manual: 'Added by hand',
  doctor: "A doctor's own", doctor_global: 'Shared by a doctor', rejected: 'Rejected',
});

export const dietLabel = named({ 'Non-Vegetarian': 'Non-vegetarian' });

export const activityLabel = named({
  S: 'Mostly sitting', LA: 'Lightly active', MA: 'Moderately active', VA: 'Very active', SA: 'Extremely active',
});

export const statusLabel = named({
  pending: 'Waiting', approved: 'Approved', rejected: 'Rejected', active: 'Active', inactive: 'Inactive', expired: 'Ended',
});

const ACTION_NAMES: Record<string, string> = {
  // patients
  get_patient: 'Opened a patient', get_patient_logs: 'Viewed food logs', get_patient_progress: 'Viewed progress',
  get_patient_plan: 'Viewed plan notes', get_weekly_plan: 'Viewed a weekly plan', get_patient_visits: 'Viewed visits',
  get_clinical_notes: 'Viewed notes', add_clinical_note: 'Added a note', get_meal_config: 'Viewed meal settings',
  patch_meal_config: 'Changed meal settings', get_plan_overrides: 'Viewed plan changes',
  override_subscription: "Changed a patient's access", erase_patient_data: "Erased a patient's data",
  hard_delete_patient: 'Deleted a patient for good', delete_account: 'Deleted an account',
  // plans
  patch_weekly_combo_dish: 'Changed a dish in a plan', approve_weekly_plan: 'Approved a weekly plan',
  assign_recipe: 'Added a recipe to a plan',
  // visits and access
  record_visit: 'Recorded a visit', approve_flagged_visit: 'Confirmed a visit', approve_renewal: 'Approved a renewal',
  approve_all_renewals: 'Approved all renewals', admin_override_renewal: 'Approved a renewal as admin',
  generate_codes: 'Made doctor codes', mark_paid: 'Marked as paid',
  // dishes
  approve_food: 'Approved a dish', reject_food: 'Rejected a dish', soft_delete_food: 'Removed a dish',
  hard_delete_food: 'Deleted a dish for good', soft_delete: 'Removed a dish',
  // doctors and accounts
  create_doctor: 'Added a doctor', update_doctor: "Changed a doctor's details", activate_doctor: 'Activated a doctor',
  deactivate_doctor: 'Deactivated a doctor', delete_doctor: 'Removed a doctor',
  logout: 'Signed out', change_password: 'Changed password',
  flag_visit: 'Asked to confirm a visit', get_weekly_summary: 'Viewed a weekly summary', data_request_approve: 'Approved a correction', data_request_reject: 'Rejected a correction',
};
export const actionLabel = named(ACTION_NAMES);
/** For a filter. The server matches part of a name, so "soft_delete" also finds "soft_delete_food". */
export const ACTIONS = Object.entries(ACTION_NAMES).filter(([a]) => a !== 'soft_delete_food').sort((a, b) => a[1].localeCompare(b[1]));

export const entityLabel = named({ food_item: 'Dish', data_change_request: 'Correction' });

/** The server's "avoid" tags, without the "avoid_" part. */
export const CONDITIONS: Record<string, string> = {
  diabetes: 'Diabetes', hypertension: 'High blood pressure', highchol: 'High cholesterol', pcos: 'PCOS',
  hypothyroid: 'Underactive thyroid', hyperthyroid: 'Overactive thyroid', heart: 'Heart disease', kidney: 'Kidney disease',
  fattyliver: 'Fatty liver', ibs: 'IBS', gluten: 'Gluten allergy', gout: 'Gout',
};
/** Why a dish is unsafe. The server sends "allergy: dairy", "diet: Vegetarian dish" or "condition: diabetes". */
export function conflictLabel(raw: string) {
  const [kind, ...rest] = raw.split(': ');
  const what = rest.join(': ');
  if (kind === 'allergy') return `Contains ${what}, an allergy`;
  if (kind === 'condition') return `Not good with: ${CONDITIONS[what] ?? words(what)}`;
  if (kind === 'diet') return `Does not fit the diet: ${what}`;
  return raw;
}

// ── Dates ────────────────────────────────────────────────────────────────────
const DAY = 86_400_000;
/** A date without a time means that day here, not midnight in London. */
const toDate = (iso: string) => new Date(iso.length === 10 ? `${iso}T00:00` : iso);
export const todayIso = () => new Date().toLocaleDateString('en-CA');

export function dateLabel(iso: string | null | undefined, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!iso) return '';
  const d = toDate(iso);
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-IN', options);
}

/** Whole days of access left, or null when there is no end date. 0 or less = ended. */
export const daysLeft = (expiry: string | null) =>
  expiry ? Math.ceil((new Date(expiry).getTime() - Date.now()) / DAY) : null;

/** Days of access a patient has left: 0 = ended, null = never started. */
export const accessDays = (p: { token_1_active: boolean; token_1_expiry: string | null }) =>
  p.token_1_active ? daysLeft(p.token_1_expiry) : p.token_1_expiry ? 0 : null;

/** Calendar days since a date: 0 = today. */
export const daysSince = (iso: string) => {
  const d = toDate(iso);
  return Math.round((toDate(todayIso()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / DAY);
};
export const agoLabel = (iso: string) => {
  const n = daysSince(iso);
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
};

export function ageFrom(dob: string | null): number | null {
  if (!dob) return null;
  const b = toDate(dob), now = new Date();
  const before = now.getMonth() < b.getMonth() || (now.getMonth() === b.getMonth() && now.getDate() < b.getDate());
  return now.getFullYear() - b.getFullYear() - (before ? 1 : 0);
}

// ── Sentences ────────────────────────────────────────────────────────────────
export const plural = (n: number, word: string, many = `${word}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? word : many}`;
export const listWords = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;
export const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
export const kcal = (n: number) => Math.round(n).toLocaleString('en-IN');

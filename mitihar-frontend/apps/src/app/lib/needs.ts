/** Which of a doctor's patients need something, and who comes first. */

export interface Need {
  id: number;
  name: string;
  plan: boolean;             // a plan waits for approval
  renewal: boolean;          // asked for more time
  daysLeft: number | null;   // set only when access ends soon
  silent: boolean;           // no food logged for a week
}

interface Waiting {
  plans: { patient_id: number; patient_name: string }[];
  renewals: { patient_id: number; patient_name: string }[];
  expiring: { patient_id: number; name: string; daysLeft: number }[];
  inactive: { patient_id: number; name: string }[];
}

/** One entry per patient. A waiting plan blocks the patient's meals, so it counts most; then a renewal, then time, then silence. */
export function rankNeeds({ plans, renewals, expiring, inactive }: Waiting): Need[] {
  const byId = new Map<number, Need>();
  const get = (id: number, name: string) => {
    if (!byId.has(id)) byId.set(id, { id, name, plan: false, renewal: false, daysLeft: null, silent: false });
    return byId.get(id)!;
  };
  plans.forEach(p => { get(p.patient_id, p.patient_name).plan = true; });
  renewals.forEach(p => { get(p.patient_id, p.patient_name).renewal = true; });
  expiring.forEach(p => { get(p.patient_id, p.name).daysLeft = p.daysLeft; });
  inactive.forEach(p => { get(p.patient_id, p.name).silent = true; });

  const score = (n: Need) => (n.plan ? 8 : 0) + (n.renewal ? 4 : 0) + (n.daysLeft !== null ? 2 : 0) + (n.silent ? 1 : 0);
  return [...byId.values()].sort((a, b) => score(b) - score(a) || (a.daysLeft ?? 99) - (b.daysLeft ?? 99) || a.id - b.id);
}

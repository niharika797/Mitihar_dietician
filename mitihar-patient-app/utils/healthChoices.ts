// The allergies and conditions a patient can pick. The server matches these names exactly
// (dish_safety.py and the meal generator), so change them in both places.
export const ALLERGIES = ["Dairy / Lactose", "Gluten / Wheat", "Tree Nuts", "Shellfish / Fish", "Eggs", "Soy", "Peanuts"];
export const NO_ALLERGY = "None";

export const CONDITIONS = [
  "Type 2 Diabetes", "Pre-diabetes", "Hypertension", "High Cholesterol",
  "PCOS/PCOD", "Hypothyroidism", "Hyperthyroidism", "Heart Disease",
  "Kidney Disease", "Fatty Liver", "IBS/IBD", "Celiac Disease",
  "Osteoporosis", "Anemia", "Gout",
];
export const NO_CONDITION = "None of the above";

/** Ticks or unticks one choice. The "none" choice and the real ones exclude each other. */
export const toggleChoice = (chosen: string[], choice: string, none: string): string[] =>
  choice === none ? [none]
    : chosen.includes(choice) ? chosen.filter(c => c !== choice)
    : [...chosen.filter(c => c !== none), choice];

/** A saved list, split into the ticked choices and the ones the patient typed. */
export const splitAllergies = (saved: string[]) => ({
  picked: saved.filter(a => a === NO_ALLERGY || ALLERGIES.includes(a)),
  other: saved.filter(a => a !== NO_ALLERGY && !ALLERGIES.includes(a)).join(", "),
});

export const joinAllergies = (picked: string[], other: string): string[] => {
  const typed = other.split(",").map(a => a.trim()).filter(Boolean);
  return typed.length ? [...picked.filter(a => a !== NO_ALLERGY), ...typed] : picked;
};

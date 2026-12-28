// ─── Core domain types — mirrors FastAPI response shapes ──────────────────

// ── Auth ──────────────────────────────────────────────────────────────────
export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
}

export interface GoogleVerifyResponse {
  access_token: string;
  refresh_token: string;
  is_new_user: boolean;
  /** The account existed with an unproved email, so its old password no longer works. */
  password_removed: boolean;
}

// ── Patient / Profile ─────────────────────────────────────────────────────
export type Gender = "Male" | "Female" | "Other";
export type ActivityLevel = "S" | "LA" | "MA" | "VA" | "SA";
export type DietType = "Vegetarian" | "Non-Vegetarian" | "Eggetarian";
export type Region = "North" | "South" | "East" | "West";
export type PacePreference = "slow" | "moderate" | "fast";
export type SubscriptionStatus = "active" | "inactive";
export type UserType = "standalone" | "doctor_assigned";

export interface PatientProfile {
  id: number;
  email: string;
  name: string;
  phone?: string | null;
  date_of_birth?: string;
  gender: Gender;
  height_cm: number;
  weight_kg: number;
  activity_level: ActivityLevel;
  diet_type: DietType;
  region: Region;
  health_condition: string;
  bmi?: number;
  bmr?: number;
  tdee?: number;
  daily_calorie_target?: number;
  target_weight_kg?: number | null;
  health_goals: string[];
  medical_conditions: string[];
  food_allergies: string[];
  dietary_preferences: string[];
  meals_per_day: number;
  fasting_days: string[];
  sleep_hours?: number;
  water_glasses: number;
  occupation?: string;
  smoking: boolean;
  alcohol: boolean;
  user_type: UserType;
  doctor_id?: number;
  doctor_name?: string | null;
  google_linked?: boolean;
  subscription_status: SubscriptionStatus;
  subscription_end_date?: string;
  disclaimer_accepted_at?: string;
  product_tour_completed_at?: string | null;
  profile_picture_url?: string | null;
  nonveg_meals_per_week: number;
  pace_preference?: PacePreference;
  eating_habits: string[];
  // Token 1 fields
  token_1?: string | null;
  token_1_active?: boolean;
  token_1_expiry?: string | null;
  renewal_requested?: boolean;
  expiring_soon?: boolean;
}

// ── Onboarding ────────────────────────────────────────────────────────────
export interface OnboardingPayload {
  date_of_birth: string;
  gender: Gender;
  height_cm: number;
  weight_kg: number;
  activity_level: ActivityLevel;
  diet_type: DietType;
  region: Region;
  health_condition: string;
  target_weight_kg?: number;
  health_goals: string[];
  medical_conditions: string[];
  food_allergies: string[];
  dietary_preferences: string[];
  meals_per_day: 3 | 5;
  fasting_days: string[];
  sleep_hours: number;
  water_glasses: number;
  occupation: string;
  smoking: boolean;
  alcohol: boolean;
  nonveg_meals_per_week: number;
  pace_preference: PacePreference;
  eating_habits: string[];
}

// Local onboarding wizard state (not sent to API yet)
export interface OnboardingWizardState {
  dob_day: string;
  dob_month: string;
  dob_year: string;
  gender: string;
  height_cm: string;
  weight_kg: string;
  target_weight_kg: string;
  activity_level: string;
  health_goals: string[];
  goal_pace: string;
  medical_conditions: string[];
  food_allergies: string[];
  diet_type: string;
  region: string;
  meals_per_day: string;
  fasting_days: string[];
  sleep_hours: number;
  water_glasses: number;
  occupation: string;
  smoking: boolean;
  alcohol: boolean;
  nonveg_meals_per_week: number;
  eating_habits: string[];
  dietary_preferences: string[];
  health_condition: string;
  disclaimer_accepted: boolean;
}

// ── Meal Plan ─────────────────────────────────────────────────────────────
export interface DishIngredient {
  name: string;
  amount_g: number;
}

export interface Dish {
  food_id: number;
  recipe_name: string;
  slot_type: string;
  calories: number;
  // Session 22E (Bug 2): calories is unscaled per-serving; scaled_calories =
  // calories × factor matches the (already-scaled) ingredient grams shown
  // alongside. Optional for legacy dishes generated before 22E.
  scaled_calories?: number;
  factor?: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  ingredients?: DishIngredient[];
}

export interface Meal {
  Date: string;
  "Meal Type": string;
  "Menu Names": string;
  "Diet Type": string;
  "Total Calories": number;
  "Total Protein": number;
  "Total Carbs": number;
  "Total Fat": number;
  "Total Fiber": number;
  // Session 22E (Bug 2): "Total Calories" is now Σ(scaled_calories); "Target
  // Calories" is the generation-time budget (doctor-side reference). Optional —
  // legacy plans omit it.
  "Target Calories"?: number;
  doctor_note?: string;
  food_id?: number | null;        // legacy field — pre-Session 11 plans only
  recommendation_id?: number | null;
  dishes?: Dish[];                // Session 11+: per-dish breakdown with food_id
  "Ingredients Scaling"?: Record<string, number>;
}

// ── Adaptive Meal Suggestions (Bug 6: combo-building) ────────────────────
export interface SuggestedDish {
  food_item_id: number;
  recipe_name: string;
  slot_type: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
}

export interface SuggestedCombo {
  combo_id: number;
  total_calories: number;
  dishes: SuggestedDish[];
}

export interface SuggestionsResponse {
  slot_calorie_target: number;
  slot_composition: string[];
  calories_remaining_today: number;
  suggestions: SuggestedCombo[];
}

export interface ConfirmChoiceResponse {
  food_item_ids: number[];
  date: string;
  meal_type: string;
  calories: number;
  calories_remaining_today: number;
}

// ── Meal Ratings (Phase 8 Tier 0) ─────────────────────────────────────────
export interface MealRating {
  id: number;
  patient_id: number;
  food_item_id: number;
  recommendation_id: number | null;
  rating: 1 | -1;
  rated_at: string;
}

export interface WeeklyPlan {
  [date: string]: Meal[];
}

export interface PlanHistoryItem {
  id: number;
  week_start_date: string;
  version: number;
  generation_version?: number;
  is_active: boolean;
  created_at: string;
}

export interface ShoppingItem {
  ingredient: string;
  quantity: number;
  unit: string;
  category: string;
  at_home: boolean;
}

export interface ShoppingListResponse {
  [category: string]: ShoppingItem[];
}

// ── Progress ──────────────────────────────────────────────────────────────
// Audit C-6: aligned to actual nested backend response from GET /progress/today.
// The old flat shape (tdee, calories_consumed, water, steps, streak) did not
// match the backend, causing the home screen to always display zero.
export interface TodaySummary {
  calories: {
    consumed: number;
    target: number;
    remaining: number;
  };
  macros?: {
    protein: number;
    carbs: number;
    fat: number;
  };
  water_intake: {
    glasses: number;
    target: number;
  };
  activity: {
    steps: number;
    target_steps: number;
  };
}

export interface MealLogEntry {
  id: number;
  logged_date: string;
  meal_type: string;
  calories_consumed: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  notes?: string;
}

export interface WeightEntry {
  date: string;
  weight_kg: number;
}

export interface WeeklyReport {
  [date: string]: {
    calories_consumed: number;
    water_glasses: number;
    steps: number;
    weight_kg?: number;
  };
}

export interface BMIResponse {
  bmi: number;
  category: "Underweight" | "Normal" | "Overweight" | "Obese";
}

// ── Doctor Connection ─────────────────────────────────────────────────────
export type RequestStatus = "pending" | "accepted" | "rejected" | "none";

export interface RequestStatusResponse {
  status: RequestStatus;
  // Absent when status is "none"
  doctor_id?: number;
  rejection_note?: string | null;
  requested_at?: string;
  responded_at?: string | null;
}

// Audit W-4: aligned to actual ActivationResponse schema from the backend:
// { patient: PatientProfile, access_token, refresh_token }.
// The old type had message, doctor_name (doesn't exist), and optional tokens.
// Audit M-5: refresh_token is now correctly declared so callers can store it
// in SecureStore after activation to keep silent refresh working beyond 7 days.
export interface ActivateResponse {
  patient: PatientProfile;
  access_token: string;
  refresh_token: string;
  token_type?: string;
}

// ── Notifications (local only — FCM Phase 5) ──────────────────────────────
export type NotificationType = "plan_update" | "reminder" | "streak" | "info";

export interface AppNotification {
  id: number | string;
  type: NotificationType;
  title: string;
  body: string;
  time: string;
  date?: string;   // "today" | "yesterday" | "YYYY-MM-DD"
  read: boolean;
}

// ── v2 weekly combo plan types (R-5/R-6) ─────────────────────────────────
export interface WeeklyComboV2 {
  combo_id: number;
  combo_index: number;
  dishes: {
    food_item_id: number;
    recipe_name: string;
    slot_type: string;
    calories: number;
  }[];
  total_calories: number;
  contains_doctor_pick: boolean;
  pinned_dish_ids: number[];
  // Pantry-first coverage (added by GET /meal-plan/week). Optional: absent on legacy/other callers.
  coverage?: number;             // 0..1 fraction of non-staple ingredients the patient has
  have_count?: number;
  required_count?: number;
  missing_ingredients?: string[];
  cookable?: boolean;            // true only when nothing is missing (rare)
  is_usual?: boolean;            // contains an ingredient the patient keeps choosing (needs ~3 weeks of data)
}

// ── Pantry (pantry-first meal planning) ──────────────────────────────────
export interface PantryItem {
  ingredient_id: number;
  name: string;
  name_hindi: string | null;
  have: boolean;
  // null = "have it, amount unknown" (the pre-quantity default). 0 means the
  // pantry tracked it and it ran out, so `have` comes back false.
  quantity_g: number | null;
}
export interface PantryResponse { items: PantryItem[]; have_count: number; }
export interface PantrySuggestion {
  ingredient_id: number;
  name: string;
  name_hindi: string | null;
  reason: string;
}

export interface DayMealsV2 {
  date: string;
  meals: {
    Breakfast: { combos: WeeklyComboV2[] };
    Lunch: { combos: WeeklyComboV2[] };
    Dinner: { combos: WeeklyComboV2[] };
  };
}

export interface WeekResponseV2 {
  generation_version: 2;
  approval_status: string;
  week_start: string;
  days: DayMealsV2[];
}


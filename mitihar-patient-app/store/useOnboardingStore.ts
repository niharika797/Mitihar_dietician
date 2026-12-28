import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { storage } from "../lib/storage";
import type { OnboardingWizardState, OnboardingPayload, Gender, ActivityLevel, DietType, Region, PacePreference } from "../types";
import { birthDateError, HEIGHT, inRange, isoDate, toNumber, WEIGHT } from "../utils/body";

const DEFAULT_STATE: OnboardingWizardState = {
  dob_day: "", dob_month: "", dob_year: "",
  gender: "",
  height_cm: "", weight_kg: "", target_weight_kg: "",
  activity_level: "lightly_active",
  health_goals: [],
  goal_pace: "moderate",
  medical_conditions: [],
  food_allergies: [],
  diet_type: "", // the patient has to choose: it decides which foods are allowed
  region: "North",
  meals_per_day: "3",
  fasting_days: [],
  sleep_hours: 7,
  water_glasses: 8,
  occupation: "",
  smoking: false,
  alcohol: false,
  nonveg_meals_per_week: 0,
  eating_habits: [],
  dietary_preferences: [],
  health_condition: "Healthy",
  disclaimer_accepted: false,
};

const ACTIVITY_MAP: Record<string, ActivityLevel> = {
  sedentary: "S", lightly_active: "LA",
  moderately_active: "MA", very_active: "VA", super_active: "SA",
};

interface OnboardingStore {
  data: OnboardingWizardState;
  update: (partial: Partial<OnboardingWizardState>) => void;
  reset: () => void;
  // Converts wizard state → API payload. Throws if required fields missing.
  toPayload: () => OnboardingPayload;
}

const storageAdapter = createJSONStorage(() => ({
  getItem: (name: string) => storage.getItemAsync(name),
  setItem: (name: string, value: string) => storage.setItemAsync(name, value),
  removeItem: (name: string) => storage.deleteItemAsync(name),
}));

export const useOnboardingStore = create<OnboardingStore>()(
  persist(
    (set, get) => ({
      data: DEFAULT_STATE,

      update: (partial) =>
        set((s) => ({ data: { ...s.data, ...partial } })),

      reset: () => set({ data: DEFAULT_STATE }),

      toPayload: (): OnboardingPayload => {
        const d = get().data;
        const problem = birthDateError(d.dob_day, d.dob_month, d.dob_year);
        if (problem) throw new Error(`${problem}. Go back to step 1.`);
        if (!inRange(d.height_cm, HEIGHT)) throw new Error("Check your height in step 1.");
        if (!inRange(d.weight_kg, WEIGHT)) throw new Error("Check your weight in step 1.");
        if (!d.diet_type) throw new Error("Choose your diet in step 6.");
        if (!d.food_allergies.length) throw new Error("Choose your allergies in step 5.");

        return {
          date_of_birth:         isoDate(d.dob_day, d.dob_month, d.dob_year),
          gender:                d.gender as Gender,
          height_cm:             toNumber(d.height_cm),
          weight_kg:             toNumber(d.weight_kg),
          activity_level:        ACTIVITY_MAP[d.activity_level] ?? "LA",
          diet_type:             d.diet_type as DietType,
          region:                d.region as Region,
          health_condition:      d.health_condition,
          target_weight_kg:      d.target_weight_kg.trim() ? toNumber(d.target_weight_kg) : undefined,
          health_goals:          d.health_goals,
          medical_conditions:    d.medical_conditions,
          food_allergies:        d.food_allergies,
          dietary_preferences:   d.dietary_preferences,
          meals_per_day:         parseInt(d.meals_per_day) as 3 | 5,
          fasting_days:          d.fasting_days,
          sleep_hours:           d.sleep_hours,
          water_glasses:         d.water_glasses,
          occupation:            d.occupation,
          smoking:               d.smoking,
          alcohol:               d.alcohol,
          nonveg_meals_per_week: d.nonveg_meals_per_week,
          pace_preference:       d.goal_pace as PacePreference,
          eating_habits:         d.eating_habits,
        };
      },
    }),
    {
      name: "mityahar_onboarding",
      storage: storageAdapter,
      partialize: (state) => ({ data: state.data }),
    },
  )
);

# Issues to fix after the redesign

Started 2026-12-28. Covers the patient app redesign and the server problems found on the way.
Nothing here is fixed unless it is under "Fixed during the redesign".

## Fix first: security and privacy

| # | Problem | Effect | Where |
|---|---|---|---|
| P1 | "Forgot password" writes the patient's email and a working reset link to the server log, and never sends an email | Anyone who can read the logs can take over an account for 30 minutes. Patients can't reset a password | `forgot_password` in `app/routers/auth.py` |
| P2 | Deleting an account leaves date of birth, height, weight, photo link and patient ID, and doesn't delete weekly summaries, visits, pantry, ratings or meal choices | Health data stays after a patient asks for deletion | `delete_my_account` in `app/routers/users.py` |
| P3 | The fingerprint lock's "use password" option logs out without clearing cached data | The next person on the phone may briefly see the last patient's data | `components/BiometricGate.tsx` |

## Server bugs

| # | Problem | Effect | Where |
|---|---|---|---|
| S1 | Saving a meal ignores the plan's portion `factor` | Counted calories differ from the calories shown, sometimes lower (653 shown, 405 counted), sometimes higher (467 shown, 659 counted) | `confirm_meal_choice` in `app/routers/meal_plan.py` |
| S2 | `/progress/today` adds up `calories`, not `actual_calories` | Portion sizes may not reach the daily total | progress service |
| S3 | Combo details look for `food_item_id`, but the plan stores `food_id` | No ingredients, protein, carbs or fat on the details screen | `get_combo_dishes` in `app/routers/meal_plan.py` |
| S4 | Streak and weekly report count only logged food, not chosen meals | A patient who follows the plan can see a 0-day streak | `/progress/streak`, `/progress/weekly-report` |
| S5 | Chosen meals add nothing to protein, carbs, fat or fibre | Daily macros are too low | `/progress/today` |
| S6 | Dates use the server clock (UTC on staging) | Totals may land on the wrong day between 00:00 and 05:30 in India. Not confirmed | progress and meal plan routers |
| S7 | Duplicate drinks ("Apple Tea Latte", "Buttermilk Soup") | Confusing drink list | `food_items` data |
| S8 | No dish has a photo (`image_url` is empty for all) | No food photos anywhere | `food_items` data |
| S9 | The pantry returns only the 80 most used ingredients | Other items at home can't be listed after reopening, including some of the app's own suggestions. The app says "2 more at home. Search by name" | `GET /pantry` in `app/routers/meal_plan.py` |
| S10 | Pantry search ignores Hindi names | Searching in Hindi finds nothing | same |
| S11 | Unticking a shopping item, or removing and re-adding a pantry item, deletes its saved grams | Amounts must be typed again | `_pantry_set`, `/shopping-list/toggle` |
| S12 | Duplicate and broken ingredient names ("Carrot" and "Carrots", "/ 2 cup wheat flour", "Of fenugreek seeds") | The same item appears twice on the shopping list | `ingredients` data |
| S13 | Shopping categories are guessed from keywords | Some items land in the wrong group | `app/routers/meal_plan.py` |
| S14 | Goal weight and phone are missing from `UserUpdate`, so the server ignores them | Patients can't set a goal weight or phone. Phone is also missing from the profile response | `app/schemas/user.py` |
| S15 | Notification choices are saved but nothing reads them | The six switches do nothing. The screen says so | `app/routers/users.py` |
| S16 | There is no way to change a password | The old button only showed a fake "email sent" message; the screen now says it can't be changed yet | `app/routers/auth.py` |
| S17 | Google accounts can't delete themselves | They learn this only after typing a password | `delete_my_account` |
| S18 | No notification history is kept | "Plan ready" and "renewal approved" never show in the app. The screen shows only what is true now, with no unread marks | no table or endpoint |
| S19 | A removed patient's old request stays "accepted" | Screens can show the wrong state. "Your doctor" handles it; others weren't checked | `app/routers/doctor.py`, `app/routers/admin.py` |
| S20 | If a code was reserved at sign-up, activation uses it and ignores the code typed | A patient could activate with a different code than the one entered | `/patients/activate` in `app/routers/patients.py` |
| S21 | The public doctor list sends `fee_per_month` | An old comment in the app calls it internal. Decide whether patients may see it | doctor list endpoint |
| S22 | The profile has no doctor name, so the app looks it up in the list of active doctors | If the doctor is deactivated, the patient sees "You're connected" and no name | profile response |

## App limits

| # | Limit |
|---|---|
| A1 | Serving size can't be changed after a meal is chosen |
| A2 | Changing a meal from the picker always saves a medium serving |
| A3 | Ingredient amounts are rough words ("a small amount"), not grams |
| A4 | Nothing links to `progress/charts`, `progress/weight-log`, `meals/week-view`, `meals/meal-detail` or `log/*`. Delete or link them |
| A5 | Still in the old look: `meals/plan-history`, `log/*`, `progress/charts`, `progress/weight-log`, login, register, onboarding, fingerprint lock screen (`BiometricGate`) |
| A7 | Searching the pantry for the word "suggestions" shares a cache with the suggestions list (`lib/queryKeys.ts:15-16`) |
| A8 | `ShoppingItem.category` is in the app's types, but the server never sends it |
| A9 | Age is one year too high before the birthday, which slightly changes energy use (`calcAgeFromDOB` in `utils/calculations.ts`) |
| A10 | A failed profile refresh is silent, so old data stays on screen |
| A11 | The app is called "Mitihar" in About and "Mityahar" on the splash |
| A12 | Log out has no confirmation |
| A13 | Height and date of birth can't be edited after sign-up, so BMI or energy use can stay "Not known" |
| A14 | The bell on Home has no badge, so nothing tells a patient to open it |
| A15 | `RequestStatusResponse` in `types/index.ts` lists only `status`; the server sends more |
| A16 | Flinging the weight wheel on the Vivo takes about 38 ms per frame in the development build (Home scrolling: 13 ms). Cause unknown |
| A17 | The old weight screen (`progress/weight-log`) still refuses exactly 20 and 300 kg; the new wheel allows them |
| A18 | Some health hints use medical wording, for example "High-fibre, blunts glucose". The text comes from the server |
| A6 | Vivo test phone: 41% slow frames on Home in the development build |

## Not checked

- Saving a weight, and the server's 28-day refusal (a save locks the test patient for 28 days)
- Weights of exactly 20 and 300 kg against the server
- The weight wheel with reduced motion, and typing a weight on the Motorola
- The weight chart with real entries
- The welcome tour on the redesigned screens
- A screen reader (TalkBack)
- A real account without a subscription, and one waiting for a doctor (states were forced)
- Pantry coverage text ("You have 3 of 7") with a real stocked pantry
- Pantry: loading, failed and empty "At home" states, amounts in kg, Hindi names, large text
- Shopping list: no items at all, no search results, opening "Got it" by tapping
- Profile: a real save, log out, deletion, renewal request, fingerprint change, a real photo, the About and phone settings links
- Doctor: a real request, acceptance and activation with a 12-character code, "plan ends today", renewal-requested wording, pull to refresh, a real visit code
- Android Back on the delete-account sheet on the Vivo (it works on the Motorola)
- Turning fingerprint unlock off after the phone's fingerprint was removed
- Smoothness in a release build
- iOS
- Google sign-in with a real key, and push notifications (Firebase is off)

## Tests and tools

- Type check: 7 old errors (`register` 1, `_layout` 1, `tests/session21.spec.ts` 5)
- No automated tests cover the new screens: pantry, shopping list, weight wheel, doctor, notifications, profile
- In development builds the round gear button covers part of the bell. It isn't in release builds
- `tests/session21.spec.ts` was updated for the new Home and Meals but not run: its browser isn't installed
- Running Playwright rewrites the tracked file `tests/storageState.json` with a login token. Restore it before any commit
- Metro sometimes crashes after file edits (NativeWind file watching) and needs a restart

## Fixed during the redesign

- A saved meal could be overwritten when choices loaded late or failed
- Pressing Back during a meal save went back two screens
- An empty weight box saved the current weight and started the 28-day lock
- The keyboard covered the weight box, and probably the snack box
- The streak dots on Progress were the same for everyone
- Activation codes: the old screen had 6 boxes, but doctors and admins create 12-character codes, so real codes could not be entered. The field now takes 6 to 20
- Android Back left the screen instead of closing an open sheet
- The Home header sometimes froze during its entrance animation on the Vivo and sat on the dish name
- The pop-up message was in the old look and used a fixed position
- "Change password", goal weight and phone only pretended to work; they were removed
- Deleting an account left cached health data in the app's memory
- "Your doctor" could show "This didn't load" to a new patient who never sent a request
- The loading spinner was nearly invisible on the shared button
- Edit profile and the weight wheel now accept the same range, 20 to 300 kg

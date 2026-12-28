# Allergen map: how the allergy filter decides

Code: `app/services/dish_safety.py`. Tests: `tests/test_dish_safety.py` (word lists), `tests/test_plan_allergens_db.py` (real plans).
Written 2026-12-28. The word lists were built from the recipe data and then compared, name by name, with a separate
research pass; the code catches everything the research found.

## Rules

- A dish is unsafe if an ingredient name **or** the dish name matches, or if its doctor ticked that allergen.
- A dish with no ingredients and no doctor's answer is unsafe for anyone with an allergy. Unknown is never "safe".
- Any amount counts. There is no "too small to matter" limit.
- An unclear word blocks. The filter never relaxes when few dishes are left; calories and variety relax instead.
- "Other" text is split on commas, "and", "or", and matched against common Indian names.

## Judgement calls (a clinician should confirm these)

| Question | What the app does | Why |
|---|---|---|
| Ghee, "Dairy / Lactose" | Blocks | Ghee can keep milk protein (FARE, FDA 2025). It is usually fine for lactose intolerance, but the app has one shared choice. |
| Hing (asafoetida), gluten and celiac | Blocks | FSSAI allows hing to be mixed with cereal flour, and many brands use wheat. This alone blocks about 370 dishes. |
| Sambar, rasam and chaat masala powders | Block for gluten | They contain hing. |
| Oats | Block for gluten | Ordinary oats are often mixed with wheat (Coeliac UK). The data cannot say "gluten-free oats". |
| Coconut, "Tree Nuts" | Does not block | The FDA dropped it from tree nuts in January 2025; most people with the allergy tolerate it. Patients can type "coconut". |
| Peanut and tree nuts | Separate choices | Many people react to both, but not all. Typing "nuts" blocks both. |
| Mayonnaise | Blocks for egg, but does not make a dish non-vegetarian | Indian mayo is often eggless; the data does not say. |
| Fish and shellfish | One choice, blocks both | The app offers one combined choice. |
| A typed word nothing in the data mentions | The doctor sees a notice on the plan | Catches spellings and names the list does not know. |
| Mustard, sesame, chickpea | Only if typed | Not choices in the app. Mustard alone removes about 39% of dishes. |

## Words that mean something else in this recipe data

`rye` = rai (mustard seed). `hung` = hung curd. `berma` = fermented fish. `trumpet` = ridge gourd (turai).
`save` = sev. `horse` = horse gram. `mess` = mace.

## Known limits

- 123 dishes list plain "oil", so a peanut, sesame or mustard oil in them cannot be seen.
- Chutneys, chilli sauces, vegetable stock and mixed masalas do not list what is in them.
- A wrong or missing ingredient is only caught when the dish name gives it away.

## Main sources

FSSAI Labelling and Display compendium (reg. 5(14)) and asafoetida standard; FDA food allergies page; FARE (milk, wheat,
soy, peanut); ACAAI and AAAAI (tree nuts); Coeliac UK (oats); Anaphylaxis UK (mustard); Allergy UK (sesame).
FSSAI's required label list does not include sesame or mustard.

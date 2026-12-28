"""
Real plans for every allergy choice and diet, checked ingredient by ingredient.

Needs the local Postgres with the recipe pool. Saves nothing. Not run in CI (no database there).

    python -m tests.test_plan_allergens_db [diet ...]     (one process per diet is faster)
"""
import asyncio
import sys
import time

from dotenv import load_dotenv
from sqlalchemy import text

load_dotenv()

from app.core.database import AsyncSessionLocal  # noqa: E402
from app.services.diet_plan_service import DietPlanService, validate_plan  # noqa: E402

# Plain words on purpose, not the app's own word lists: a mistake there must not hide itself here.
MUST_NOT = {
    "Dairy / Lactose": "(paneer|ghee|curd|cheese|khoya|yogh?urt|fresh cream|buttermilk)",
    "Gluten / Wheat": r"(\mwheat|maida|semolina|sooji|bread|vermicelli|asafoetida)",
    "Tree Nuts": "(cashew|almond|walnut|pista)",
    "Shellfish / Fish": "(prawn|shrimp|crab|fish|rohu)",
    "Eggs": r"\meggs?\M",
    "Soy": "(soya|soy |tofu)",
    "Peanuts": "(peanut|groundnut|moongphali)",
}
CASES = [([a], [], a) for a in MUST_NOT] + [
    (["Dairy / Lactose", "Gluten / Wheat"], [], "Dairy / Lactose"),
    (["Dairy / Lactose", "Gluten / Wheat"], [], "Gluten / Wheat"),
    ([], ["Celiac Disease"], "Gluten / Wheat"),
    (["milk products and nuts"], [], "Dairy / Lactose"),
    (["dairy"], [], "Dairy / Lactose"),
]

DIETS = ("Vegetarian", "Eggetarian", "Non-Vegetarian")


async def run(gate, diet, allergies, conditions, check):
    user = {"id": "0", "gender": "Female", "height": 160.0, "weight": 65.0, "age": 35, "activity_level": "LA",
            "diet": diet, "health_condition": "Healthy", "region": "North", "health_goals": [], "pace_preference": None,
            "medical_conditions": conditions, "food_allergies": allergies}
    async with gate, AsyncSessionLocal() as s:
        t = time.perf_counter()
        plan = await DietPlanService().generate_diet_plan(user, s)
        took = time.perf_counter() - t
        ids = {d["food_id"] for c in plan.combos for d in c["dishes"]}
        bad = (await s.execute(text(
            "SELECT DISTINCT f.recipe_name || ': ' || i.name FROM food_items f JOIN recipe_ingredients r ON r.food_item_id=f.id "
            "JOIN ingredients i ON i.id=r.ingredient_id WHERE f.id = ANY(:ids) AND i.name ~* :rx "
            "AND i.name !~* '(coconut|soya? milk|rice flour|eggless|vegan|almond milk|peanut butter)'"),
            {"ids": list(ids), "rx": MUST_NOT[check]})).scalars().all()
        problem = validate_plan(plan, diet)
    ok = not bad and not problem
    print(f"{'PASS' if ok else 'FAIL'} {diet:15} {'+'.join(allergies + conditions):32} checked {check:17} "
          f"{len(ids):3} different dishes {took:5.1f}s {problem or ''} {bad[:5] or ''}", flush=True)
    return ok


async def main():
    gate = asyncio.Semaphore(2)
    results = await asyncio.gather(*(run(gate, d, *c) for d in sys.argv[1:] or DIETS for c in CASES))
    print("ALL PASSED" if all(results) else f"{results.count(False)} FAILED")
    return 0 if all(results) else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))

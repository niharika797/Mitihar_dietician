"""
Correct wrong diet labels, garbled ingredient names and missing allergens in the dish data.

Run it after rebuild_ingredient_quantities / merge_duplicate_ingredients and before the
nutrition and tag scripts; db-backups/RESTORE.md has the full order. Every change is guarded
by the value it expects to find, so a second run, or a run on a database that already has the
fix, changes nothing. Old values go to data_change_audit_log (actor 'system:dish_data').

    python -m scripts.correct_dish_data            # dry run: everything is rolled back
    python -m scripts.correct_dish_data --write
"""
import json
import os
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine, text

PROJECT_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(PROJECT_ROOT / ".env")
sys.path.insert(0, str(PROJECT_ROOT))

from app.services.dish_service import normalize_dish_name  # noqa: E402

ACTOR = "system:dish_data"

# (id, name, label it has, label its ingredients call for)
LABELS = [
    (1055, "Chicken Dumplings", "Vegetarian", "Non-Vegetarian"),
    (1141, "Butter Chicken With Tandoori Mayo", "Vegetarian", "Non-Vegetarian"),
    (210, "Banana Filos", "Vegetarian", "Eggetarian"),
    (1119, "Oats And Rajma Cutlet", "Vegetarian", "Eggetarian"),
    (2252, "Curry Fried Quinoa Rice", "Vegetarian", "Eggetarian"),
    (3313, "Potato Latkes", "Vegetarian", "Eggetarian"),
    (3466, "Achappam", "Vegetarian", "Eggetarian"),
]
# "Jhinge" (ridge gourd) was translated as "prawn"; the recipe has no prawns.
DISH_NAMES = [(850, "Prawn Malai Curry", "Ridge Gourd Malai Curry")]
# (extra dish, dish it copies): milk tea stored a second time as Non-Vegetarian.
DUPLICATE_DISHES = [(239, 229, "Morning Chai Coffee")]
# The recipe contains it, but neither the name nor the ingredient rows say so.
# Amounts are unknown, so only the allergen is recorded.
ALLERGENS = [
    (2550, "Leftover Dal Paratha", ["dairy", "gluten"]),
    (2671, "Tapioca With Coconut Curd Chutney", ["dairy"]),
    (306, "Millet Khichdi", ["dairy"]),
    (2015, "Quinoa Vangi Bath", ["gluten", "tree nuts"]),
    (1161, "Thayir Semiya", ["dairy", "gluten", "tree nuts"]),
]
# Mistranslated or misspelt -> what it is. The target wins even when both names are in use.
MEANS = {
    "Arabic": "Arbi", "Good": "Jaggery", "Horse": "Horse gram dal", "Hung": "Hung curd",
    "Lavang": "Cloves", "Long": "Cloves", "Mess": "Mace powder", "Of casmis": "Raisins",
    "Raddish": "Radish", "Rye": "Mustard seeds", "Save": "Sev", "Trumpet": "Ridge gourd",
    "Corriander": "Coriander", "Figaro pure olive oil": "Olive oil", "Red chilli flax": "Red chilli flakes",
    "Coconut fresh": "Fresh coconut", "coconut (fresh)": "Fresh coconut",
    "/ 2 teaspoon rye": "Mustard seeds", "Of trumpet": "Ridge gourd",
}
NOT_FOOD = ["1/2", "Charcoal", "Coal", "Green", "Leaf", "Spoon", "Toothpicks"]
GLUTEN = ["Barley", "Breads", "Flour", "Multigrain flour", "Asafoetida"]
NOT_GLUTEN = ["Boondi", "Red khara sev", "Rice rava", "Sev", "Soy flour"]
# Calories did not match protein, carbohydrate and fat. USDA FoodData Central, raw, per 100 g.
NUTRITION = {
    "Coconut": (354, 3.33, 15.23, 33.49, 9.0),
    "Coconut fresh": (354, 3.33, 15.23, 33.49, 9.0),
    "coconut (fresh)": (354, 3.33, 15.23, 33.49, 9.0),
    "Fresh coconut": (354, 3.33, 15.23, 33.49, 9.0),
    "Coriander": (23, 2.13, 3.67, 0.52, 2.8),
    "Green coriander": (23, 2.13, 3.67, 0.52, 2.8),
    "Coriander powder": (298, 12.37, 54.99, 17.77, 41.9),
    "Milk": (61, 3.15, 4.8, 3.25, 0.0),
}
MACROS = ("calories_per_100g", "protein_per_100g", "carbs_per_100g", "fat_per_100g", "fiber_per_100g")

_UNIT = (r"(?:small |big )?(?:teaspoons?|tablespoons?|tbsp|tsp|cups?|spoons?|inch(?:es)?|sprigs?|liter|"
         r"nuggets|stalks?|cast|buds?)")
_NOISE = re.compile(rf"^(?:[\d/+\s.]+|to (?=\d)|or (?=\d)|of |{_UNIT} )")


def clean_name(name: str) -> str:
    """'/ 2 tablespoon ghee' -> 'ghee': drops amounts and units the import left in the name."""
    name, before = " ".join(name.lower().split()), None
    while name != before:
        before, name = name, _NOISE.sub("", name).strip()
    return name


def spoon_grams(name: str) -> float | None:
    """Grams named by a leftover spoon measure ('/ 2 teaspoon coriander powder' -> 2.5), else None.

    The import lost the leading 1 of '1/2', so '/ 2' means a half.
    """
    m = re.match(r"^(?:to )?(\+ ?\d+|\d+ ?/ ?\d+|/ ?\d+|\d+)?\s*(small |big )?(teaspoon|tablespoon|tbsp|tsp|spoon)s?\b",
                 name.lower())
    if not m:
        return None
    count, size, unit = (m[1] or "1").replace(" ", "").lstrip("+"), m[2] or "", m[3]
    top, _, bottom = count.partition("/")
    amount = float(top or 1) / float(bottom or 1)
    small = unit in ("teaspoon", "tsp") or size == "small "
    return round(amount * (5 if small else 15), 2)


def singular(name: str) -> str:
    name = re.sub(r"\bchil(?:l)?ies\b|\bchili\b", "chilli", " ".join(name.lower().split()))
    name = re.sub(r"\b(tomato|potato|mango)es\b", r"\1", name)
    return re.sub(r"(\w{3,}[^s])s\b", r"\1", name)


def main() -> None:
    write = "--write" in sys.argv
    engine = create_engine(os.environ["DATABASE_URL"].replace("+asyncpg", "+psycopg2"))
    print(f"Database: {engine.url.database}")
    done: Counter[str] = Counter()

    with engine.connect() as conn:
        def log(table, row_id, action, field, before, after, reason):
            conn.execute(text(
                "INSERT INTO data_change_audit_log (target_table, target_id, action, field_changed,"
                " before_value, after_value, actor, reason) VALUES (:t, :i, :a, :f, CAST(:b AS jsonb),"
                " CAST(:n AS jsonb), :who, :r)"),
                {"t": table, "i": row_id, "a": action, "f": field, "b": json.dumps(before),
                 "n": json.dumps(after), "who": ACTOR, "r": reason})
            done[reason] += 1

        # ── dishes ──────────────────────────────────────────────────────────
        for fid, name, old, new in LABELS:
            if conn.execute(text("UPDATE food_items SET diet_type = :n WHERE id = :i AND recipe_name = :r AND diet_type = :o"),
                            {"n": new, "i": fid, "r": name, "o": old}).rowcount:
                log("food_items", fid, "update", "diet_type", old, new, "diet label contradicts the ingredients")
        for fid, old, new in DISH_NAMES:
            if conn.execute(text("UPDATE food_items SET recipe_name = :n, name_normalized = :k WHERE id = :i AND recipe_name = :o"),
                            {"n": new, "k": normalize_dish_name(new), "i": fid, "o": old}).rowcount:
                log("food_items", fid, "update", "recipe_name", old, new, "mistranslated dish name")
        for extra, kept, name in DUPLICATE_DISHES:
            if conn.execute(text("UPDATE food_items SET deleted_at = now() WHERE id = :x AND recipe_name = :n AND deleted_at IS NULL"
                                 " AND EXISTS (SELECT 1 FROM food_items WHERE id = :k AND recipe_name = :n AND deleted_at IS NULL)"),
                            {"x": extra, "k": kept, "n": name}).rowcount:
                log("food_items", extra, "soft_delete", "deleted_at", None, {"merged_into": kept}, "duplicate dish")
        for fid, name, allergens in ALLERGENS:
            if conn.execute(text("INSERT INTO dish_allergens (food_item_id, allergens) SELECT id, CAST(:a AS jsonb)"
                                 " FROM food_items WHERE id = :i AND recipe_name = :n ON CONFLICT (food_item_id) DO NOTHING"),
                            {"a": json.dumps(allergens), "i": fid, "n": name}).rowcount:
                log("dish_allergens", fid, "insert", "allergens", None, allergens, "allergen missing from the ingredient list")

        # ── ingredients ─────────────────────────────────────────────────────
        ings = {r.id: r for r in conn.execute(text(
            "SELECT i.id, i.name, i.source, i.avoid_tags, count(r.id) AS uses FROM ingredients i"
            " LEFT JOIN recipe_ingredients r ON r.ingredient_id = i.id GROUP BY i.id ORDER BY i.id"))}

        for r in list(ings.values()):
            grams = spoon_grams(r.name)
            if grams is None:
                continue
            # 40 g and up is the import's flat 80 g a piece, never a spoonful.
            for rid, qty in conn.execute(text("SELECT id, quantity_g FROM recipe_ingredients WHERE ingredient_id = :i"
                                              " AND quantity_g > :g AND quantity_g >= 10"), {"i": r.id, "g": grams}).all():
                conn.execute(text("UPDATE recipe_ingredients SET quantity_g = :g WHERE id = :i"), {"g": grams, "i": rid})
                log("recipe_ingredients", rid, "update", "quantity_g", qty, grams, "spoonful stored as a piece")

        for r in [r for r in ings.values() if r.name in NOT_FOOD]:
            for rid, fid, qty in conn.execute(text("DELETE FROM recipe_ingredients WHERE ingredient_id = :i"
                                                   " RETURNING id, food_item_id, quantity_g"), {"i": r.id}).all():
                log("recipe_ingredients", rid, "delete", None, {"dish": fid, "ingredient": r.name, "g": qty}, None, "not a food")

        def merge(loser, winner, why):
            """Point every use of loser at winner; a dish that has both gets the sum."""
            if loser.id == winner.id:
                return
            moved = [list(x) for x in conn.execute(text(
                "SELECT id, food_item_id, quantity_g FROM recipe_ingredients WHERE ingredient_id = :l"), {"l": loser.id})]
            p = {"l": loser.id, "w": winner.id}
            conn.execute(text("UPDATE recipe_ingredients w SET quantity_g = w.quantity_g + l.quantity_g FROM recipe_ingredients l"
                              " WHERE l.ingredient_id = :l AND w.ingredient_id = :w AND l.food_item_id = w.food_item_id"), p)
            conn.execute(text("DELETE FROM recipe_ingredients l USING recipe_ingredients w WHERE l.ingredient_id = :l"
                              " AND w.ingredient_id = :w AND l.food_item_id = w.food_item_id"), p)
            conn.execute(text("UPDATE recipe_ingredients SET ingredient_id = :w WHERE ingredient_id = :l"), p)
            conn.execute(text("DELETE FROM patient_pantry l USING patient_pantry w WHERE l.ingredient_id = :l"
                              " AND w.ingredient_id = :w AND l.patient_id = w.patient_id"), p)
            conn.execute(text("UPDATE patient_pantry SET ingredient_id = :w WHERE ingredient_id = :l"), p)
            before = conn.execute(text("DELETE FROM ingredients WHERE id = :l RETURNING to_jsonb(ingredients)"), p).scalar_one()
            log("ingredients", loser.id, "merge", "id", {**before, "rows": moved}, {"merged_into": winner.id}, why)
            del ings[loser.id]

        def rank(r):
            return (r.source != "IFCT2017", -r.uses, r.id)

        def find(name):
            return min((r for r in ings.values() if r.name.lower() == name.lower()), key=rank, default=None)

        for wrong, right in MEANS.items():
            if (bad := find(wrong)) and (good := find(right)):
                merge(bad, good, "garbled ingredient name")

        clean: dict[str, list] = defaultdict(list)
        for r in ings.values():
            if clean_name(r.name) == " ".join(r.name.lower().split()):
                clean[singular(r.name)].append(r)
        for r in list(ings.values()):
            target = clean_name(r.name)
            if not target or target == " ".join(r.name.lower().split()):
                continue
            if matches := clean.get(singular(target)):
                merge(r, min(matches, key=rank), "garbled ingredient name")
            else:
                conn.execute(text("UPDATE ingredients SET name = :n, name_normalized = :k WHERE id = :i"),
                             {"n": target.capitalize(), "k": target, "i": r.id})
                log("ingredients", r.id, "update", "name", r.name, target.capitalize(), "garbled ingredient name")
        for group in clean.values():
            group = [r for r in group if r.id in ings]
            if len(group) > 1 and sum(r.uses > 0 for r in group) > 1:
                winner = min(group, key=rank)
                for r in group:
                    merge(r, winner, "same ingredient, singular and plural")

        for r in ings.values():
            tags = set(r.avoid_tags or [])
            want = tags | {"avoid_gluten"} if r.name in GLUTEN else tags - {"avoid_gluten"} if r.name in NOT_GLUTEN else tags
            if want != tags:
                conn.execute(text("UPDATE ingredients SET avoid_tags = CAST(:t AS jsonb) WHERE id = :i"),
                             {"t": json.dumps(sorted(want)), "i": r.id})
                log("ingredients", r.id, "update", "avoid_tags", sorted(tags), sorted(want), "gluten tag")
        by_name = {k.lower(): v for k, v in NUTRITION.items()}
        for r in ings.values():
            if not (values := by_name.get(r.name.lower())):
                continue
            old = conn.execute(text(f"SELECT {', '.join(MACROS)} FROM ingredients WHERE id = :i"), {"i": r.id}).one()
            if tuple(old) != tuple(map(float, values)):
                conn.execute(text(f"UPDATE ingredients SET {', '.join(f'{c} = :{c}' for c in MACROS)}, source = 'USDA'"
                                  " WHERE id = :i"), {**dict(zip(MACROS, values, strict=True)), "i": r.id})
                log("ingredients", r.id, "update", "nutrition", list(old), list(values), "nutrition values contradict each other")

        for reason, n in sorted(done.items()):
            print(f"  {n:>5}  {reason}")
        if write:
            conn.commit()
            print("Written. Next: recalculate_recipe_nutrition --write (see db-backups/RESTORE.md).")
        else:
            conn.rollback()
            print("Dry run, nothing written. Add --write to apply.")


if __name__ == "__main__":
    main()

"""
Task 5 — Link food_items JSONB ingredients to recipe_ingredients table.

For each food_item with JSONB ingredients, match each ingredient name
to ingredients table by name_normalized, then insert recipe_ingredients row.
Dishes that already have ingredient rows are left alone: those were reviewed by hand.
Trial run by default; --write saves.
Prints match rate.
"""
import asyncio
import sys
import os
import re

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from sqlalchemy import text
from app.core.database import AsyncSessionLocal
from scripts._guard import write_mode


def normalize(name: str) -> str:
    return re.sub(r'\s+', ' ', name.strip().lower())


async def main() -> None:
    write = write_mode()
    async with AsyncSessionLocal() as db:
        # Build name_normalized → id lookup for ingredients
        result = await db.execute(text(
            "SELECT id, name_normalized FROM ingredients WHERE name_normalized IS NOT NULL"
        ))
        norm_to_id: dict[str, int] = {row[1]: row[0] for row in result.fetchall()}
        print(f"Ingredients in lookup: {len(norm_to_id)}")

        # Fetch all food_items with non-empty JSONB ingredients
        result = await db.execute(text("""
            SELECT id, jsonb_array_length(ingredients), ingredients
            FROM food_items
            WHERE jsonb_array_length(ingredients) > 0
              AND NOT EXISTS (SELECT 1 FROM recipe_ingredients ri WHERE ri.food_item_id = food_items.id)
            ORDER BY id
        """))
        food_items = result.fetchall()
        print(f"Food items to process: {len(food_items)}")

        total_refs = 0
        matched_refs = 0
        unmatched_names: set[str] = set()

        errors = 0
        for food_id, _, ingredients_json in food_items:
            if not ingredients_json:
                continue

            # Two raw ingredient names can normalize to the same ingredient_id
            # (e.g. "Onion" / "onion "). Sum their quantities into one row --
            # inserting both as separate rows would violate uq_recipe_ingredient.
            by_ing_id: dict[int, float] = {}
            for ing in ingredients_json:
                name = ing.get("name", "")
                amount_g = ing.get("amount_g")
                if not name or amount_g is None:
                    continue

                if not amount_g or float(amount_g) <= 0:
                    continue
                total_refs += 1
                norm = normalize(name)
                ing_id = norm_to_id.get(norm)

                if ing_id is None:
                    unmatched_names.add(name)
                    continue

                by_ing_id[ing_id] = by_ing_id.get(ing_id, 0.0) + float(amount_g)

            try:
                for ing_id, qty in by_ing_id.items():
                    await db.execute(text("""
                        INSERT INTO recipe_ingredients (food_item_id, ingredient_id, quantity_g)
                        VALUES (:fid, :iid, :qty)
                    """), {"fid": food_id, "iid": ing_id, "qty": qty})
                    matched_refs += 1
                # Commit per food_item -- a bad dish rolls back only its own
                # rows, not every other dish already processed in this run.
                await (db.commit() if write else db.rollback())
            except Exception as e:
                await db.rollback()
                errors += 1
                print(f"  food_item {food_id}: failed to insert recipe_ingredients ({e})")

        match_pct = round(matched_refs * 100 / total_refs, 1) if total_refs else 0
        print(f"\nTotal ingredient references: {total_refs}")
        print(f"Matched:   {matched_refs} ({match_pct}%)")
        print(f"Unmatched: {total_refs - matched_refs} ({round(100 - match_pct, 1)}%)")
        print(f"Food items with insert errors (rolled back): {errors}")

        # Verify row count
        count = await db.execute(text("SELECT COUNT(*) FROM recipe_ingredients"))
        print(f"\nrecipe_ingredients rows now: {count.scalar()}")

        if unmatched_names:
            print(f"\nSample unmatched names ({min(20, len(unmatched_names))} of {len(unmatched_names)}):")
            for n in sorted(unmatched_names)[:20]:
                print(f"  - {n}")


if __name__ == "__main__":
    asyncio.run(main())

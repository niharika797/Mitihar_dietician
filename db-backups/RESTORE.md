# Restoring the Mityahar content database

The food / recipe / ingredient / meal-template data is **not** produced by the seed scripts
anymore. `seed_food_items.py` is broken (references the dropped `instructions` column) and
`seed_6k_recipes.py` needs a USDA API key + ~6000 live calls. Restore the committed content
dump instead — no API keys, no Firebase required.

**`db-backups/mityahar_content_2026-07-31.sql`** — data-only: ~2116 dishes (1780 verified+live
after the Stage-6 dedup; 153 soft-deleted merge-losers + 183 parked conflicts carried along),
950 ingredients (with IFCT2017 nutrition), ~18k `recipe_ingredients`, 180 meal templates, plus
the medical `avoid_tags`/`prefer_tags` and `name_normalized`. **No patient/doctor data** — create
your own accounts (step 5). FK-clean (doctor links nulled) and dedup-clean, so it restores into a
fresh schema (which now includes the `uq_fi_canonical` unique index) without collision.

## Setup (fresh clone)

1. Set your DB password and start Postgres (compose defaults: user `admin`, db `mityahar_db`):
   ```bash
   # .env must contain POSTGRES_PASSWORD=<something>  (no default)
   docker compose up -d
   ```
2. Create the schema — `alembic` is the source of truth (not the stale `schema_only.sql`):
   ```bash
   python -m alembic upgrade head
   ```
3. Restore the content dump:
   ```bash
   # bash
   docker exec -e PGPASSWORD="$POSTGRES_PASSWORD" -i mityahar_postgres \
     psql -U admin -d mityahar_db < db-backups/mityahar_content_2026-07-31.sql
   ```
   ```powershell
   # PowerShell
   Get-Content db-backups\mityahar_content_2026-07-31.sql | `
     docker exec -e PGPASSWORD=$env:POSTGRES_PASSWORD -i mityahar_postgres psql -U admin -d mityahar_db
   ```
4. Correct the restored data (about 20 seconds). The dump is from before the August 2026 quantity
   fixes and still has wrong diet labels, so do not skip this. Order matters:
   ```bash
   mkdir -p data/review
   python -m scripts.export_recipe_ingredients_review
   python -m scripts.rebuild_ingredient_quantities
   python -m scripts.import_recipe_ingredients_review data/review/recipe_ingredients_review.csv --skip-backup  # type APPLY
   python -m scripts.merge_duplicate_ingredients --write        # type Y
   python -m scripts.correct_dish_data --write
   python -m scripts.recalculate_recipe_nutrition --write
   python -m scripts.compute_dish_micronutrients --write
   python -m scripts.derive_recipe_tags --write                 # these two always run as a pair:
   python -m scripts.derive_medical_tags --write                # the second restores the nutrient-based tags
   ```
   On a database that already has the August fixes, run only from `correct_dish_data` on.
5. Seed your own accounts (plain inserts, no API):
   ```bash
   python -m scripts.seed_admin
   python -m scripts.seed_test_doctor
   python -m scripts.seed_test_patients
   ```
6. Run the backend:
   ```bash
   python -m uvicorn app.main:app --port 8001 --host 0.0.0.0
   ```

## Do NOT run
- `scripts/seed_food_items.py` — broken (dropped `instructions` column).
- `scripts/seed_6k_recipes.py` — needs a USDA API key + ~6000 live calls. Superseded by the dump.

## Refreshing the dump (maintainers, after content changes)
```bash
docker exec -e PGPASSWORD="$POSTGRES_PASSWORD" mityahar_postgres pg_dump -h localhost -U admin \
  -d mityahar_db --data-only --no-owner \
  --table=public.food_items --table=public.ingredients \
  --table=public.recipe_ingredients --table=public.meal_templates \
  > db-backups/mityahar_content_<date>.sql
```
Then null `food_items.doctor_id` in the dump if any doctor-authored dishes exist, to keep it
PII-free and FK-clean.

"""
One patient, one doctor, start to finish: unsafe dishes, approval, the patient's week, choosing a meal,
the pantry, the shopping list and the day's totals.

Needs the local Postgres with the recipe pool. Makes its own accounts and deletes them. Not run in CI.

    python -m tests.test_dish_flow_db
"""
import asyncio
import sys

import httpx
from dotenv import load_dotenv
from sqlalchemy import text

load_dotenv()

from app.core.clock import local_today  # noqa: E402
from app.core.database import AsyncSessionLocal  # noqa: E402
from app.core.security import create_access_token  # noqa: E402
from app.main import app  # noqa: E402
from app.models.db_models import Doctor, Patient  # noqa: E402

PAT, DOC = "flow@flow-test.local", "flowdoc@flow-test.local"
RECIPE = "Flow Test Zucchini Bake"
fails = []


def check(name, ok, info=""):
    print(f"{'PASS' if ok else 'FAIL'} {name} {'' if ok else info}", flush=True)
    if not ok:
        fails.append(name)


async def sql(q, **p):
    async with AsyncSessionLocal() as s:
        r = await s.execute(text(q), p)
        await s.commit()
        return r.fetchall() if r.returns_rows else None


async def clean():
    pid = "(SELECT id FROM patients WHERE email=:e)"
    for q in (f"DELETE FROM doctor_meal_overrides WHERE patient_id IN {pid}", f"DELETE FROM patient_meal_choices WHERE patient_id IN {pid}",
              f"DELETE FROM meal_logs WHERE patient_id IN {pid}", f"DELETE FROM meal_ratings WHERE patient_id IN {pid}",
              f"DELETE FROM recommendations WHERE patient_id IN {pid}", f"DELETE FROM progress_logs WHERE patient_id IN {pid}",
              f"DELETE FROM patient_visits WHERE patient_id IN {pid}", "DELETE FROM patients WHERE email=:e"):
        await sql(q, e=PAT)
    await sql("DELETE FROM recipe_ingredients WHERE food_item_id IN (SELECT id FROM food_items WHERE recipe_name=:n)", n=RECIPE)
    await sql("DELETE FROM food_items WHERE recipe_name=:n", n=RECIPE)
    await sql("DELETE FROM doctors WHERE email=:e", e=DOC)


async def main():
    await clean()
    async with AsyncSessionLocal() as s:
        doc = Doctor(email=DOC, hashed_password="x", name="Flow Doc", is_active=True)
        s.add(doc)
        await s.flush()
        pat = Patient(email=PAT, hashed_password="x", name="Flow Pat", gender="Female", height_cm=160, weight_kg=65, bmi=25.4,
                      tdee=1800, activity_level="LA", diet_type="Vegetarian", region="North", subscription_status="active",
                      doctor_id=doc.id, user_type="doctor_connected")
        s.add(pat)
        await s.commit()
        did, pid = doc.id, pat.id
    ptok = create_access_token({"sub": PAT, "sub_status": "active", "patient_id": pid})
    dtok = create_access_token({"sub": DOC, "role": "doctor", "doctor_id": did})
    today = str(local_today())

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t/api/v1") as c:
        P, D = {"headers": {"Authorization": f"Bearer {ptok}"}}, {"headers": {"Authorization": f"Bearer {dtok}"}}
        week = lambda: c.get("/meal-plan/week", **P)  # noqa: E731
        r = await c.post("/diet-plans/generate", **P)
        check("generate: made, and the draft's ingredients are not shown", r.status_code == 200 and not r.json()["ingredient_checklist"], r.text[:200])
        check("draft: patient sees 'pending'", (await week()).json()["approval_status"] == "pending")

        combo = ("SELECT w.id, w.dishes FROM weekly_combos w JOIN recommendations r ON r.id = w.recommendation_id "
                 "WHERE r.patient_id = :p AND r.is_active AND w.slot_date = :d AND w.meal_type = :m ORDER BY w.id DESC LIMIT 1")
        for meal in ("Breakfast", "Lunch", "Dinner"):
            cid, old = (await sql(combo, p=pid, d=local_today(), m=meal))[0]
            r = await c.post(f"/doctor/patients/{pid}/weekly-plan/combos/{cid}/swap", json={}, **D)
            new = (await sql(combo, p=pid, d=local_today(), m=meal))[0][1]
            mains = lambda ds: {d["food_id"] for d in ds if d["slot_type"] != "accompaniment"}  # noqa: E731
            check(f"swap {meal}: every dish but the side is new", r.status_code == 200 and not mains(old) & mains(new), r.text[:200])
        side = next(d["food_id"] for d in new if d["slot_type"] == "accompaniment")
        await sql("INSERT INTO patient_dish_preferences (patient_id, food_item_id, preference_type, added_by_doctor_id) "
                  "VALUES (:p, :f, 'block', :d)", p=pid, f=side, d=did)
        await c.post(f"/doctor/patients/{pid}/weekly-plan/combos/{cid}/swap", json={}, **D)
        kept = (await sql(combo, p=pid, d=local_today(), m=meal))[0][1]
        check("swap: a side dish the doctor left out is never put back", kept == new or side not in {d["food_id"] for d in kept})
        await sql("DELETE FROM patient_dish_preferences WHERE patient_id = :p", p=pid)
        check("draft: /my-plan hidden", (await c.get("/diet-plans/my-plan", **P)).status_code == 404)

        # A dairy allergy added after the plan was made, without a new plan, so the draft is unsafe
        await sql("UPDATE patients SET food_allergies='[\"Dairy / Lactose\"]' WHERE id=:p", p=pid)
        approve = f"/doctor/patients/{pid}/weekly-plan/approve"
        r = await c.post(approve, json={}, **D)
        check("approve: 409 lists the unsafe dishes", r.status_code == 409 and r.json()["detail"]["dishes"], r.text[:300])
        await sql("UPDATE recommendations SET approval_status='approved' WHERE patient_id=:p", p=pid)
        ids = [d["food_item_id"] for day in (await week()).json()["days"] for m in day["meals"].values() for k in m["combos"] for d in k["dishes"]]
        dairy = await sql("SELECT DISTINCT f.recipe_name FROM food_items f JOIN recipe_ingredients r ON r.food_item_id=f.id JOIN ingredients i "
                          "ON i.id=r.ingredient_id WHERE f.id = ANY(:i) AND i.name ~* '(paneer|ghee|curd|cheese|khoya|buttermilk)' "
                          "AND i.name !~* 'coconut'", i=ids)
        check(f"approved plan: {len(ids)} dishes shown, none with dairy", ids and not dairy, str(dairy))

        # Editing allergies in the profile makes a new, safe plan
        r = await c.put("/users/me", json={"food_allergies": ["Dairy / Lactose", "Peanuts"], "height": 161}, **P)
        check("profile: allergies and height saved", r.status_code == 200 and r.json()["food_allergies"] == ["Dairy / Lactose", "Peanuts"]
              and float(r.json()["height_cm"]) == 161, r.text[:300])
        check("profile: bad region is 422, not a crash", (await c.put("/users/me", json={"region": "North-Western"}, **P)).status_code == 422)
        n = (await sql("SELECT count(*), count(*) FILTER (WHERE is_active) FROM recommendations WHERE patient_id=:p", p=pid))[0]
        check("profile: one new active plan", tuple(n) == (2, 1), str(n))
        r = await c.post(approve, json={}, **D)
        check("new plan: approved without warnings", r.status_code == 200, r.text[:300])

        days = (await week()).json()["days"]
        lunch = next(d for d in days if d["date"] == today)["meals"]["Lunch"]["combos"]
        combo = lunch[0]
        check("week: dish calories add up to the total", abs(sum(d["calories"] for d in combo["dishes"]) - combo["total_calories"]) < 1, str(combo)[:300])

        # The doctor adds a paneer dish: refused, then allowed with a reason
        paneer = (await sql("SELECT f.id FROM food_items f JOIN recipe_ingredients r ON r.food_item_id=f.id JOIN ingredients i ON i.id=r.ingredient_id "
                            "WHERE f.is_verified AND f.deleted_at IS NULL AND f.slot_type='sabzi' AND f.diet_type='Vegetarian' AND i.name='Paneer' LIMIT 1"))[0][0]
        url = f"/doctor/patients/{pid}/weekly-plan/combos/{combo['combo_id']}/dishes/0"
        r = await c.patch(url, json={"action": "add", "food_item_id": paneer}, **D)
        check("add unsafe dish: 409", r.status_code == 409 and r.json()["detail"]["error"] == "unsafe_dish", r.text[:200])
        assign = {"patient_ids": [pid], "meal_type": "Dinner", "meal_date": today}
        r = await c.post(f"/doctor/recipes/{paneer}/assign", json=assign, **D)
        check("assign unsafe dish: patient skipped and named", r.status_code == 200 and r.json()["updated_count"] == 0 and len(r.json()["unsafe"]) == 1, r.text[:200])
        r = await c.patch(url, json={"action": "add", "food_item_id": paneer, "override_reason": "Tolerates paneer"}, **D)
        check("add with a reason: saved", r.status_code == 200, r.text[:200])
        combos = (await week()).json()["days"][0]["meals"]["Lunch"]["combos"]
        mine = next((k for k in combos if k["combo_id"] == combo["combo_id"]), None)
        check("the accepted dish is shown to the patient", mine and paneer in [d["food_item_id"] for d in mine["dishes"]])
        await sql("UPDATE patients SET medical_conditions='[\"Celiac Disease\"]' WHERE id=:p", p=pid)
        after = [k["combo_id"] for d in (await week()).json()["days"] for m in d["meals"].values() for k in m["combos"]]
        check("new condition: some options disappear at once", 0 < len(after) < 84, str(len(after)))
        await sql("UPDATE patients SET medical_conditions='[]' WHERE id=:p", p=pid)
        combo = mine

        # The doctor's own recipe
        body = {"recipe_name": RECIPE, "slot_type": "sabzi", "cal_per_serving": 180, "diet_type": "Vegetarian"}
        check("recipe without the 'contains' answer: 422", (await c.post("/doctor/recipes", json=body, **D)).status_code == 422)
        r = await c.post("/doctor/recipes/check", json={"recipe_name": "Paneer Butter Masala"}, **D)
        check("recipe check: suggests dairy and similar dishes", "dairy" in r.json()["contains"] and r.json()["similar"], r.text[:200])
        r = await c.post("/doctor/recipes", json={**body, "contains": ["dairy"]}, **D)
        check("recipe saved", r.status_code == 201, r.text[:300])
        own = r.json()["id"]
        r = await c.post(f"/doctor/recipes/{own}/assign", json=assign, **D)
        check("own recipe marked dairy: refused for this patient", r.json()["updated_count"] == 0 and r.json()["unsafe"], r.text[:200])
        r = await c.post("/doctor/recipes", json={**body, "contains": []}, **D)
        r = await c.post(f"/doctor/recipes/{own}/assign", json=assign, **D)
        check("own recipe marked safe: in the plan", r.json()["updated_count"] == 1, r.text[:200])
        dinner = (await week()).json()["days"][0]["meals"]["Dinner"]["combos"]
        check("it is in every dinner option", dinner and all(own in [d["food_item_id"] for d in k["dishes"]] for k in dinner))

        # Choosing a meal
        detail = (await c.get(f"/meal-plan/combo/{combo['combo_id']}/dishes", **P)).json()["dishes"]
        check("details: ingredients for every dish", all(d["ingredients"] and d["protein"] >= 0 for d in detail), str(detail)[:200])
        ing = (await sql("SELECT i.id, r.quantity_g FROM recipe_ingredients r JOIN ingredients i ON i.id=r.ingredient_id "
                         "WHERE r.food_item_id=:f AND i.name='Paneer'", f=paneer))[0]
        need = float(ing[1])
        small = round(need * 0.5, 2)
        stock = lambda: sql("SELECT quantity_g, in_stock FROM patient_pantry WHERE patient_id=:p AND ingredient_id=:i", p=pid, i=ing[0])  # noqa: E731
        await c.post("/meal-plan/pantry/toggle", params={"ingredient_id": ing[0], "have": True, "quantity_g": small}, **P)
        pick = {"weekly_combo_id": combo["combo_id"], "date": today, "meal_type": "Lunch"}
        other = {**pick, "weekly_combo_id": next(k["combo_id"] for k in combos if k["combo_id"] != combo["combo_id"])}
        check("choose: another meal's option is refused", (await c.post("/meal-plan/confirm-choice", json={**pick, "meal_type": "Dinner"}, **P)).status_code == 404)
        r = await c.post("/meal-plan/confirm-choice", json={**pick, "bowl_size": "small"}, **P)
        check("choose: calories follow the plan and the size", r.status_code == 200 and abs(r.json()["calories"] - combo["total_calories"] * .75) < 1, r.text[:200])
        today_stats = (await c.get("/progress/today", **P)).json()
        check("today: chosen meal counted with protein", abs(today_stats["calories"]["consumed"] - r.json()["calories"]) < 1
              and today_stats["macros"]["protein"] > 0, str(today_stats))
        check("streak counts a chosen meal", (await c.get("/progress/streak", **P)).json()["streak_days"] == 1)
        await c.post("/meal-plan/confirm-choice", json=pick, **P)
        used = float((await stock())[0][0])
        check("pantry: used up, not negative", used == 0, str(used))
        r = await asyncio.gather(*(c.post("/meal-plan/confirm-choice", json=other, **P) for _ in range(2)))
        back = float((await stock())[0][0])
        paneer_other = paneer in [d["food_item_id"] for d in next(k for k in combos if k["combo_id"] == other["weekly_combo_id"])["dishes"]]
        check("pantry: changing the meal puts back only what was taken", paneer_other or back == small, f"{back} != {small}")
        await c.post("/meal-plan/pantry/toggle", params={"ingredient_id": ing[0], "have": False}, **P)
        await c.post("/meal-plan/pantry/toggle", params={"ingredient_id": ing[0], "have": True}, **P)
        check("pantry: untick and tick keeps the amount", (await stock())[0] == (back, True), str(await stock()))
        r = await c.get("/meal-plan/shopping-list", **P)
        names = [i["ingredient"].lower() for g in r.json()["grouped"].values() for i in g]
        check("shopping list: filled, no double names", r.status_code == 200 and names and len(names) == len(set(names)), r.text[:200])
        r = await c.get("/meal-plan/beverages", **P)
        milk = [b["recipe_name"] for b in r.json()["beverages"] if any(w in b["recipe_name"].lower() for w in ("milk", "lassi", "chai"))]
        check("drinks: no milk drinks for a dairy allergy", r.status_code == 200 and not milk, str(milk))

        # Food log
        await c.post("/progress/log/meal", json={"meal_type": "Snack", "calories": 100}, **P)
        log = (await sql("SELECT id FROM meal_logs WHERE patient_id=:p", p=pid))[0][0]
        await c.put(f"/progress/log/meal/{log}", json={"calories": 250}, **P)
        total = (await sql("SELECT total_calories_consumed FROM progress_logs WHERE patient_id=:p", p=pid))[0][0]
        check("editing a food log updates the day's total", float(total) == 250, str(total))
        for _ in range(2):
            r = await c.post("/progress/meal/rate", json={"food_item_id": paneer, "rating": 1}, **P)
        n = (await sql("SELECT count(*) FROM meal_ratings WHERE patient_id=:p", p=pid))[0][0]
        check("same rating twice: one row", r.status_code == 201 and n == 1, f"{r.text[:200]} {n}")
    await clean()
    print("FAILED: " + ", ".join(fails) if fails else "ALL PASSED")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))

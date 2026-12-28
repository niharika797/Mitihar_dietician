/**
 * Session 21 — Patient App Adaptive UI
 * Verifies: meal suggestions, dish selection, calorie ring, snack log,
 *           week-strip past day, and selection persistence on reload.
 *
 * RN Web Pressable elements render as plain divs — native Playwright click()
 * times out. All interactions use pressRN(), which dispatches the full
 * pointer event sequence required to trigger React Native Web's Pressability.
 */
import { test, expect, Page } from "@playwright/test";

// ── Helpers ────────────────────────────────────────────────────────────────

/** Dispatch the pointer/mouse event sequence React Native Web Pressable needs. */
async function pressRN(page: Page, text: string): Promise<boolean> {
  return page.evaluate((targetText: string) => {
    const all = [...document.querySelectorAll("div")];
    for (const el of all) {
      if (el.children.length === 0 && el.textContent === targetText) {
        let p: Element | null = el.parentElement;
        for (let i = 0; i < 6; i++) {
          if (!p) break;
          const key = Object.keys(p).find((k) => k.startsWith("__reactProps"));
          if (key && (p as any)[key]?.onClick) {
            const rect = p.getBoundingClientRect();
            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2;
            const opts = { bubbles: true, cancelable: true, clientX: cx, clientY: cy, pointerId: 1 };
            p.dispatchEvent(new PointerEvent("pointerdown", opts));
            p.dispatchEvent(new PointerEvent("pointerup", opts));
            p.dispatchEvent(new MouseEvent("click", opts));
            return true;
          }
          p = p.parentElement;
        }
      }
    }
    return false;
  }, text);
}

/** Same as pressRN but matches partial/contains text. */
async function pressRNContains(page: Page, text: string): Promise<boolean> {
  return page.evaluate((targetText: string) => {
    const all = [...document.querySelectorAll("div")];
    for (const el of all) {
      if (el.children.length === 0 && el.textContent?.includes(targetText)) {
        let p: Element | null = el.parentElement;
        for (let i = 0; i < 6; i++) {
          if (!p) break;
          const key = Object.keys(p).find((k) => k.startsWith("__reactProps"));
          if (key && (p as any)[key]?.onClick) {
            const rect = p.getBoundingClientRect();
            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2;
            const opts = { bubbles: true, cancelable: true, clientX: cx, clientY: cy, pointerId: 1 };
            p.dispatchEvent(new PointerEvent("pointerdown", opts));
            p.dispatchEvent(new PointerEvent("pointerup", opts));
            p.dispatchEvent(new MouseEvent("click", opts));
            return true;
          }
          p = p.parentElement;
        }
      }
    }
    return false;
  }, text);
}

/**
 * Navigate directly to /meals.
 * Auth tokens are pre-injected into localStorage via storageState (global-setup.ts).
 * No login UI needed — bootstrap() reads the token and authenticates before render.
 */
async function goToMeals(page: Page) {
  await page.goto("/meals");
  // 45s covers the rare case where Metro cache missed and needs to recompile.
  // After global-setup pre-warms the bundle, this typically resolves in <5s.
  await page.waitForSelector("text=Breakfast", { timeout: 45_000 });
}

// ── Tests ──────────────────────────────────────────────────────────────────

const mealRow = (page: Page, meal: string) => page.getByRole("button", { name: new RegExp(`^${meal}`) });

/** Opens lunch and picks the option at `index`, whether or not lunch was already chosen. */
async function chooseLunch(page: Page, index: number): Promise<string> {
  const lunch = mealRow(page, "Lunch");
  if ((await lunch.getAttribute("aria-expanded")) !== "true") await lunch.click();
  const option = page.getByRole("radio").nth(index);
  const name = (await option.locator("div").filter({ hasNotText: "with " }).last().textContent()) ?? "";
  await option.click();
  await page.getByRole("button", { name: /^(Choose|Keep) / }).first().click();
  await expect(lunch).not.toHaveAttribute("aria-expanded", "true"); // saved, and the row has closed
  return name.trim();
}

test("Test 1 — Meals tab shows all 3 meals", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await goToMeals(page);
  for (const meal of ["Breakfast", "Lunch", "Dinner"]) await expect(mealRow(page, meal)).toBeVisible();
  expect(errors.filter((e) => !e.includes("401")).length).toBe(0);
});

test("Test 2 — A chosen lunch can be changed", async ({ page }) => {
  await goToMeals(page);
  await chooseLunch(page, 0);
  await expect(mealRow(page, "Lunch")).toContainText(/[1-9]\d*$/);
  const second = await chooseLunch(page, 1);
  await expect(mealRow(page, "Lunch")).toContainText(second);
});

test("Test 3 — Home tab shows the chosen lunch with non-zero kcal", async ({ page }) => {
  await goToMeals(page);
  await page.goto("/");
  const calories = page.getByLabel(/kilocalories today/);
  await expect(calories).toBeVisible({ timeout: 20000 });
  await expect(calories.locator("svg")).toBeVisible();

  const lunch = page.getByRole("button", { name: /^Lunch/ });
  await expect(lunch).toContainText(/[1-9]\d*$/, { timeout: 20000 });
});

test("Test 4 — Snack log bottom sheet logs correctly", async ({ page }) => {
  await goToMeals(page);
  await page.goto("/");
  await page.waitForSelector("text=Add snack", { timeout: 20000 });

  // Open snack bottom sheet
  const opened = await pressRN(page, "Add snack");
  expect(opened).toBe(true);
  await page.waitForTimeout(500);

  // Sheet visible
  await expect(page.getByText("Add a snack")).toBeVisible();

  // Tap 200 preset
  const preset = await pressRN(page, "200");
  expect(preset).toBe(true);
  await page.waitForTimeout(500);

  // Input shows 200
  const inputVal = await page.evaluate(() => {
    const inputs = [...document.querySelectorAll("input")];
    return inputs[0]?.value ?? null;
  });
  expect(inputVal).toBe("200");

  // Tap Add and wait for 200 response
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/progress/log/meal") && r.status() === 200, { timeout: 10000 }),
    pressRN(page, "Add 200 kcal"),
  ]);
  expect(response.status()).toBe(200);

  // Bottom sheet closed (280ms animation + buffer)
  await page.waitForTimeout(1500);
  const sheetGone = await page.evaluate(() =>
    ![...document.querySelectorAll("div")].some(
      (el) => el.children.length === 0 && el.textContent === "Add 200 kcal"
    )
  );
  expect(sheetGone).toBe(true);

  // Consumed calories updated (> 0)
  await page.waitForTimeout(1000);
  const consumed = await page.evaluate(() => {
    const all = [...document.querySelectorAll("div")];
    // The consumed calorie display is the first standalone integer in the calorie section
    for (const el of all) {
      const t = el.textContent?.trim() ?? "";
      if (el.children.length === 0 && /^\d+$/.test(t) && parseInt(t, 10) > 0) return parseInt(t, 10);
    }
    return 0;
  });
  expect(consumed).toBeGreaterThan(0);
});

test("Test 5 — Past days are read-only", async ({ page }) => {
  test.skip(new Date().getDay() === 1, "Monday has no earlier day in the week strip");
  await goToMeals(page);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  await page.getByRole("button", { name: yesterday.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" }) }).click();
  await expect(page.getByText("Yesterday")).toBeVisible();
  await expect(page.getByText("Breakfast")).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(0);
});

test("Test 6 — Chosen lunch persists on reload", async ({ page }) => {
  await goToMeals(page);
  const name = await chooseLunch(page, 0);
  await expect(mealRow(page, "Lunch")).toContainText(/[1-9]\d*$/);
  await page.reload();
  await expect(mealRow(page, "Lunch")).toContainText(name, { timeout: 20000 });
});

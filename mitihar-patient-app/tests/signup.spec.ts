/**
 * A new patient, from registration to deleting the account, on a clean browser.
 * Needs the backend on :8001 with a TEST database and the web app on :8081.
 */
import { test, expect, type Locator, type Page } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] }, actionTimeout: 10_000 });

const email = `e2e-${Date.now()}@example.com`;
const password = "Start1234";
const newPassword = "Changed5678";
// Screens underneath stay in the page, so look only at what is visible.
const see = (l: Locator) => l.filter({ visible: true });
const next = (page: Page) => see(page.getByRole("button", { name: "Continue", exact: true })).click();
const stored = (page: Page) => page.evaluate(() => JSON.stringify(localStorage));

test("register, finish sign-up, edit the profile, change the password, delete the account", async ({ page }) => {
  test.setTimeout(180_000);
  // Expo's development warnings cover the bottom of the page
  await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => {
    document.head.insertAdjacentHTML("beforeend", "<style>#error-toast { display: none !important }</style>");
  }));
  await page.goto("/");
  await see(page.getByRole("link", { name: "Register" })).click({ timeout: 120_000 });

  await see(page.getByLabel("Full name")).fill("Test Person");
  await see(page.getByLabel("Email address")).fill(email);
  await see(page.getByLabel("Password", { exact: true })).fill("onlyletters");
  await see(page.getByRole("checkbox")).click();
  await expect(see(page.getByRole("button", { name: "Create Account" }))).toBeDisabled();
  await see(page.getByLabel("Password", { exact: true })).fill(password);
  await see(page.getByRole("button", { name: "Have a doctor code?" })).click();
  await see(page.getByLabel("Doctor code, optional")).fill("bad-code-123");
  await see(page.getByRole("button", { name: "Create Account" })).click();

  // Step 1: impossible values are refused
  await expect(see(page.getByText("Step 1 of 7"))).toBeVisible();
  await see(page.getByLabel("Birth day")).selectOption("31");
  await see(page.getByLabel("Birth month")).selectOption("2");
  await see(page.getByLabel("Birth year")).selectOption("1990");
  await expect(see(page.getByText("This date doesn't exist"))).toBeVisible();
  await see(page.getByLabel("Birth day")).selectOption("28");
  await see(page.getByRole("radio", { name: "Female" })).click();
  await see(page.getByLabel("Height in centimetres")).fill("16");
  await expect(see(page.getByText("Enter a height from 100 to 250 cm"))).toBeVisible();
  await see(page.getByLabel("Height in centimetres")).fill("160");
  await see(page.getByLabel("Current weight in kilograms")).fill("70,5");
  await next(page);
  await expect(see(page.getByText("Step 2 of 7"))).toBeVisible();

  // Closing the app here must bring the patient back to sign-up, not to Home
  await page.goto("/");
  await expect(see(page.getByText("Step 1 of 7"))).toBeVisible({ timeout: 30_000 });
  await expect(see(page.getByLabel("Height in centimetres"))).toHaveValue("160");
  await next(page);
  await next(page);

  await see(page.getByRole("checkbox", { name: "Weight Loss" })).click();
  await see(page.getByRole("button", { name: "Skip" })).click(); // keeps what was ticked
  await see(page.getByRole("checkbox", { name: "Hypertension" })).click();
  await next(page);
  await expect(see(page.getByRole("button", { name: "Continue", exact: true })).last()).toBeDisabled(); // allergies need an answer
  await see(page.getByRole("checkbox", { name: "Dairy / Lactose" })).click();
  await see(page.getByLabel("Other allergies, separated by commas")).fill("Mustard");
  await next(page);
  await see(page.getByText("Vegetarian only")).click();
  await next(page);
  await see(page.getByRole("checkbox", { name: /agree/ })).click();
  await see(page.getByRole("button", { name: /Accept/ })).click();

  await expect(see(page.getByText("Your profile is ready"))).toBeVisible({ timeout: 30_000 });
  await expect(see(page.getByText("To lose weight at a moderate pace"))).toBeVisible();
  await see(page.getByRole("button", { name: "Go to Home" })).click();
  await expect(see(page.getByText("Start with a doctor"))).toBeVisible({ timeout: 30_000 });

  // The code that failed is still there to try again
  await page.goto("/doctor/activate");
  await expect(see(page.getByLabel("Code from your doctor"))).toHaveValue("BADCODE123", { timeout: 15_000 });

  await page.goto("/profile");
  await expect(see(page.getByText("Allergies: Dairy / Lactose, Mustard"))).toBeVisible({ timeout: 30_000 });
  await see(page.getByRole("button", { name: /Allergies and conditions/ })).click();
  await see(page.getByRole("checkbox", { name: "Peanuts" })).click();
  await see(page.getByRole("button", { name: "Save changes" })).click();
  // The server makes the new plan first, which takes several seconds
  await expect(see(page.getByText("Allergies: Dairy / Lactose, Peanuts, Mustard"))).toBeVisible({ timeout: 25_000 });

  await see(page.getByRole("button", { name: "Edit profile" })).click();
  await see(page.getByLabel("Height in centimetres")).fill("165");
  await see(page.getByLabel("Goal weight in kilograms")).fill("62");
  await see(page.getByLabel("Phone")).fill("+91 98765 43210");
  await see(page.getByRole("button", { name: "Save changes" })).click();
  await expect(see(page.getByText("62 kg"))).toBeVisible();

  await see(page.getByRole("button", { name: "Account and security" })).click();
  await see(page.getByRole("button", { name: "Change password" })).click();
  await see(page.getByLabel("Current password")).fill("wrong");
  await see(page.getByLabel("New password")).fill(newPassword);
  await see(page.getByRole("button", { name: "Change password" })).last().click();
  await expect(see(page.getByText("Current password is incorrect"))).toBeVisible();
  await see(page.getByLabel("Current password")).fill(password);
  await see(page.getByRole("button", { name: "Change password" })).last().click();
  await expect(see(page.getByText("Password changed"))).toBeVisible();

  // Logging out leaves nothing about this patient on the phone
  page.once("dialog", (d) => d.accept());
  await page.goto("/profile");
  await see(page.getByRole("button", { name: "Log out" })).click({ timeout: 30_000 });
  await expect(see(page.getByRole("button", { name: "Sign In" }))).toBeVisible();
  expect(await stored(page)).not.toMatch(/token|BADCODE|Mustard|Hypertension/);

  await see(page.getByLabel("Email")).fill(email);
  await see(page.getByLabel("Password", { exact: true })).fill(password);
  await see(page.getByRole("button", { name: "Sign In" })).click();
  await expect(see(page.getByText("Invalid email or password"))).toBeVisible();
  await see(page.getByLabel("Password", { exact: true })).fill(newPassword);
  await see(page.getByRole("button", { name: "Sign In" })).click();
  await expect(see(page.getByText("Start with a doctor"))).toBeVisible({ timeout: 30_000 });

  // No connection isn't the same as signed out
  await page.route("**/api/v1/**", (route) => route.abort());
  await page.reload();
  await expect(see(page.getByText("Can't reach Mitihar"))).toBeVisible({ timeout: 30_000 });
  await page.unroute("**/api/v1/**");
  await see(page.getByRole("button", { name: "Try again" })).click();
  await expect(see(page.getByText("Start with a doctor"))).toBeVisible({ timeout: 30_000 });

  // Clean up through the API: React Native's confirmation dialog doesn't exist on the web
  const token = await page.evaluate(() => localStorage.getItem("mitihar_access_token"));
  const gone = await page.request.delete("http://localhost:8001/api/v1/users/me", {
    headers: { Authorization: `Bearer ${token}` }, data: { password: newPassword },
  });
  expect(gone.status()).toBe(200);
});

// Run with: pnpm test:unit
import assert from "node:assert/strict";
import { test } from "node:test";
import { birthDateError, HEIGHT, inRange, isoDate, toNumber } from "./body.ts";
import { joinAllergies, splitAllergies } from "./healthChoices.ts";

const today = new Date(2026, 11, 28);

test("birth dates", () => {
  assert.equal(birthDateError("29", "2", "2000", today), undefined);
  assert.ok(birthDateError("31", "2", "1990", today));
  assert.ok(birthDateError("29", "2", "2001", today));
  assert.equal(birthDateError("28", "12", "2008", today), undefined); // 18 today
  assert.ok(birthDateError("29", "12", "2008", today));               // 18 tomorrow
  assert.equal(birthDateError("1", "1", "1930", today), undefined);
  assert.ok(birthDateError("1", "1", "1900", today));
  assert.equal(isoDate("5", "3", "1990"), "1990-03-05");
});

test("numbers", () => {
  assert.equal(toNumber("72,5"), 72.5);
  assert.ok(inRange("100", HEIGHT) && inRange("250", HEIGHT));
  assert.ok(!inRange("99.9", HEIGHT) && !inRange("", HEIGHT) && !inRange("abc", HEIGHT));
});

test("allergies keep both the ticked and the typed ones", () => {
  assert.deepEqual(splitAllergies(["Eggs", "Mustard", "Sesame"]), { picked: ["Eggs"], other: "Mustard, Sesame" });
  assert.deepEqual(joinAllergies(["Eggs"], " Mustard , Sesame"), ["Eggs", "Mustard", "Sesame"]);
  assert.deepEqual(joinAllergies(["None"], "Mustard"), ["Mustard"]);
  assert.deepEqual(joinAllergies(["None"], " "), ["None"]);
});

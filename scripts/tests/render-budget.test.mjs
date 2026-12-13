// Unit checks for the render-resolution governor (lib/render-budget.ts).
// Run: node --test scripts/tests/
import { test } from "node:test";
import assert from "node:assert/strict";

const rb = await import(new URL("../../lib/render-budget.ts", import.meta.url).href);
const feed = (gov, dt, n) => { let v = null; for (let i = 0; i < n; i += 1) v = gov.sample(dt) ?? v; return v; };
const desktop = () => rb.createResolutionGovernor({ budgetPx: 1_100_000, maxBudgetPx: 2_700_000, maxRatio: 1.5, minRatio: 0.6, windowFrames: 40 });

test("ratio is capped by total pixels, not just devicePixelRatio", () => {
  const r = rb.ratioForBudget(1512, 982, 2, 1_100_000, 1.5, 0.6); // MacBook-size window on a 2x screen
  assert.ok(Math.abs(1512 * 982 * r * r - 1_100_000) < 2_000, `pixels ${1512 * 982 * r * r}`);
  assert.equal(rb.ratioForBudget(390, 844, 3, 550_000, 1.25, 0.6), 1.25);  // phone: the ratio cap binds first
  assert.equal(rb.ratioForBudget(3840, 2160, 1, 1_000_000, 1.75, 0.6), 0.6); // huge window: the floor
  assert.equal(rb.ratioForBudget(800, 600, 1, 1_000_000, 1.75, 0.6), 1);    // never above the device ratio
});

test("default window climbs from the start budget to the ceiling in about 2.5 s at 60 fps", () => {
  const gov = rb.createResolutionGovernor({ budgetPx: 1_100_000, maxBudgetPx: 2_700_000, maxRatio: 1.5, minRatio: 0.6 });
  let frames = 0;
  while (gov.stepUp && frames < 600) { frames += 1; if (gov.sample(1 / 60) === "up") gov.stepUp(); if (gov.budget() > 2_600_000) break; }
  assert.ok(frames <= 160, `took ${frames} frames`);
});

test("starts inside the budget, steps up while frames are fast, stops at the ceiling", () => {
  const gov = desktop();
  assert.equal(gov.budget(), 1_100_000);
  assert.equal(feed(gov, 1 / 60, 40), null); // first window is warm-up
  let steps = 0;
  for (let i = 0; i < 20; i += 1) { if (feed(gov, 1 / 60, 40) === "up" && gov.stepUp()) steps += 1; }
  assert.equal(steps, 4);
  assert.ok(gov.budget() <= 2_700_000 && gov.budget() > 2_600_000, `budget ${gov.budget()}`);
  assert.equal(gov.stepUp(), false);
});

test("slow frames step down, and it never climbs back past that level (no oscillation)", () => {
  const gov = desktop();
  feed(gov, 1 / 60, 40);
  assert.equal(feed(gov, 1 / 60, 40), "up"); gov.stepUp(); gov.stepUp();
  assert.equal(feed(gov, 1 / 25, 40), "down"); assert.ok(gov.stepDown()); // measured right after a step up
  const after = gov.budget();
  feed(gov, 1 / 60, 40); // warm-up window after a step down
  assert.equal(feed(gov, 1 / 60, 40), null);
  assert.equal(gov.budget(), after);
});

test("ignores pauses (tab switches) instead of reading them as slow frames", () => {
  const gov = desktop();
  for (let i = 0; i < 200; i += 1) assert.equal(gov.sample(2), null);
});

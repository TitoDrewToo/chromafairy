// Unit checks for the Flow Gallery tap/drag classification (components/flow-gallery/gesture.ts).
// Run: node --test scripts/tests/   (Node >= 22.18 strips the TypeScript types)
import { test } from "node:test";
import assert from "node:assert/strict";

const g = await import(new URL("../../components/flow-gallery/gesture.ts", import.meta.url).href);
const tap = (o) => g.classifyRelease({ pointerType: "touch", dragged: false, distance: 0, durationMs: 120, cancelled: false, ...o });

test("touch finger wobble under the slop is still a tap", () => {
  assert.equal(tap({ distance: 10, durationMs: 200 }), "tap");
  assert.equal(tap({ distance: 13.9, durationMs: 400 }), "tap");
});

test("touch: larger slop while the finger settles", () => {
  assert.equal(g.isDragStart("touch", 20, 60), false);  // 20 px in the first 160 ms: settling
  assert.equal(g.isDragStart("touch", 20, 300), true);  // same movement later: a drag
  assert.equal(g.isDragStart("touch", 23, 60), true);   // beyond the settle slop: a drag at once
});

test("mouse keeps the tight 7 px slop", () => {
  assert.equal(g.isDragStart("mouse", 7, 50), false);
  assert.equal(g.isDragStart("mouse", 8, 50), true);
  assert.equal(g.classifyRelease({ pointerType: "mouse", dragged: false, distance: 9, durationMs: 100, cancelled: false }), "none");
});

test("pointercancel is never a tap", () => {
  assert.equal(tap({ cancelled: true }), "none");
  assert.equal(tap({ cancelled: true, distance: 0, durationMs: 50 }), "none");
});

test("a drag stays a drag, cancelled or not", () => {
  assert.equal(tap({ dragged: true, distance: 80 }), "drag");
  assert.equal(tap({ dragged: true, cancelled: true }), "drag");
});

test("a long resting press is not a tap", () => {
  assert.equal(tap({ durationMs: 850 }), "tap");
  assert.equal(tap({ durationMs: 1000 }), "none");
});

test("unknown pointer types behave like touch", () => {
  assert.equal(g.dragSlop("", 500), g.TAP_SLOP.touch);
  assert.equal(g.dragSlop("pen", 0), g.TAP_SLOP.pen);
});

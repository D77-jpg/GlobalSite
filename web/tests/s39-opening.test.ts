import assert from "node:assert/strict";
import test from "node:test";
import { openingSteps } from "../src/canvas/opening.ts";

test("opening ribbon starts on intake with everything else locked", () => {
  const steps = openingSteps({ products: 0, pages: 0 });
  assert.deepEqual(steps, [
    { key: "intake", state: "active" },
    { key: "plan", state: "locked" },
    { key: "launch", state: "locked" },
  ]);
});

test("first product completes intake and activates the plan step", () => {
  const steps = openingSteps({ products: 3, pages: 0 });
  assert.deepEqual(steps, [
    { key: "intake", state: "done" },
    { key: "plan", state: "active" },
    { key: "launch", state: "locked" },
  ]);
});

test("pages complete the plan step and arm the launch step", () => {
  const steps = openingSteps({ products: 3, pages: 14 });
  assert.deepEqual(steps, [
    { key: "intake", state: "done" },
    { key: "plan", state: "done" },
    { key: "launch", state: "active" },
  ]);
});

test("ribbon states are exact implications of the counters", () => {
  for (const products of [0, 1, 7]) {
    for (const pages of [0, 1, 14]) {
      const [intake, plan, launch] = openingSteps({ products, pages });
      assert.equal(launch.state === "active", plan.state === "done");
      assert.equal(
        plan.state === "active",
        intake.state === "done" && pages === 0,
      );
      assert.equal(intake.state === "done", products > 0);
    }
  }
});

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { validateEvaluatorActors } = require("../src/validators/eval-actor.validator");

test("evaluator actor request accepts bounded valid counts and coordinates", () => {
  const result = validateEvaluatorActors({
    riders: 2,
    restaurants: 1,
    customers: 1,
    near: { lat: 22.5726, lng: 88.3639 },
    rider_capacity: 2
  });

  assert.deepEqual(result, {
    success: true,
    data: {
      riders: 2,
      restaurants: 1,
      customers: 1,
      near: { lat: 22.5726, lng: 88.3639 },
      rider_capacity: 2
    }
  });
});

test("evaluator rider capacity accepts three decimal places", () => {
  const result = validateEvaluatorActors({
    riders: 1,
    restaurants: 0,
    customers: 0,
    near: { lat: 0, lng: 0 },
    rider_capacity: 1.001
  });
  assert.equal(result.success, true);
});

test("evaluator actor request rejects unreasonable counts and invalid rider inputs", () => {
  for (const body of [
    { riders: 11, restaurants: 0, customers: 0, near: { lat: 0, lng: 0 }, rider_capacity: 2 },
    { riders: 10, restaurants: 10, customers: 1, near: { lat: 0, lng: 0 }, rider_capacity: 2 },
    { riders: 1, restaurants: 0, customers: 0, near: { lat: 91, lng: 0 }, rider_capacity: 2 },
    { riders: 1, restaurants: 0, customers: 0, near: { lat: 0, lng: 0 }, rider_capacity: 0 },
    { riders: 1, restaurants: 0, customers: 0, near: { lat: 0, lng: 0 }, rider_capacity: 1.0001 },
    { riders: 0, restaurants: 0, customers: 0 }
  ]) {
    const result = validateEvaluatorActors(body);
    assert.equal(result.success, false);
  }
});

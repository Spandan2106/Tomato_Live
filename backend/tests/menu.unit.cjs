const { test } = require("node:test");
const assert = require("node:assert/strict");
const { validateCreateOrder } = require("../src/validators/order.validator");

const id = "12345678-1234-1234-1234-123456789abc";
const input = items => ({ deliveryLatitude: 0, deliveryLongitude: 0, items });

test("order validation uses only menu IDs and quantities", () => {
  const result = validateCreateOrder(input([{ menuItemId: id, quantity: 2, price: 1, capacityUnits: 0 }]));
  assert.deepEqual(result, { success: true, data: {
    deliveryLatitude: 0, deliveryLongitude: 0, items: [{ menuItemId: id, quantity: 2 }]
  } });
});

test("rejects invalid quantities, IDs and duplicate menu items", () => {
  for (const quantity of [0, -1, 1.5, 101, "2", null]) {
    assert.equal(validateCreateOrder(input([{ menuItemId: id, quantity }])).success, false);
  }
  assert.equal(validateCreateOrder(input([{ menuItemId: "invalid", quantity: 1 }])).success, false);
  assert.equal(validateCreateOrder(input([
    { menuItemId: id, quantity: 1 }, { menuItemId: id.toUpperCase(), quantity: 1 }
  ])).success, false);
});

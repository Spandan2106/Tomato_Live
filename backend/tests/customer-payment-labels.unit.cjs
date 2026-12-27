const { test } = require("node:test");
const assert = require("node:assert/strict");
const { formatOrderPaymentLabel } = require("../../src/utils/format.ts");

test("customer payment labels reflect COD payment status", () => {
  assert.equal(
    formatOrderPaymentLabel(false, "PENDING"),
    "Cash on Delivery \u2014 Pending"
  );
  assert.equal(
    formatOrderPaymentLabel(false, "PAID"),
    "Cash on Delivery \u2014 Paid"
  );
});

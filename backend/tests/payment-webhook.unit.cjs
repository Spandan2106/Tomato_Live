const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const {
  computeWebhookSignature,
  parseSignatureHeader,
  verifyPaymentWebhookSignature
} = require("../src/utils/payment-webhook-signature");
const {
  parseRawJsonBody,
  validatePaymentWebhookPayload
} = require("../src/validators/payment-webhook.validator");

const TEST_SECRET = "test_webhook_secret_not_for_production";
const ORDER_ID = "12345678-1234-4234-8234-123456789abc";

test("verifies valid HMAC-SHA256 signature over exact raw request bytes", () => {
  const now = 1_700_000_000;
  // Intentionally non-canonical spacing and key order.
  const rawBody = Buffer.from(
    `{\n  "data": { "amount": 159,  "order_id": "${ORDER_ID}" },\n  "type": "payment.succeeded",\n  "id": "evt_raw_1"\n}`,
    "utf8"
  );
  const sig = computeWebhookSignature(now, rawBody, TEST_SECRET);
  const header = `t=${now},v1=${sig}`;

  const result = verifyPaymentWebhookSignature({
    header,
    rawBody,
    secret: TEST_SECRET,
    nowSeconds: now + 30,
    toleranceSeconds: 300
  });
  assert.deepEqual(result, { valid: true, timestamp: now });

  // Signing JSON.stringify(parsed) must NOT validate against the original raw bytes.
  const reserialized = Buffer.from(JSON.stringify(JSON.parse(rawBody.toString("utf8"))));
  const wrongSig = computeWebhookSignature(now, reserialized, TEST_SECRET);
  const mismatch = verifyPaymentWebhookSignature({
    header: `t=${now},v1=${wrongSig}`,
    rawBody,
    secret: TEST_SECRET,
    nowSeconds: now,
    toleranceSeconds: 300
  });
  assert.equal(mismatch.valid, false);
  assert.equal(mismatch.reason, "INVALID_SIGNATURE");
});

test("rejects invalid signatures, wrong secrets, and malformed headers", () => {
  const now = 1_700_000_000;
  const rawBody = Buffer.from(JSON.stringify({ id: "evt_1" }), "utf8");
  const validSig = computeWebhookSignature(now, rawBody, TEST_SECRET);

  const wrongSecret = verifyPaymentWebhookSignature({
    header: `t=${now},v1=${validSig}`,
    rawBody,
    secret: "different_secret",
    nowSeconds: now
  });
  assert.equal(wrongSecret.valid, false);
  assert.equal(wrongSecret.reason, "INVALID_SIGNATURE");

  const tamperedBody = verifyPaymentWebhookSignature({
    header: `t=${now},v1=${validSig}`,
    rawBody: Buffer.from(JSON.stringify({ id: "evt_2" }), "utf8"),
    secret: TEST_SECRET,
    nowSeconds: now
  });
  assert.equal(tamperedBody.valid, false);
  assert.equal(tamperedBody.reason, "INVALID_SIGNATURE");

  const missingHeader = verifyPaymentWebhookSignature({
    header: undefined,
    rawBody,
    secret: TEST_SECRET,
    nowSeconds: now
  });
  assert.equal(missingHeader.valid, false);
  assert.equal(missingHeader.reason, "MISSING_SIGNATURE");

  for (const badHeader of [
    "",
    "invalid",
    `t=${now}`,
    `v1=${validSig}`,
    `t=${now},v1=not-hex`,
    `t=${now},v1=abcd`,
    `t=notanumber,v1=${validSig}`,
    `t=-5,v1=${validSig}`,
    `t=${now},t=${now},v1=${validSig}`,
    `t=${now},v1=`
  ]) {
    assert.equal(parseSignatureHeader(badHeader), null, `expected null for: ${badHeader}`);
    const res = verifyPaymentWebhookSignature({
      header: badHeader,
      rawBody,
      secret: TEST_SECRET,
      nowSeconds: now
    });
    assert.equal(res.valid, false);
  }
});

test("rejects stale and far-future timestamps outside replay tolerance", () => {
  const now = 1_700_000_000;
  const rawBody = Buffer.from("{}", "utf8");

  const staleTs = now - 301;
  const staleSig = computeWebhookSignature(staleTs, rawBody, TEST_SECRET);
  const staleResult = verifyPaymentWebhookSignature({
    header: `t=${staleTs},v1=${staleSig}`,
    rawBody,
    secret: TEST_SECRET,
    nowSeconds: now,
    toleranceSeconds: 300
  });
  assert.equal(staleResult.valid, false);
  assert.equal(staleResult.reason, "STALE_TIMESTAMP");

  const futureTs = now + 301;
  const futureSig = computeWebhookSignature(futureTs, rawBody, TEST_SECRET);
  const futureResult = verifyPaymentWebhookSignature({
    header: `t=${futureTs},v1=${futureSig}`,
    rawBody,
    secret: TEST_SECRET,
    nowSeconds: now,
    toleranceSeconds: 300
  });
  assert.equal(futureResult.valid, false);
  assert.equal(futureResult.reason, "STALE_TIMESTAMP");

  const boundaryTs = now - 300;
  const boundarySig = computeWebhookSignature(boundaryTs, rawBody, TEST_SECRET);
  const boundaryResult = verifyPaymentWebhookSignature({
    header: `t=${boundaryTs},v1=${boundarySig}`,
    rawBody,
    secret: TEST_SECRET,
    nowSeconds: now,
    toleranceSeconds: 300
  });
  assert.equal(boundaryResult.valid, true);
});

test("supports multiple v1 signatures in header for secret rotation", () => {
  const now = 1_700_000_000;
  const rawBody = Buffer.from('{"id":"evt_rot"}', "utf8");
  const oldSig = computeWebhookSignature(now, rawBody, "old_secret");
  const newSig = computeWebhookSignature(now, rawBody, TEST_SECRET);

  const result = verifyPaymentWebhookSignature({
    header: `t=${now},v1=${oldSig},v1=${newSig}`,
    rawBody,
    secret: TEST_SECRET,
    nowSeconds: now
  });
  assert.equal(result.valid, true);
});

test("validates raw JSON and payment webhook payload structure", () => {
  assert.equal(parseRawJsonBody(Buffer.from("", "utf8")).success, false);
  assert.equal(parseRawJsonBody(Buffer.from("{bad json", "utf8")).success, false);
  assert.equal(parseRawJsonBody({ id: "already-parsed" }).success, false);

  const valid = validatePaymentWebhookPayload({
    id: "evt_" + randomUUID(),
    type: "payment.succeeded",
    data: { order_id: ORDER_ID.toUpperCase(), amount: 159 }
  });
  assert.equal(valid.success, true);
  assert.equal(valid.data.orderId, ORDER_ID.toLowerCase());
  assert.equal(valid.data.amount, 159);
  assert.equal(valid.data.normalizedAmount, "159.00");

  const validDecimal = validatePaymentWebhookPayload({
    id: "evt_dec",
    type: "payment.failed",
    data: { order_id: ORDER_ID, amount: 99.5 }
  });
  assert.equal(validDecimal.success, true);
  assert.equal(validDecimal.data.normalizedAmount, "99.50");

  for (const invalidPayload of [
    null,
    [],
    {},
    { id: "   ", type: "payment.succeeded", data: { order_id: ORDER_ID, amount: 159 } },
    { id: "a".repeat(256), type: "payment.succeeded", data: { order_id: ORDER_ID, amount: 159 } },
    { id: "evt_1", type: "payment.refunded", data: { order_id: ORDER_ID, amount: 159 } },
    { id: "evt_1", type: "payment.succeeded", data: null },
    { id: "evt_1", type: "payment.succeeded", data: { order_id: "not-a-uuid", amount: 159 } },
    { id: "evt_1", type: "payment.succeeded", data: { order_id: ORDER_ID, amount: 0 } },
    { id: "evt_1", type: "payment.succeeded", data: { order_id: ORDER_ID, amount: -10 } },
    { id: "evt_1", type: "payment.succeeded", data: { order_id: ORDER_ID, amount: "159" } },
    { id: "evt_1", type: "payment.succeeded", data: { order_id: ORDER_ID, amount: 159.001 } },
    { id: "evt_1", type: "payment.succeeded", data: { order_id: ORDER_ID, amount: 1.005 } }
  ]) {
    assert.equal(validatePaymentWebhookPayload(invalidPayload).success, false);
  }
});

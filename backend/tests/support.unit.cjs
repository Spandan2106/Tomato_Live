const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  validateSupportAskBody,
  MAX_SUPPORT_QUESTION_LENGTH
} = require("../src/validators/support.validator");
const {
  classifyOrderDelay,
  getDelayThresholds,
  getUnavailableFields
} = require("../src/services/support/delay-classifier");
const {
  DEFAULT_GEMINI_MODEL,
  SupportAiError,
  buildGroundedPrompt,
  generateSupportAnswer
} = require("../src/services/support/support-ai.service");
const {
  createAskSupportController
} = require("../src/controllers/support/support.controller");

const SAMPLE_ORDER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ORDER_ID = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-12-26T12:00:00.000Z");

const makeBaseFacts = (overrides = {}) => ({
  evaluatedAt: NOW.toISOString(),
  order: {
    id: SAMPLE_ORDER_ID,
    status: "ASSIGNED",
    paymentStatus: "PAID",
    paymentRequired: true,
    paidAt: "2026-12-26T11:45:00.000Z",
    totalAmount: 159,
    createdAt: "2026-12-26T11:44:00.000Z",
    updatedAt: "2026-12-26T11:50:00.000Z",
    deliveryLatitude: 22.5726,
    deliveryLongitude: 88.3639,
    items: [{ name: "Chilli Paneer", quantity: 1, unitPrice: 159, lineTotal: 159 }],
    ...(overrides.order ?? {})
  },
  assignment:
    overrides.assignment === undefined
      ? {
          id: "33333333-3333-4333-8333-333333333333",
          status: "ACTIVE",
          assignedAt: "2026-12-26T11:50:00.000Z",
          endedAt: null,
          riderId: "44444444-4444-4444-8444-444444444444",
          riderName: "Asha",
          riderAvailabilityStatus: "AVAILABLE",
          riderLocationFreshness: "FRESH",
          lastLocationAt: "2026-12-26T11:59:40.000Z",
          locationAgeSeconds: 20
        }
      : overrides.assignment,
  tracking: {
    orderId: SAMPLE_ORDER_ID,
    status: overrides.order?.status ?? "ASSIGNED",
    assignedRider: {
      id: "44444444-4444-4444-8444-444444444444",
      name: "Asha",
      availabilityStatus: "AVAILABLE",
      location: {
        latitude: 22.58,
        longitude: 88.37,
        recordedAt: "2026-12-26T11:59:40.000Z"
      }
    },
    etaMinutes: 4,
    etaMethod: "straight_line_approximate",
    averageSpeedKmh: 25,
    ...(overrides.tracking ?? {})
  },
  dispatch: {
    totalAttempts: 1,
    latestAttemptStatus: "ASSIGNED",
    latestAttemptReason: "internal-debug-detail-should-not-leak",
    latestAttemptAt: "2026-12-26T11:46:00.000Z",
    pendingOffers: 0,
    expiredOffers: 0,
    declinedOffers: 0,
    acceptedOffers: 1,
    outboxStatus: "PUBLISHED",
    outboxAttempts: 1,
    outboxHasError: false,
    ...(overrides.dispatch ?? {})
  }
});

test("validateSupportAskBody accepts valid camelCase, snake_case, and omitted orderId", () => {
  const withCamel = validateSupportAskBody({
    orderId: SAMPLE_ORDER_ID.toUpperCase(),
    question: "  Where is my order?  "
  });
  assert.deepEqual(withCamel, {
    ok: true,
    data: { orderId: SAMPLE_ORDER_ID, question: "Where is my order?" }
  });

  const withSnake = validateSupportAskBody({
    order_id: SAMPLE_ORDER_ID,
    question: "What is the estimated delivery time?"
  });
  assert.deepEqual(withSnake, {
    ok: true,
    data: {
      orderId: SAMPLE_ORDER_ID,
      question: "What is the estimated delivery time?"
    }
  });

  const withoutOrder = validateSupportAskBody({
    question: "Why is my order late?"
  });
  assert.deepEqual(withoutOrder, {
    ok: true,
    data: { question: "Why is my order late?" }
  });
});

test("validateSupportAskBody rejects invalid payloads", () => {
  assert.equal(validateSupportAskBody(null).ok, false);
  assert.equal(validateSupportAskBody([]).ok, false);
  assert.equal(validateSupportAskBody({}).ok, false);
  assert.equal(validateSupportAskBody({ question: "   " }).ok, false);
  assert.equal(
    validateSupportAskBody({
      question: "a".repeat(MAX_SUPPORT_QUESTION_LENGTH + 1)
    }).ok,
    false
  );
  assert.equal(
    validateSupportAskBody({ orderId: "not-a-uuid", question: "Where is it?" }).ok,
    false
  );
  assert.equal(
    validateSupportAskBody({
      orderId: SAMPLE_ORDER_ID,
      order_id: OTHER_ORDER_ID,
      question: "Where is it?"
    }).ok,
    false
  );
});

test("classifyOrderDelay covers payment, dispatch, location, wait, and terminal states", () => {
  const thresholds = getDelayThresholds({
    PICKUP_DELAY_THRESHOLD_MINUTES: "15",
    DELIVERY_DELAY_THRESHOLD_MINUTES: "30"
  });

  // Payment pending
  assert.equal(
    classifyOrderDelay(
      makeBaseFacts({
        order: { status: "CREATED", paymentStatus: "PENDING", paymentRequired: true, paidAt: null },
        assignment: null,
        tracking: { assignedRider: null, etaMinutes: null },
        dispatch: { totalAttempts: 0, latestAttemptStatus: null, outboxStatus: null }
      }),
      NOW,
      thresholds
    ).code,
    "PAYMENT_PENDING"
  );

  // Payment failed
  assert.equal(
    classifyOrderDelay(
      makeBaseFacts({
        order: { status: "CREATED", paymentStatus: "FAILED", paymentRequired: true, paidAt: null },
        assignment: null,
        tracking: { assignedRider: null, etaMinutes: null }
      }),
      NOW,
      thresholds
    ).code,
    "PAYMENT_FAILED"
  );

  // Dispatch failure
  assert.equal(
    classifyOrderDelay(
      makeBaseFacts({
        order: { status: "READY_FOR_DISPATCH" },
        assignment: null,
        tracking: { assignedRider: null, etaMinutes: null },
        dispatch: { latestAttemptStatus: "FAILED", outboxHasError: true, outboxAttempts: 3 }
      }),
      NOW,
      thresholds
    ).code,
    "DISPATCH_FAILURE"
  );

  // Awaiting rider acceptance
  assert.equal(
    classifyOrderDelay(
      makeBaseFacts({
        order: { status: "READY_FOR_DISPATCH" },
        assignment: null,
        tracking: { assignedRider: null, etaMinutes: null },
        dispatch: { latestAttemptStatus: "ASSIGNED", pendingOffers: 2 }
      }),
      NOW,
      thresholds
    ).code,
    "AWAITING_RIDER_ACCEPTANCE"
  );

  // Offer expired redispatching
  assert.equal(
    classifyOrderDelay(
      makeBaseFacts({
        order: { status: "READY_FOR_DISPATCH" },
        assignment: null,
        tracking: { assignedRider: null, etaMinutes: null },
        dispatch: { latestAttemptStatus: "NO_RIDER", pendingOffers: 0, expiredOffers: 1 }
      }),
      NOW,
      thresholds
    ).code,
    "OFFER_EXPIRED_REDISPATCHING"
  );

  // No eligible rider
  assert.equal(
    classifyOrderDelay(
      makeBaseFacts({
        order: { status: "READY_FOR_DISPATCH" },
        assignment: null,
        tracking: { assignedRider: null, etaMinutes: null },
        dispatch: { latestAttemptStatus: "NO_RIDER", pendingOffers: 0, expiredOffers: 0 }
      }),
      NOW,
      thresholds
    ).code,
    "NO_ELIGIBLE_RIDER"
  );

  // Dispatch pending
  assert.equal(
    classifyOrderDelay(
      makeBaseFacts({
        order: { status: "READY_FOR_DISPATCH" },
        assignment: null,
        tracking: { assignedRider: null, etaMinutes: null },
        dispatch: { latestAttemptStatus: null, totalAttempts: 0, pendingOffers: 0, expiredOffers: 0 }
      }),
      NOW,
      thresholds
    ).code,
    "DISPATCH_PENDING"
  );

  // Rider location missing
  assert.equal(
    classifyOrderDelay(
      makeBaseFacts({
        assignment: {
          ...makeBaseFacts().assignment,
          riderLocationFreshness: "MISSING",
          lastLocationAt: null,
          locationAgeSeconds: null
        },
        tracking: {
          ...makeBaseFacts().tracking,
          assignedRider: {
            ...makeBaseFacts().tracking.assignedRider,
            location: null
          },
          etaMinutes: null
        }
      }),
      NOW,
      thresholds
    ).code,
    "RIDER_LOCATION_UNAVAILABLE"
  );

  // Rider location stale
  assert.equal(
    classifyOrderDelay(
      makeBaseFacts({
        assignment: {
          ...makeBaseFacts().assignment,
          riderLocationFreshness: "STALE",
          locationAgeSeconds: 180
        },
        tracking: {
          ...makeBaseFacts().tracking,
          assignedRider: {
            ...makeBaseFacts().tracking.assignedRider,
            location: null
          },
          etaMinutes: null
        }
      }),
      NOW,
      thresholds
    ).code,
    "RIDER_LOCATION_STALE"
  );

  // Extended pickup wait
  assert.equal(
    classifyOrderDelay(
      makeBaseFacts({
        order: { status: "ASSIGNED" },
        assignment: {
          ...makeBaseFacts().assignment,
          assignedAt: "2026-12-26T11:40:00.000Z"
        }
      }),
      NOW,
      thresholds
    ).code,
    "EXTENDED_PICKUP_WAIT"
  );

  // Extended delivery wait
  assert.equal(
    classifyOrderDelay(
      makeBaseFacts({
        order: { status: "PICKED_UP" },
        assignment: {
          ...makeBaseFacts().assignment,
          assignedAt: "2026-12-26T11:20:00.000Z"
        }
      }),
      NOW,
      thresholds
    ).code,
    "EXTENDED_DELIVERY_WAIT"
  );

  // Active on-track
  const onTrack = classifyOrderDelay(makeBaseFacts(), NOW, thresholds);
  assert.equal(onTrack.code, "NONE");
  assert.equal(onTrack.isDelayed, false);

  // Terminal states
  assert.equal(
    classifyOrderDelay(makeBaseFacts({ order: { status: "CANCELLED" } }), NOW, thresholds).code,
    "ORDER_CANCELLED"
  );
  assert.equal(
    classifyOrderDelay(makeBaseFacts({ order: { status: "DELIVERED" } }), NOW, thresholds).code,
    "NONE"
  );
});

test("getUnavailableFields reports missing location, ETA, and unrecorded timestamps", () => {
  const unassigned = makeBaseFacts({
    order: { status: "READY_FOR_DISPATCH", paidAt: null, totalAmount: null },
    assignment: null,
    tracking: { assignedRider: null, etaMinutes: null }
  });
  const fields = getUnavailableFields(unassigned);
  assert.ok(fields.includes("order.totalAmount"));
  assert.ok(fields.includes("order.paidAt"));
  assert.ok(fields.includes("assignedRider"));
  assert.ok(fields.includes("riderLocation"));
  assert.ok(fields.includes("etaMinutes"));
  assert.ok(fields.includes("promisedDeliveryTime"));

  const pickedUp = makeBaseFacts({ order: { status: "PICKED_UP" } });
  assert.ok(getUnavailableFields(pickedUp).includes("pickedUpAt"));
});

test("buildGroundedPrompt includes verified facts and omits internal debug fields", () => {
  const base = makeBaseFacts();
  const fullFacts = {
    ...base,
    delay: classifyOrderDelay(base, NOW),
    unavailableFields: getUnavailableFields(base)
  };
  const prompt = buildGroundedPrompt("Where is my order?", fullFacts);
  assert.ok(prompt.includes(SAMPLE_ORDER_ID));
  assert.ok(prompt.includes("Asha"));
  assert.ok(prompt.includes("straight_line_approximate"));
  assert.ok(!prompt.includes("internal-debug-detail-should-not-leak"));
  assert.ok(!prompt.includes("email"));
});

test("generateSupportAnswer uses Interactions API with store:false and fails cleanly", async () => {
  const base = makeBaseFacts();
  const facts = {
    ...base,
    delay: classifyOrderDelay(base, NOW),
    unavailableFields: getUnavailableFields(base)
  };

  let capturedParams = null;
  const result = await generateSupportAnswer("Where is my order?", facts, {
    client: {
      interactions: {
        create: async params => {
          capturedParams = params;
          return { output_text: "  Your order is assigned to Asha with an approximate ETA of 4 minutes.  " };
        }
      }
    }
  });

  assert.equal(result.model, DEFAULT_GEMINI_MODEL);
  assert.equal(
    result.answer,
    "Your order is assigned to Asha with an approximate ETA of 4 minutes."
  );
  assert.equal(capturedParams.store, false);
  assert.equal(capturedParams.model, DEFAULT_GEMINI_MODEL);
  assert.deepEqual(capturedParams.generation_config, { thinking_level: "low" });
  assert.ok(capturedParams.system_instruction.includes("Never invent"));

  // Missing API key fails explicitly with 503 UNCONFIGURED (no fake fallback).
  const previousKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    await assert.rejects(
      generateSupportAnswer("Where is my order?", facts, { apiKey: "" }),
      error =>
        error instanceof SupportAiError &&
        error.code === "UNCONFIGURED" &&
        error.statusCode === 503
    );
  } finally {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
  }

  // Empty output returns 502 EMPTY_RESPONSE.
  await assert.rejects(
    generateSupportAnswer("Where is my order?", facts, {
      client: { interactions: { create: async () => ({ output_text: "   " }) } }
    }),
    error =>
      error instanceof SupportAiError &&
      error.code === "EMPTY_RESPONSE" &&
      error.statusCode === 502
  );

  // Upstream 429 maps to 429 RATE_LIMITED.
  await assert.rejects(
    generateSupportAnswer("Where is my order?", facts, {
      client: {
        interactions: {
          create: async () => {
            const err = new Error("quota");
            err.status = 429;
            throw err;
          }
        }
      }
    }),
    error =>
      error instanceof SupportAiError &&
      error.code === "RATE_LIMITED" &&
      error.statusCode === 429
  );
});

const createMockRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
  return res;
};

test("askSupportController enforces auth, validation, ownership 404, and maps AI errors", async () => {
  const base = makeBaseFacts();
  const facts = {
    ...base,
    delay: classifyOrderDelay(base, NOW),
    unavailableFields: getUnavailableFields(base)
  };

  const controller = createAskSupportController({
    findLatestOrderId: async () => SAMPLE_ORDER_ID,
    loadOrderFacts: async (orderId, customerId) =>
      orderId === SAMPLE_ORDER_ID && customerId === "cust-1" ? facts : null,
    generateAnswer: async () => ({
      answer: "Your order is on the way.",
      model: DEFAULT_GEMINI_MODEL
    })
  });

  // Unauthenticated
  const resUnauth = createMockRes();
  await controller({ body: { question: "Hi" } }, resUnauth);
  assert.equal(resUnauth.statusCode, 401);

  // Invalid body
  const resBad = createMockRes();
  await controller({ user: { id: "cust-1" }, body: { question: "" } }, resBad);
  assert.equal(resBad.statusCode, 400);

  // Non-owned or missing order returns identical 404
  const resOther = createMockRes();
  await controller(
    { user: { id: "cust-2" }, body: { orderId: SAMPLE_ORDER_ID, question: "Where is it?" } },
    resOther
  );
  assert.equal(resOther.statusCode, 404);
  assert.equal(resOther.body.message, "Order not found");

  // Success using latest order fallback
  const resOk = createMockRes();
  await controller(
    { user: { id: "cust-1" }, body: { question: "Where is my order?" } },
    resOk
  );
  assert.equal(resOk.statusCode, 200);
  assert.equal(resOk.body.success, true);
  assert.equal(resOk.body.data.orderId, SAMPLE_ORDER_ID);
  assert.equal(resOk.body.data.answer, "Your order is on the way.");
  assert.equal(resOk.body.data.delayReason.code, "NONE");

  // SupportAiError maps cleanly
  const failingController = createAskSupportController({
    findLatestOrderId: async () => SAMPLE_ORDER_ID,
    loadOrderFacts: async () => facts,
    generateAnswer: async () => {
      throw new SupportAiError("UNCONFIGURED", 503, "AI support service is not configured.");
    }
  });
  const resFail = createMockRes();
  await failingController(
    { user: { id: "cust-1" }, body: { orderId: SAMPLE_ORDER_ID, question: "ETA?" } },
    resFail
  );
  assert.equal(resFail.statusCode, 503);
  assert.equal(resFail.body.success, false);
});

const { test } = require("node:test");
const assert = require("node:assert/strict");

const {
  parseProvisioningAction,
  validateProvisioningRiderCapacity,
  provisioningRoleForAction
} = require("../src/scripts/provisioning-validation");

test("provisioning accepts rider creation and administrator creation actions", () => {
  assert.equal(parseProvisioningAction(" CREATE_RIDER "), "CREATE_RIDER");
  assert.equal(parseProvisioningAction("create_admin"), "CREATE_ADMIN");
  assert.equal(parseProvisioningAction("APPROVE_RIDER"), "APPROVE_RIDER");
  assert.equal(parseProvisioningAction("RESET_RIDER_PASSWORD"), "RESET_RIDER_PASSWORD");
  assert.equal(provisioningRoleForAction("CREATE_RIDER"), "RIDER");
  assert.equal(provisioningRoleForAction("CREATE_ADMIN"), "ADMIN");
  assert.equal(provisioningRoleForAction("APPROVE_RIDER"), null);
  assert.equal(provisioningRoleForAction("RESET_RIDER_PASSWORD"), null);
});

test("rider provisioning rejects invalid or out-of-range capacity", () => {
  for (const value of ["", "0", "-1", "1.5", "abc", "1000000000"]) {
    assert.equal(validateProvisioningRiderCapacity(value), null);
  }
});

test("rider provisioning stores a positive integer capacity", () => {
  assert.equal(validateProvisioningRiderCapacity("1"), 1);
  assert.equal(validateProvisioningRiderCapacity("25"), 25);
  assert.equal(validateProvisioningRiderCapacity("999999999"), 999999999);
});

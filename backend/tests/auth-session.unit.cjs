const { test } = require("node:test");
const assert = require("node:assert/strict");

const {
  clearStoredToken,
  getStoredToken,
  setStoredToken
} = require("../../src/utils/storage.ts");

class MemoryStorage {
  constructor() {
    this.values = new Map();
  }

  getItem(key) {
    return this.values.get(key) ?? null;
  }

  setItem(key, value) {
    this.values.set(key, String(value));
  }

  removeItem(key) {
    this.values.delete(key);
  }
}

test("auth tokens are isolated per tab, survive refresh, and clear only the active tab", () => {
  const originalWindow = global.window;
  const sharedLocalStorage = new MemoryStorage();
  const firstTabSessionStorage = new MemoryStorage();
  const secondTabSessionStorage = new MemoryStorage();

  try {
    global.window = {
      localStorage: sharedLocalStorage,
      sessionStorage: firstTabSessionStorage
    };
    sharedLocalStorage.setItem("tomato_live_access_token", "legacy-token");
    setStoredToken("customer-token");

    assert.equal(getStoredToken(), "customer-token");
    assert.equal(sharedLocalStorage.getItem("tomato_live_access_token"), null);

    global.window = {
      localStorage: sharedLocalStorage,
      sessionStorage: secondTabSessionStorage
    };
    assert.equal(getStoredToken(), null);
    setStoredToken("admin-token");
    assert.equal(getStoredToken(), "admin-token");

    global.window = {
      localStorage: sharedLocalStorage,
      sessionStorage: firstTabSessionStorage
    };
    assert.equal(getStoredToken(), "customer-token");
    clearStoredToken();
    assert.equal(getStoredToken(), null);

    global.window = {
      localStorage: sharedLocalStorage,
      sessionStorage: secondTabSessionStorage
    };
    assert.equal(getStoredToken(), "admin-token");
  } finally {
    if (originalWindow === undefined) {
      delete global.window;
    } else {
      global.window = originalWindow;
    }
  }
});

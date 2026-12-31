const assert = require("node:assert/strict");
const test = require("node:test");
const { TTLCache, DEFAULT_TTL_MS } = require("../cache");

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test("stores and retrieves active entries with accurate hit/miss stats", () => {
  let currentTime = 1_000;
  const cache = new TTLCache({
    ttlMs: 5_000,
    cleanupIntervalMs: 0,
    now: () => currentTime,
  });

  assert.equal(cache.get("missing"), undefined);
  assert.equal(cache.set("repo:a", { stars: 10 }), true);
  assert.deepEqual(cache.get("repo:a"), { stars: 10 });
  assert.equal(cache.has("repo:a"), true);

  const stats = cache.getStats();
  assert.equal(stats.size, 1);
  assert.equal(stats.hits, 1);
  assert.equal(stats.misses, 1);
  assert.equal(stats.expirations, 0);
  assert.equal(stats.evictions, 0);
  assert.equal(stats.ttlMs, 5_000);
  cache.destroy();
});

test("never serves expired entries and lazily evicts on get/has", () => {
  let currentTime = 0;
  const cache = new TTLCache({
    ttlMs: 1_000,
    cleanupIntervalMs: 0,
    now: () => currentTime,
  });

  cache.set("k1", "v1");
  cache.set("k2", "v2");

  currentTime = 999;
  assert.equal(cache.get("k1"), "v1");

  currentTime = 1_000;
  assert.equal(cache.get("k1"), undefined);
  assert.equal(cache.has("k2"), false);

  const stats = cache.getStats();
  assert.equal(stats.size, 0);
  assert.equal(stats.hits, 1);
  assert.equal(stats.misses, 1);
  assert.equal(stats.expirations, 2);
  assert.equal(stats.evictions, 2);
  cache.destroy();
});

test("cleanup removes only expired entries and skips sweeping when empty", () => {
  let currentTime = 0;
  const cache = new TTLCache({
    ttlMs: 1_000,
    cleanupIntervalMs: 0,
    now: () => currentTime,
  });

  assert.equal(cache.cleanup(), 0);
  assert.equal(cache.getStats().cleanups, 0);

  cache.set("short", "old", 500);
  cache.set("long", "fresh", 5_000);

  currentTime = 1_000;
  assert.equal(cache.cleanup(), 1);
  assert.equal(cache.get("short"), undefined);
  assert.equal(cache.get("long"), "fresh");

  const stats = cache.getStats();
  assert.equal(stats.size, 1);
  assert.equal(stats.expirations, 1);
  assert.equal(stats.evictions, 1);
  assert.equal(stats.cleanups, 2);
  cache.destroy();
});

test("automatic cleanup timer evicts expired entries and stops when cache empties", async () => {
  const cache = new TTLCache({
    ttlMs: 40,
    cleanupIntervalMs: 25,
  });

  cache.set("ephemeral", "temp");
  assert.equal(cache.store.size, 1);
  assert.equal(Boolean(cache.cleanupTimer), true);

  await sleep(110);

  assert.equal(cache.store.size, 0);
  assert.equal(cache.cleanupTimer, null);

  const stats = cache.getStats();
  assert.equal(stats.size, 0);
  assert.ok(stats.expirations >= 1);
  assert.ok(stats.cleanups >= 1);
  assert.equal(stats.timerActive, false);
  cache.destroy();
});

test("handles non-positive TTL safely and falls back to default TTL on invalid config", () => {
  const cache = new TTLCache({
    ttlMs: -10,
    cleanupIntervalMs: 0,
  });

  assert.equal(cache.ttlMs, DEFAULT_TTL_MS);
  cache.set("existing", "ok");
  assert.equal(cache.set("existing", "gone", 0), false);
  assert.equal(cache.get("existing"), undefined);
  assert.equal(cache.set("bad", "nope", -5), false);
  assert.equal(cache.getStats().size, 0);
  cache.destroy();
});

test("clear and destroy stop active timers cleanly", () => {
  const cache = new TTLCache({
    ttlMs: 5_000,
    cleanupIntervalMs: 1_000,
  });

  cache.set("active", { ok: true });
  assert.equal(Boolean(cache.cleanupTimer), true);

  cache.clear();
  assert.equal(cache.store.size, 0);
  assert.equal(cache.cleanupTimer, null);

  // Idempotent destroy
  cache.destroy();
  cache.destroy();
  assert.equal(cache.cleanupTimer, null);
});


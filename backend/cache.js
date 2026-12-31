const DEFAULT_TTL_MS = 5 * 60 * 1000;
const DEFAULT_CLEANUP_INTERVAL_MS = 60 * 1000;

function parsePositiveMs(value, fallback) {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

class TTLCache {
  constructor(options = {}) {
    this.ttlMs = parsePositiveMs(options.ttlMs, DEFAULT_TTL_MS);
    this.cleanupIntervalMs =
      options.cleanupIntervalMs === 0
        ? 0
        : parsePositiveMs(options.cleanupIntervalMs, DEFAULT_CLEANUP_INTERVAL_MS);
    this.now = typeof options.now === "function" ? options.now : () => Date.now();

    this.store = new Map();
    this.cleanupTimer = null;
    this.stats = {
      hits: 0,
      misses: 0,
      expirations: 0,
      evictions: 0,
      cleanups: 0,
    };
  }

  _isExpired(entry, currentTime = this.now()) {
    return currentTime >= entry.expiresAt;
  }

  _startCleanupTimer() {
    if (this.cleanupTimer || this.cleanupIntervalMs <= 0) {
      return;
    }
    this.cleanupTimer = setInterval(() => {
      this.cleanup();
    }, this.cleanupIntervalMs);
    if (typeof this.cleanupTimer.unref === "function") {
      this.cleanupTimer.unref();
    }
  }

  stopCleanupTimer() {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) {
      this.stats.misses += 1;
      return undefined;
    }
    if (this._isExpired(entry)) {
      this.store.delete(key);
      this.stats.expirations += 1;
      this.stats.evictions += 1;
      this.stats.misses += 1;
      if (this.store.size === 0) {
        this.stopCleanupTimer();
      }
      return undefined;
    }
    this.stats.hits += 1;
    return entry.value;
  }

  set(key, value, ttlMs = this.ttlMs) {
    const effectiveTtl = Number(ttlMs);
    if (!Number.isFinite(effectiveTtl) || effectiveTtl <= 0) {
      this.store.delete(key);
      if (this.store.size === 0) {
        this.stopCleanupTimer();
      }
      return false;
    }
    this.store.set(key, {
      value,
      expiresAt: this.now() + effectiveTtl,
    });
    this._startCleanupTimer();
    return true;
  }

  has(key) {
    const entry = this.store.get(key);
    if (!entry) {
      return false;
    }
    if (this._isExpired(entry)) {
      this.store.delete(key);
      this.stats.expirations += 1;
      this.stats.evictions += 1;
      if (this.store.size === 0) {
        this.stopCleanupTimer();
      }
      return false;
    }
    return true;
  }

  delete(key) {
    const removed = this.store.delete(key);
    if (this.store.size === 0) {
      this.stopCleanupTimer();
    }
    return removed;
  }

  cleanup() {
    if (this.store.size === 0) {
      this.stopCleanupTimer();
      return 0;
    }
    const currentTime = this.now();
    let removed = 0;
    for (const [key, entry] of this.store.entries()) {
      if (this._isExpired(entry, currentTime)) {
        this.store.delete(key);
        removed += 1;
      }
    }
    this.stats.cleanups += 1;
    this.stats.expirations += removed;
    this.stats.evictions += removed;
    if (this.store.size === 0) {
      this.stopCleanupTimer();
    }
    return removed;
  }

  clear() {
    this.store.clear();
    this.stopCleanupTimer();
  }

  getStats() {
    if (this.store.size > 0) {
      this.cleanup();
    }
    return {
      size: this.store.size,
      hits: this.stats.hits,
      misses: this.stats.misses,
      expirations: this.stats.expirations,
      evictions: this.stats.evictions,
      cleanups: this.stats.cleanups,
      ttlMs: this.ttlMs,
      cleanupIntervalMs: this.cleanupIntervalMs,
      timerActive: Boolean(this.cleanupTimer),
    };
  }

  destroy() {
    this.clear();
  }
}

module.exports = {
  TTLCache,
  DEFAULT_TTL_MS,
  DEFAULT_CLEANUP_INTERVAL_MS,
};

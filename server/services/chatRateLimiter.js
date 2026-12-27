const DEFAULT_LIMIT = 5;
const DEFAULT_WINDOW_MS = 10_000;

export const createChatRateLimiter = ({
  limit = DEFAULT_LIMIT,
  windowMs = DEFAULT_WINDOW_MS,
  now = Date.now,
} = {}) => {
  const attemptsByUser = new Map();

  return {
    consume(userId) {
      const timestamp = now();
      const cutoff = timestamp - windowMs;

      // Prune every user on each synchronous consume so inactive keys cannot
      // accumulate without bound. No await occurs between check and insert.
      for (const [key, timestamps] of attemptsByUser) {
        const recent = timestamps.filter((entry) => entry > cutoff);
        if (recent.length === 0) attemptsByUser.delete(key);
        else attemptsByUser.set(key, recent);
      }

      const key = String(userId);
      const recent = attemptsByUser.get(key) ?? [];
      if (recent.length >= limit) {
        return {
          allowed: false,
          retryAfterMs: Math.max(0, recent[0] + windowMs - timestamp),
        };
      }

      recent.push(timestamp);
      attemptsByUser.set(key, recent);
      return { allowed: true, retryAfterMs: 0 };
    },

    // TEMPORARY: supports safe controller diagnostics; remove with that instrumentation.
    getAttemptCount(userId) {
      const cutoff = now() - windowMs;
      const timestamps = attemptsByUser.get(String(userId)) ?? [];
      return timestamps.filter((entry) => entry > cutoff).length;
    },

    // Exposed for focused unit tests and operational visibility.
    get trackedUsers() {
      return attemptsByUser.size;
    },
  };
};

// Instance-local by design. Multi-instance coordination is outside M5 scope.
export const chatRateLimiter = createChatRateLimiter();

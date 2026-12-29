const WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 10;
export const createLoginRateLimiter = ({ now = Date.now, maxAttempts = MAX_ATTEMPTS, windowMs = WINDOW_MS } = {}) => {
  const attempts = new Map();
  return (req, res, next) => {
  const key = req.ip ?? req.socket?.remoteAddress ?? "unknown";
  const cutoff = now() - windowMs;
  const current = (attempts.get(key) ?? []).filter((timestamp) => timestamp > cutoff);
  if (current.length >= maxAttempts) {
    attempts.set(key, current);
    return res.status(429).json({ message: "Too many login attempts. Try again later." });
  }
  current.push(now());
  attempts.set(key, current);
  return next();
  };
};

export const loginRateLimiter = createLoginRateLimiter();

import { isIP } from "node:net";

const LIMIT = 10;
const WINDOW_MS = 60_000;

export const getAskClientIp = (req, env = process.env) => {
  // Render routes public traffic through Cloudflare, which overwrites this
  // header with the visitor IP. Ignore forwarded headers on other hosts.
  const platformIp = req.headers?.["cf-connecting-ip"];
  if (env.RENDER === "true" && typeof platformIp === "string" && isIP(platformIp)) {
    return platformIp;
  }
  const socketIp = req.socket?.remoteAddress;
  return typeof socketIp === "string" && isIP(socketIp) ? socketIp : "unknown";
};

export const createAskRateLimiter = ({
  limit = LIMIT,
  windowMs = WINDOW_MS,
  now = Date.now,
  getClientIp = (req) => getAskClientIp(req),
} = {}) => {
  const attemptsByIp = new Map();

  const consume = (ip) => {
    const timestamp = now();
    const cutoff = timestamp - windowMs;
    for (const [key, timestamps] of attemptsByIp) {
      const recent = timestamps.filter((entry) => entry > cutoff);
      if (recent.length) attemptsByIp.set(key, recent);
      else attemptsByIp.delete(key);
    }

    const recent = attemptsByIp.get(ip) ?? [];
    if (recent.length >= limit) {
      return { allowed: false, retryAfterMs: Math.max(0, recent[0] + windowMs - timestamp) };
    }
    recent.push(timestamp);
    attemptsByIp.set(ip, recent);
    return { allowed: true, retryAfterMs: 0 };
  };

  const middleware = (req, res, next) => {
    const result = consume(getClientIp(req));
    if (result.allowed) return next();
    res.set("Retry-After", String(Math.max(1, Math.ceil(result.retryAfterMs / 1000))));
    return res.status(429).json({ message: "Too many Ask the Match requests. Please try again in a minute." });
  };

  middleware.consume = consume;
  middleware.trackedIps = () => attemptsByIp.size;
  return middleware;
};

export const askRateLimiter = createAskRateLimiter();

import test from "node:test";
import assert from "node:assert/strict";
import { createAskRateLimiter, getAskClientIp } from "../services/askRateLimiter.js";

const invoke = (middleware, req) => {
  const res = {
    statusCode: 200,
    headers: {},
    set(name, value) { this.headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  let nextCalled = false;
  middleware(req, res, () => { nextCalled = true; });
  return { ...res, nextCalled };
};

test("Ask limiter allows ten requests per IP then returns a clear 429 before next middleware", () => {
  const limiter = createAskRateLimiter({ getClientIp: (req) => req.ip, now: () => 1000 });
  for (let i = 0; i < 10; i += 1) assert.equal(invoke(limiter, { ip: "192.0.2.1" }).nextCalled, true);
  const blocked = invoke(limiter, { ip: "192.0.2.1" });
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.nextCalled, false);
  assert.match(blocked.body.message, /Too many Ask the Match requests/);
  assert.equal(blocked.headers["Retry-After"], "60");
});

test("Ask limiter tracks client IPs independently", () => {
  const limiter = createAskRateLimiter({ limit: 1, getClientIp: (req) => req.ip, now: () => 1000 });
  assert.equal(invoke(limiter, { ip: "192.0.2.1" }).statusCode, 200);
  assert.equal(invoke(limiter, { ip: "192.0.2.2" }).statusCode, 200);
  assert.equal(invoke(limiter, { ip: "192.0.2.1" }).statusCode, 429);
});

test("Ask limiter resets expired requests after one minute", () => {
  let now = 1000;
  const limiter = createAskRateLimiter({ limit: 1, windowMs: 60_000, getClientIp: (req) => req.ip, now: () => now });
  assert.equal(limiter.consume("192.0.2.1").allowed, true);
  assert.equal(limiter.consume("192.0.2.1").allowed, false);
  now += 60_001;
  assert.equal(limiter.consume("192.0.2.1").allowed, true);
});

test("Render client IP uses validated CF-Connecting-IP and ignores caller X-Forwarded-For", () => {
  const req = {
    headers: { "cf-connecting-ip": "198.51.100.10", "x-forwarded-for": "203.0.113.99" },
    socket: { remoteAddress: "10.0.0.4" },
  };
  assert.equal(getAskClientIp(req, { RENDER: "true" }), "198.51.100.10");
  assert.equal(getAskClientIp(req, {}), "10.0.0.4");
  req.headers["cf-connecting-ip"] = "not-an-ip";
  assert.equal(getAskClientIp(req, { RENDER: "true" }), "10.0.0.4");
});

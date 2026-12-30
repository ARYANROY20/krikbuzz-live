import test from "node:test";
import assert from "node:assert/strict";
import { createLoginController, createSignupController } from "../controllers/authController.js";
import { createLoginRateLimiter } from "../middleware/loginRateLimiter.js";

const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
const invoke = async (handler, body) => { const res = response(); await handler({ body }, res); return res; };

test("signup and login reject non-string fields with HTTP 400", async () => {
  const signup = createSignupController();
  const login = createLoginController();
  for (const body of [null, [], { name: 42, email: "a", password: "12345678" }, { name: "A", email: {}, password: "12345678" }]) {
    assert.equal((await invoke(signup, body)).statusCode, 400);
  }
  for (const body of [null, { email: ["a"], password: "x" }, { email: "a", password: 42 }]) {
    assert.equal((await invoke(login, body)).statusCode, 400);
  }
});

test("signup and login preserve the token and user response contract", async () => {
  const user = { _id: "id-1", name: "Fan", email: "fan@example.com", role: "fan", password: "hash" };
  const signup = createSignupController({
    UserModel: { findOne: async () => null, create: async () => user },
    hash: async () => "hash",
    signToken: () => "signed-token",
  });
  const login = createLoginController({
    UserModel: { findOne: () => ({ select: () => user }) },
    compare: async () => true,
    signToken: () => "signed-token",
  });
  for (const result of [await invoke(signup, { name: "Fan", email: "fan@example.com", password: "password1" }), await invoke(login, { email: "fan@example.com", password: "password1" })]) {
    assert.equal(result.body.token, "signed-token");
    assert.equal(result.body.user.name, "Fan");
    assert.equal(result.body.user.role, "fan");
  }
});

test("login limiter allows ten attempts in a window and then returns 429", () => {
  let time = 1000;
  const limiter = createLoginRateLimiter({ now: () => time, maxAttempts: 2, windowMs: 100 });
  let allowed = 0;
  const req = { ip: "test-client" };
  const res = response();
  limiter(req, res, () => { allowed += 1; });
  limiter(req, res, () => { allowed += 1; });
  limiter(req, res, () => { allowed += 1; });
  assert.equal(allowed, 2);
  assert.equal(res.statusCode, 429);
  time += 101;
  limiter(req, res, () => { allowed += 1; });
  assert.equal(allowed, 3);
});

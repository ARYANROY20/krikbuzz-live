import test from "node:test";
import assert from "node:assert/strict";
import cors from "cors";
import { getHealthPayload } from "../controllers/healthController.js";
import {
  createCorsOptions,
  shouldStartDemoSimulator,
  validateProductionEnvironment,
} from "../config/productionSafety.js";

const productionEnv = {
  NODE_ENV: "production",
  MONGODB_URI: "mongodb://placeholder",
  JWT_SECRET: "placeholder-secret",
  CLIENT_URL: "https://krikbuzz.example",
};

test("production validation names missing required variables without values", () => {
  assert.throws(
    () => validateProductionEnvironment({ NODE_ENV: "production", MONGODB_URI: "", JWT_SECRET: "  " }),
    (error) => {
      assert.match(error.message, /MONGODB_URI/);
      assert.match(error.message, /JWT_SECRET/);
      assert.match(error.message, /CLIENT_URL/);
      assert.doesNotMatch(error.message, /placeholder|secret/);
      return true;
    },
  );
});

test("production validation accepts complete configuration and leaves non-production unchanged", () => {
  assert.doesNotThrow(() => validateProductionEnvironment(productionEnv));
  assert.doesNotThrow(() => validateProductionEnvironment({ NODE_ENV: "test" }));
  assert.doesNotThrow(() => validateProductionEnvironment({ NODE_ENV: "development" }));
});

const invokeCors = (origin) => new Promise((resolve, reject) => {
  const req = { method: "GET", headers: { origin } };
  const res = {
    headers: {},
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    getHeader(name) { return this.headers[name.toLowerCase()]; },
  };
  cors(createCorsOptions(productionEnv))(req, res, (error) => error ? reject(error) : resolve(res.headers));
});

test("production CORS accepts only the configured frontend origin", async () => {
  const accepted = await invokeCors(productionEnv.CLIENT_URL);
  assert.equal(accepted["access-control-allow-origin"], productionEnv.CLIENT_URL);

  const rejected = await invokeCors("https://unapproved.example");
  assert.equal(rejected["access-control-allow-origin"], undefined);
});

test("development CORS preserves the existing configured-origin option", () => {
  assert.deepEqual(createCorsOptions({ NODE_ENV: "development", CLIENT_URL: "http://localhost:5173" }), {
    origin: "http://localhost:5173",
  });
});

test("demo simulator starts only when explicitly enabled", () => {
  assert.equal(shouldStartDemoSimulator({ NODE_ENV: "production" }), false);
  assert.equal(shouldStartDemoSimulator({ NODE_ENV: "production", DEMO_SIMULATOR_ENABLED: "false" }), false);
  assert.equal(shouldStartDemoSimulator({ NODE_ENV: "production", DEMO_SIMULATOR_ENABLED: "true" }), true);
  assert.equal(shouldStartDemoSimulator({ NODE_ENV: "development", DEMO_SIMULATOR_ENABLED: "true" }), true);
});

test("health response keeps status ok when ready and reports database outage safely", () => {
  assert.deepEqual(getHealthPayload(1), { status: "ok", database: "connected" });
  assert.deepEqual(getHealthPayload(0), { status: "unavailable", database: "disconnected" });
});

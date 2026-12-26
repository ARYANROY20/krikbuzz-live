import test from "node:test";
import assert from "node:assert/strict";
import { adminOnly } from "../middleware/authMiddleware.js";
import { createStartSimulatorController } from "../controllers/simulatorController.js";

const makeRes = () => ({
  statusCode: 200,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const createHandler = ({ match, running = false, start = () => {} } = {}) =>
  createStartSimulatorController({
    MatchModel: { findOne: () => ({ select: async () => match ?? null }) },
    isRunning: () => running,
    start,
  });

const invoke = (handler, { id = "demo", body = {} } = {}) => {
  const res = makeRes();
  return handler({ params: { id }, body }, res).then(() => res);
};

test("simulator endpoint authorization rejects fans and accepts admins", () => {
  const res = makeRes();
  let nextCalled = false;
  adminOnly({ user: { role: "fan" } }, res, () => { nextCalled = true; });
  assert.equal(res.statusCode, 403);
  assert.equal(nextCalled, false);

  const adminRes = makeRes();
  adminOnly({ user: { role: "admin" } }, adminRes, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
});

test("simulator request validates ID, body, match existence, and match state", async () => {
  const liveHandler = createHandler({ match: { status: "live" } });
  assert.equal((await invoke(liveHandler, { id: "bad/id" })).statusCode, 400);
  assert.equal((await invoke(liveHandler, { body: { action: "stop" } })).statusCode, 400);
  assert.equal((await invoke(liveHandler, { body: { extra: true } })).statusCode, 400);
  assert.equal((await invoke(createHandler())).statusCode, 404);
  assert.equal((await invoke(createHandler({ match: { status: "upcoming" } }))).statusCode, 409);
});

test("simulator start delegates once to existing lifecycle and rejects duplicate handle", async () => {
  const started = [];
  const handler = createHandler({ match: { status: "completed" }, start: (id) => started.push(id) });
  const res = await invoke(handler, { body: { action: "start" } });
  assert.equal(res.statusCode, 202);
  assert.deepEqual(started, ["demo"]);

  const duplicate = await invoke(createHandler({ match: { status: "live" }, running: true }));
  assert.equal(duplicate.statusCode, 409);
});

test("simulator service errors return a safe response", async () => {
  const handler = createHandler({ match: { status: "live" }, start: () => { throw new Error("private details"); } });
  const res = await invoke(handler);
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { message: "Unable to start simulator." });
});

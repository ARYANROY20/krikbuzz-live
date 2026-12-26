import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import {
  createWebSocketVerifier,
  isAllowedWebSocketOrigin,
  startWebSocketHeartbeat,
} from "../services/websocket.js";
import { createGracefulShutdown } from "../services/gracefulShutdown.js";

const waitFor = async (predicate, timeoutMs = 500) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail("Timed out waiting for condition");
};

test("production WebSocket origin policy rejects other browser origins and allows originless clients", () => {
  const options = { production: true, allowedOrigin: "https://krikbuzz.example" };
  assert.equal(isAllowedWebSocketOrigin("https://krikbuzz.example", options), true);
  assert.equal(isAllowedWebSocketOrigin("https://other.example", options), false);
  assert.equal(isAllowedWebSocketOrigin(undefined, options), true);
  assert.equal(isAllowedWebSocketOrigin("https://other.example", { production: false }), true);

  let verification;
  createWebSocketVerifier(options)({ origin: "https://other.example" }, (...args) => { verification = args; });
  assert.deepEqual(verification, [false, 403, "Origin not allowed"]);
});

test("heartbeat pings live clients and terminates clients that miss pong", async () => {
  const wss = new EventEmitter();
  wss.clients = new Set();
  const dead = {
    readyState: 1,
    pings: 0,
    ping() { this.pings += 1; },
    terminate() { this.terminated = true; wss.clients.delete(this); },
  };
  wss.clients.add(dead);
  const stopHeartbeat = startWebSocketHeartbeat(wss, 5);
  try {
    await waitFor(() => dead.terminated);
    assert.equal(dead.pings, 1);
    assert.equal(wss.clients.size, 0);
  } finally { stopHeartbeat(); }
});

test("graceful shutdown stops simulator, closes sockets and HTTP, disconnects DB once", async () => {
  const calls = [];
  const socket = { close: (...args) => calls.push(["socket", ...args]) };
  const websocketServer = {
    clients: new Set([socket]),
    close(callback) { calls.push(["websocket-server"]); callback(); },
  };
  const httpServer = {
    listening: true,
    close(callback) { calls.push(["http-server"]); callback(); },
  };
  const shutdown = createGracefulShutdown({
    httpServer,
    websocketServer,
    stopSimulator: async () => { calls.push(["simulator"]); },
    disconnectDatabase: async () => { calls.push(["database"]); },
    logger: { info() {}, error() {} },
  });
  await Promise.all([shutdown("SIGTERM"), shutdown("SIGINT")]);
  assert.deepEqual(calls.map((call) => call[0]), ["simulator", "socket", "websocket-server", "http-server", "database"]);
  assert.equal(calls[1][1], 1001);
});

import test from "node:test";
import assert from "node:assert/strict";
import { getUserInitials, isSessionValid, readSession, writeSession } from "./session.js";

const token = (exp) => `header.${btoa(JSON.stringify({ exp })).replaceAll("=", "").replaceAll("+", "-").replaceAll("/", "_")}.signature`;
const storage = () => {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) };
};

test("session storage restores valid sessions and removes expired tokens", () => {
  const local = storage();
  const nowSeconds = Math.floor(Date.now() / 1000);
  const session = { token: token(nowSeconds + 3600), user: { name: "Test Fan" } };
  assert.equal(isSessionValid(session, nowSeconds), true);
  writeSession(session, local);
  assert.deepEqual(readSession(local), session);
  const expired = { token: token(nowSeconds - 1), user: {} };
  assert.equal(isSessionValid(expired, nowSeconds), false);
  local.setItem("krikbuzz.session", JSON.stringify(expired));
  assert.equal(readSession(local), null);
  assert.equal(local.getItem("krikbuzz.session"), null);
});

test("malformed tokens are rejected and cleared", () => {
  const local = storage();
  local.setItem("krikbuzz.session", JSON.stringify({ token: "broken", user: {} }));
  assert.equal(readSession(local), null);
  assert.equal(local.getItem("krikbuzz.session"), null);
});

test("profile initials use the signed-in user's name and have a guest fallback", () => {
  assert.equal(getUserInitials("Alex Morgan"), "AM");
  assert.equal(getUserInitials("Ravi"), "R");
  assert.equal(getUserInitials(null), "GU");
});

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
  const session = { token: token(2000), user: { name: "Test Fan" } };
  assert.equal(isSessionValid(session, 1000), true);
  writeSession(session, local);
  assert.deepEqual(readSession(local), session);
  local.setItem("krikbuzz.session", JSON.stringify({ token: token(999), user: {} }));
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

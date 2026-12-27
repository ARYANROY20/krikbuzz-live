import test from "node:test";
import assert from "node:assert/strict";
import { mergeCommentaryEntries } from "./commentary.js";

test("history and WebSocket commentary merge by match, cycle and sequence in order", () => {
  const history = [
    { matchId: "demo", cycleId: 2, seq: 8, text: "Eight", createdAt: "2026-01-01T00:00:08Z" },
    { matchId: "demo", cycleId: 2, seq: 10, text: "Ten", createdAt: "2026-01-01T00:00:10Z" },
  ];
  const merged = mergeCommentaryEntries(history, [
    { matchId: "demo", cycleId: 2, seq: 9, text: "Nine", createdAt: "2026-01-01T00:00:09Z" },
    { matchId: "demo", cycleId: 2, seq: 10, text: "Ten (same event)", createdAt: "2026-01-01T00:00:10Z" },
    { matchId: "demo", cycleId: 1, seq: 11, text: "Other cycle", createdAt: "2026-01-01T00:00:11Z" },
  ]).filter((entry) => entry.matchId === "demo" && entry.cycleId === 2);
  assert.deepEqual(merged.map((entry) => entry.seq), [8, 9, 10]);
  assert.equal(merged.length, 3);
  assert.equal(merged.at(-1).text, "Ten (same event)");

  // Out-of-order commentary arriving late still sorts by seq and ignores empty text.
  const late = mergeCommentaryEntries(merged, [
    { matchId: "demo", cycleId: 2, seq: 7, text: "Seven (late)", createdAt: "2026-01-01T00:00:07Z" },
    { matchId: "demo", cycleId: 2, seq: 12, text: "   ", createdAt: "2026-01-01T00:00:12Z" },
  ]);
  assert.deepEqual(late.map((entry) => entry.seq), [7, 8, 9, 10]);
});

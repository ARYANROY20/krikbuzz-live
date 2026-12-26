import test from "node:test";
import assert from "node:assert/strict";
import Commentary from "../models/Commentary.js";
import Match from "../models/Match.js";
import MatchCycle from "../models/MatchCycle.js";
import { getCommentaryHistory } from "../controllers/commentaryController.js";

const originals = { find: Commentary.find, matchFindOne: Match.findOne, cycleExists: MatchCycle.exists };
const makeResponse = () => ({
  statusCode: 200,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});
const invoke = async (query = {}) => {
  const res = makeResponse();
  await getCommentaryHistory({ params: { id: "history-match" }, query }, res);
  return res;
};

test("history defaults to active cycle and returns latest 100 in seq order", async () => {
  let filter;
  let sort;
  let limit;
  const records = Array.from({ length: 105 }, (_, index) => ({
    matchId: "history-match", cycleId: 4, seq: index + 1, text: String(index + 1),
  }));
  Match.findOne = async () => ({ matchId: "history-match", cycleId: 4, lastSeq: 105 });
  MatchCycle.exists = async () => false;
  Commentary.find = (nextFilter) => {
    filter = nextFilter;
    let selected = records.filter((item) => item.matchId === nextFilter.matchId && item.cycleId === nextFilter.cycleId);
    const query = {
      sort(spec) { sort = spec; selected.sort((a, b) => b.seq - a.seq); return query; },
      limit(value) { limit = value; selected = selected.slice(0, value); return query; },
      lean: async () => selected,
    };
    return query;
  };
  try {
    const res = await invoke();
    assert.equal(res.statusCode, 200);
    assert.deepEqual(filter, { matchId: "history-match", cycleId: 4 });
    assert.deepEqual(sort, { seq: -1, _id: -1 });
    assert.equal(limit, 100);
    assert.equal(res.body.count, 100);
    assert.equal(res.body.lastSeq, 105);
    assert.equal(res.body.commentary[0].seq, 6);
    assert.equal(res.body.commentary.at(-1).seq, 105);
  } finally { restore(); }
});

test("historical cycle is checked and invalid or unknown cycles return 400 or 404", async () => {
  let existsFilter;
  let findCalls = 0;
  Match.findOne = async () => ({ matchId: "history-match", cycleId: 4 });
  MatchCycle.exists = async (filter) => { existsFilter = filter; return filter.cycleId === 2; };
  Commentary.find = () => { findCalls += 1; return { sort() { return this; }, limit() { return this; }, lean: async () => [] }; };
  try {
    const historical = await invoke({ cycleId: "2" });
    assert.equal(historical.statusCode, 200);
    assert.deepEqual(existsFilter, { matchId: "history-match", cycleId: 2 });
    assert.equal(historical.body.cycleId, 2);

    const invalid = await invoke({ cycleId: "2.5" });
    assert.equal(invalid.statusCode, 400);
    const unknown = await invoke({ cycleId: "3" });
    assert.equal(unknown.statusCode, 404);
    assert.equal(findCalls, 1);
  } finally { restore(); }
});

const restore = () => {
  Commentary.find = originals.find;
  Match.findOne = originals.matchFindOne;
  MatchCycle.exists = originals.cycleExists;
};

import test from "node:test";
import assert from "node:assert/strict";
import { commitAndPrepareNight, memory } from "../src/engine.js";
import { createEmptyAppState, hydrateAppState } from "../src/model.js";
import { saveState } from "../src/storage.js";

const wager = { code: "R", scope: "Scope", constructor: "NOT", variables: { act: "X" }, revision: 1, retired: false };
const first = { day: 1, date: "", entries: { R: { mode: "C", side: "A" } } };

// The same validation and serialization run before both kinds of write.
// The browser tests cover I/O, competing tabs and the disclosure boundary.
function session() {
  return { state: { ...createEmptyAppState(), wagers: [wager], ledger: [first] }, temporary: true };
}

function flip(base, ...draws) {
  const result = saveState(base, (state) => {
    const { day, ledger, pendingReveal, nextNull } = commitAndPrepareNight(state, () => {
      assert.ok(draws.length, "Unexpected draw");
      return draws.shift();
    }, () => "fixed");
    return { ...state, ledger, pendingReveal, day, nextNull };
  });
  assert.equal(draws.length, 0);
  return result;
}

test("saving only the new Day matches a full reload and uses the updated memories", () => {
  const open = flip(session(), true);
  const acknowledged = saveState(open, (s) => ({ ...s, pendingReveal: null }));
  const chosen = saveState(acknowledged, (s) => ({
    ...s, day: { ...s.day, wagers: { R: { ...s.day.wagers.R, side: "B" } } },
  }));
  const next = flip(chosen, false, true);
  assert.equal(chosen.state.ledger, open.state.ledger);
  assert.equal(next.state.ledger[0], first);
  assert.deepEqual(memory(next.state.ledger, "R"), { L: "B", K: "A" });
  assert.equal(next.state.day.wagers.R.side, "A");
  assert.deepEqual(next.state.pendingReveal, { day: 3, closingDay: 2 });
  for (const snapshot of [open, acknowledged, chosen, next]) {
    assert.deepEqual(snapshot.state, hydrateAppState(JSON.parse(snapshot.raw)));
  }
});

test("a partial edit cannot rewrite, remove, duplicate or silently lose a recorded Day", () => {
  const before = session();
  const bad = { day: 2, date: "", entries: { ...first.entries, Q: { mode: "C", side: "?" } } };
  for (const ledger of [[], [{ ...first, entries: { R: { null: true } } }], [first, first], [first, bad]]) {
    assert.throws(() => saveState(before, (s) => ({ ...s, ledger })));
  }
  assert.deepEqual(before.state.ledger, [first]);
  assert.deepEqual(saveState(before, createEmptyAppState).state, { ...createEmptyAppState(), revision: 1 });
});

test("a live save rejects a broken Day or receipt without mutating the fixed result", () => {
  const bound = flip(session(), false, false);
  const broken = [
    { nextNull: { R: "false" } },
    { nextNull: [] },
    { day: null },
    { day: { ...bound.state.day, day: 1 } },
    { pendingReveal: { day: 7, closingDay: 1 } },
    { pendingReveal: { day: 2, closingDay: 8 } },
  ];
  for (const edit of broken) assert.throws(() => saveState(bound, (s) => ({ ...s, ...edit })));
  assert.deepEqual(bound.state, JSON.parse(bound.raw));
});

test("a malformed resolution cannot reopen a choice, change a reference or switch definitions", () => {
  const bound = flip(session(), true);
  const broken = [
    { side: "?" }, { side: false }, { reference: "?" }, { referenceSide: "?" },
    { nulled: 1 }, { predeclared: "false" }, { definition: { ...wager, code: "Q" } },
  ];
  for (const edit of broken) {
    assert.throws(() => saveState(bound, (s) => ({
      ...s, day: { ...s.day, wagers: { R: { ...s.day.wagers.R, ...edit } } },
    })));
  }
  assert.deepEqual(bound.state, JSON.parse(bound.raw));
});

test("a record can lack a historical definition but cannot silently borrow another Code’s", () => {
  const base = session();
  const second = { ...first, day: 2 };
  const append = (record) => saveState(base, (s) => ({ ...s, ledger: [first, record] }));
  assert.deepEqual(append(second).state.ledger[1], second);
  assert.throws(() => append({ ...second, definitions: { R: { ...wager, code: "Q" } } }));
  assert.throws(() => append({ ...second, definitions: [] }));
});

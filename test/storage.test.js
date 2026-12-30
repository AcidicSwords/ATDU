import test from "node:test";
import assert from "node:assert/strict";
import { commitAndPrepareNight, memory } from "../src/engine.js";
import { createEmptyAppState, hydrateAppState, migrateLegacyState, readSide } from "../src/model.js";
import { makeBackup, parseBackup, readState, restoreState, saveState } from "../src/storage.js";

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

test("backups preserve the saved flip, earlier wording, edits and skips independently", () => {
  const skipped = saveState(session(), (s) => ({ ...s, nextNull: { R: true } }));
  const firstNight = flip(skipped);
  const changed = saveState(firstNight, (s) => ({
    ...s, pendingReveal: null, wagers: [{ ...wager, scope: "Later", revision: 2 }],
  }));
  const secondNight = flip(changed, false, true);
  assert.equal(secondNight.state.ledger[1].definitions.R.scope, "Scope");
  assert.equal(secondNight.state.day.wagers.R.definition.scope, "Later");
  assert.deepEqual(secondNight.state.pendingReveal, { day: 3, closingDay: 2 });
  for (const { state } of [skipped, firstNight, changed, secondNight]) {
    const text = makeBackup(state);
    const restored = parseBackup(text);
    assert.deepEqual(restored, state);
    assert.equal(makeBackup(restored), text);
  }
});

test("a backup keeps earlier and current forms together in the ledger and the active day", () => {
  const wagers = [
    { ...wager, code: "A", variables: { act: "a sound check" } },
    { ...wager, code: "B", variables: { action: "Check the lights" } },
    { ...wager, code: "C", constructor: "USING", variables: { act: "Play", means: "a pick" } },
    { ...wager, code: "D", constructor: "USING", variables: { act: "Play", condition: "a partner" } },
    { ...wager, code: "E", variables: { verb: "Record the take" } },
    { ...wager, code: "F", constructor: "USING", variables: { verb: "Play", condition: "a partner" } },
  ];
  const start = { ...createEmptyAppState(), wagers };
  const { day } = commitAndPrepareNight(start, () => true);
  for (const entry of Object.values(day.wagers)) entry.side = "B";
  const next = flip({ state: { ...start, day }, temporary: true }, ...wagers.map(() => true));
  const restored = parseBackup(makeBackup(next.state));
  assert.deepEqual(restored, next.state);
  const expected = [
    "Do not do a sound check", "Do not check the lights", "Play without using a pick", "Play without a partner",
    "I will not record the take", "I will play without a partner",
  ];
  assert.deepEqual(wagers.map(({ code }) => readSide(restored.ledger[0].definitions[code], "B").text), expected);
  assert.deepEqual(wagers.map(({ code }) => readSide(restored.day.wagers[code].definition, "B").text), expected);
});

test("legacy sides and entries without definitions round-trip through a backup", () => {
  const state = migrateLegacyState({
    wagers: JSON.stringify([{ code: "R", type: "NOT", name: "Scope", a: "First", b: "Second" }]),
    ledger: JSON.stringify([first]),
    day: JSON.stringify({ day: 2, wagers: { R: { mode: "C", side: "B" } } }),
    nextNull: JSON.stringify({ R: true }),
  });
  assert.equal(state.wagers[0].needsRebind, true);
  assert.deepEqual(state.day.wagers.R.definition.legacySides, { A: "First", B: "Second" });
  assert.equal(state.ledger[0].definitions, undefined);
  assert.deepEqual(parseBackup(makeBackup(state)), state);
});

test("restore rejects unknown formats, incomplete files and data that hydration would alter", async () => {
  const skipped = flip(saveState(session(), (s) => ({ ...s, nextNull: { R: true } })));
  const pending = flip(saveState(skipped, (s) => ({ ...s, pendingReveal: null })), false, false);
  const file = JSON.parse(makeBackup(pending.state));
  for (const invalid of ["ATDU ledger", "{", "null", pending.raw, JSON.stringify({ ...file, version: 2 })]) {
    assert.throws(() => parseBackup(invalid));
  }
  const mutations = [
    (s) => { s.version++; },
    (s) => { s.revision = -1; },
    (s) => { s.wagers[0].scope = " Leading space"; },
    (s) => { s.wagers[0].revision = Number.MAX_SAFE_INTEGER + 1; },
    (s) => { s.wagers.push(s.wagers[0]); },
    (s) => { s.ledger[1].entries.R.side = "A"; },
    (s) => { s.ledger[1].definitions.R.code = "Z"; },
    (s) => { s.ledger[0].entries.R.mode = "O"; s.day.wagers.R.reference = "L"; },
    (s) => { Object.assign(s.day.wagers.R, { seed: true, reference: null, referenceSide: null }); },
    (s) => { s.day.wagers.R.referenceSide = "B"; s.day.wagers.R.side = "A"; },
    (s) => { s.day.wagers.R.nulled = true; },
    (s) => { Object.assign(s.day.wagers.R, { seed: true, side: null, reference: null, referenceSide: null }); },
    (s) => { delete s.day.wagers.R.definition; },
    (s) => { s.nextNull.Q = true; },
    (s) => { s.pendingReveal.closingDay = 1; },
    (s) => { delete s.pendingReveal; },
    (s) => { s.restoreRevision = 7; },
  ];
  for (const mutate of mutations) {
    const state = structuredClone(file.state);
    mutate(state);
    assert.throws(() => parseBackup(JSON.stringify({ ...file, state })));
    assert.throws(() => makeBackup(state));
  }
  await assert.rejects(restoreState(session(), file.state), /requires storage/);
  await assert.rejects(restoreState({ state: file.state }, { ...file.state, pendingReveal: false }), /Invalid backup/);
});

test("a reset remains visible after later edits and reloads but its marker stays out of the backup", (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  });
  const reset = saveState(session(), createEmptyAppState);
  assert.equal(reset.restoreRevision, 1);
  const edit = saveState(reset, (s) => ({ ...s, wagers: [wager] }));
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => edit.raw } });
  const reloaded = readState();
  assert.equal(reloaded.restoreRevision, 1);
  assert.equal(reloaded.state.revision, 2);
  assert.deepEqual(reloaded.state, edit.state);
  assert.doesNotMatch(makeBackup(reloaded.state), /restoreRevision/);
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  PI_MAX, PI_MIN, applyEntry, commitAndPrepareNight, commitDay, entryFromWager,
  exportText, flipDay, flipWager, invert, memory, nextDayNumber, notation,
  piTheory, prepareDay, reconciled, simulate, unresolvedCount,
} from "../src/engine.js";
import {
  APP_STATE_VERSION, STORAGE_KEYS, WAGER_STRUCTURES, createEmptyAppState, deriveSides, hydrateAppState, readSide,
  hydrateDay, hydrateLedger, hydrateNextNull, hydrateWagers, migrateLegacyState,
  normalizeAuthoredText, parseLegacySides, parseStored, sameWagerDefinition,
  snapshotDay, snapshotWager, updateWager, validateWagerDraft,
} from "../src/model.js";

const makeWager = (code = "W1", revision = 1) => ({
  code,
  scope: `Scope ${code}`,
  constructor: "NOT",
  variables: { act: `act ${code}` },
  revision,
  retired: false,
});

const ledger = [
  { day: 1, date: "2026-01-01T00:00:00.000Z", entries: { W1: { mode: "C", side: "A" }, W2: { mode: "C", side: "B" } } },
  { day: 2, date: "2026-01-02T00:00:00.000Z", entries: { W1: { mode: "O", side: "B" }, W2: { null: true } } },
];

function tosses(...values) {
  let index = 0;
  const toss = () => {
    assert.ok(index < values.length, "unexpected toss");
    return values[index++];
  };
  toss.count = () => index;
  return toss;
}

test("inversion is binary, symmetric, and closed", () => {
  assert.equal(invert("A"), "B");
  assert.equal(invert("B"), "A");
  for (const side of ["A", "B"]) assert.equal(invert(invert(side)), side);
  assert.throws(() => invert("preferred"), /Side must be A or B/);
});

test("Ledger entries retain only channel and Side", () => {
  for (const [mode, side, expected] of [["O", "A", "HA"], ["O", "B", "HB"], ["C", "A", "TA"], ["C", "B", "TB"]]) {
    const entry = entryFromWager({ mode, side, nulled: false });
    assert.deepEqual(entry, { mode, side });
    assert.equal(notation(entry), expected);
  }
});

test("memory follows channel while Null changes nothing", () => {
  assert.deepEqual(memory(ledger, "W1"), { L: "B", K: "A" });
  assert.deepEqual(memory(ledger, "W2"), { L: "B", K: "B" });
  const start = { L: "A", K: "B" };
  assert.deepEqual(applyEntry(start, { mode: "O", side: "B" }), { L: "B", K: "B" });
  assert.deepEqual(applyEntry(start, { mode: "C", side: "A" }), { L: "A", K: "A" });
  assert.deepEqual(applyEntry(start, { null: true }), start);
  assert.equal(notation({ null: true }), "∅");
});

test("first Constrained remains C without inventing history", () => {
  const toss = tosses(false);
  assert.deepEqual(flipWager({ L: "A", K: null }, toss), {
    mode: "C", side: null, seed: true, reference: null, referenceSide: null,
  });
  assert.equal(toss.count(), 1);
});

test("initialized Constrained events select either memory fairly and invert it", () => {
  for (const L of ["A", "B"]) for (const K of ["A", "B"]) {
    assert.equal(flipWager({ L, K }, tosses(false, true)).side, invert(L));
    assert.equal(flipWager({ L, K }, tosses(false, false)).side, invert(K));
  }
});

test("equal counts and the same last entry can give different next sides", () => {
  const nextC = (sequence) => {
    const records = sequence.map(([mode, side]) => ({ entries: { W: { mode, side } } }));
    const mem = memory(records, "W");
    return [true, false].map((last) => flipWager(mem, tosses(false, last)).side);
  };
  assert.deepEqual(nextC(["CA", "OB", "CA", "CB", "OA"]), ["B", "A"]);
  assert.deepEqual(nextC(["CA", "CB", "CA", "OB", "OA"]), ["B", "B"]);
});

test("each Wager consumes independent Coin tosses", () => {
  const toss = tosses(true, false, true);
  const day = flipDay(["W1", "W2"], ledger, toss);
  assert.equal(day.W1.mode, "O");
  assert.equal(day.W2.mode, "C");
  assert.equal(day.W2.reference, "L");
  assert.equal(toss.count(), 3);
});

test("pre-Coin Null bypasses both processes and never changes memory", () => {
  const toss = tosses(true);
  const wagers = prepareDay(["W1", "W2"], ledger, ["W2"], toss);
  assert.equal(toss.count(), 1);
  assert.equal(wagers.W2.predeclared, true);
  assert.equal(wagers.W2.mode, null);
  wagers.W1.side = "A";
  const recorded = commitDay({ day: 3, date: "", wagers }, ledger);
  assert.deepEqual(recorded.at(-1).entries.W2, { null: true });
  assert.deepEqual(memory(recorded, "W2"), memory(ledger, "W2"));
});

test("all five structures derive two readings from one set of terms", () => {
  assert.equal(WAGER_STRUCTURES.length, 5);
  const examples = [
    ["NOT", { verb: "Abstain" }, "I will abstain", "I will not abstain"],
    ["NOT", { verb: "Do the dishes" }, "I will do the dishes", "I will not do the dishes"],
    ["NOT", { verb: "DJ the event" }, "I will DJ the event", "I will not DJ the event"],
    ["NOT", { verb: "FaceTime Lee" }, "I will FaceTime Lee", "I will not FaceTime Lee"],
    ["BIFURCATION", { verb: "Send the PDF", routeA: "the portal", routeB: "Alex" },
      "I will send the PDF through the portal", "I will send the PDF through Alex"],
    ["BIFURCATION", { result: "Send the PDF", routeA: "the portal", routeB: "Alex" },
      "I will send the PDF via the portal", "I will send the PDF via Alex"],
    ["ASYMPTOTE", { verb: "read for", reference: "an hour" }, "I will read for at most an hour", "I will read for at least an hour"],
    ["ASYMPTOTE", { verb: "Take", reference: "three photos" }, "I will take at most three photos", "I will take at least three photos"],
    ["PRECEDENCE", { verb: "Set up", anchor: "10 AM" }, "I will set up before 10 AM", "I will set up after 10 AM"],
    ["USING", { verb: "Rehearse", condition: "a partner" }, "I will rehearse with a partner", "I will rehearse without a partner"],
  ];
  for (const [constructor, variables, a, b] of examples) {
    const { wager } = validateWagerDraft({ code: "X", scope: "One occasion", constructor, ...variables });
    assert.deepEqual(wager.variables, variables);
    const saved = snapshotWager(wager);
    assert.deepEqual(["A", "B"].map((side) => readSide(saved, side).text), [a, b]);
  }
});

test("previous instructions retain their operators", () => {
  assert.deepEqual(deriveSides({ constructor: "NOT", variables: { action: "x" } }), { a: "x", b: "DO NOT x" });
  assert.deepEqual(deriveSides({ constructor: "BIFURCATION", variables: { consequence: "x", routeA: "y", routeB: "z" } }), { a: "x THROUGH y", b: "x THROUGH z" });
  assert.deepEqual(deriveSides({ constructor: "ASYMPTOTE", variables: { measure: "x", reference: "y" } }), { a: "x AT MOST y", b: "x AT LEAST y" });
  assert.deepEqual(deriveSides({ constructor: "PRECEDENCE", variables: { act: "x", anchor: "y" } }), { a: "x BEFORE y", b: "x AFTER y" });
  assert.deepEqual(deriveSides({ constructor: "USING", variables: { act: "x", condition: "y" } }), { a: "x WITH y", b: "x WITHOUT y" });
});

test("earlier activity and instrument wagers retain the original wording in history", () => {
  assert.deepEqual(deriveSides({ constructor: "NOT", variables: { act: "x" } }), { a: "DO x", b: "DO NOT DO x" });
  assert.deepEqual(deriveSides({ constructor: "USING", variables: { act: "x", means: "y" } }), { a: "x USING y", b: "x WITHOUT USING y" });
  const draft = { code: "M", scope: "In rehearsal", constructor: "USING" };
  assert.deepEqual(Object.keys(validateWagerDraft({ ...draft, means: "" }).errors), ["act", "means"]);
  const { wager } = validateWagerDraft({ ...draft, act: "Play   the piece", means: "a metronome", anchor: "discard" });
  assert.deepEqual(wager.variables, { act: "Play the piece", means: "a metronome" });
  const before = { ...createEmptyAppState(), wagers: [wager] };
  const { day } = commitAndPrepareNight(before, tosses(false));
  day.wagers.M.side = "A";
  const next = commitAndPrepareNight({ ...before, day }, tosses(false, true));
  const edited = { ...wager, variables: { act: "Count the beats", means: "a timer" }, revision: 2 };
  const saved = hydrateAppState({ ...before, ...next, wagers: [edited] });
  assert.equal(saved.day.wagers.M.side, "B");
  assert.equal(readSide(saved.day.wagers.M.definition, "B").text, "Play the piece without using a metronome");
  assert.equal(readSide(saved.ledger[0].definitions.M, "A").text, "Play the piece using a metronome");
  assert.match(exportText(saved.wagers, saved.ledger), /B: Count the beats without using a timer/);
});

test("canonical validation normalizes identity and rejects an invalid contrast", () => {
  const route = validateWagerDraft({
    code: " r1! ", scope: " bounded   scope ", constructor: "BIFURCATION",
    consequence: "shared consequence", routeA: "first route", routeB: "second route",
  });
  assert.equal(route.valid, true);
  assert.deepEqual(route.wager, {
    code: "R1", scope: "bounded scope", constructor: "BIFURCATION",
    variables: { consequence: "shared consequence", routeA: "first route", routeB: "second route" },
    revision: 1, retired: false,
  });
  assert.equal("a" in route.wager, false);
  assert.equal("b" in route.wager, false);
  const invalid = validateWagerDraft({ ...route.wager, code: "R2", variables: { consequence: "x", routeA: "same", routeB: " SAME " } });
  assert.equal(invalid.valid, false);
  assert.match(invalid.errors.routeA, /two different routes/);
  assert.equal(normalizeAuthoredText(" x\u0000  y "), "x y");
});

test("legacy grammar is parsed losslessly and malformed pairs are quarantined", () => {
  assert.deepEqual(parseLegacySides("NOT", "DO x", "DO NOT DO x"), { act: "x" });
  assert.deepEqual(parseLegacySides("ASYMPTOTE", "x AT MOST y", "x AT LEAST y"), { measure: "x", reference: "y" });
  const migrated = hydrateWagers([
    { code: "LX", name: "Legacy", type: "NOT", a: "DO x", b: "DO NOT DO x" },
    { code: "L2", name: "Legacy two", type: "NOT", a: "A", b: "B" },
  ]);
  assert.deepEqual(migrated[0].variables, { act: "x" });
  assert.equal(migrated[1].needsRebind, true);
  assert.deepEqual(deriveSides(migrated[1]), { a: "A", b: "B" });
});

test("a long shared action cannot obscure or truncate the difference between sides", () => {
  const x = "a".repeat(72);
  const a = `${x} THROUGH east`;
  const b = `${x} THROUGH west`;
  const [route, earlier] = hydrateWagers([
    { code: "R", name: "Route", type: "BIFURCATION", a, b },
    { code: "H", name: "Earlier", type: "NOT", a: `DO ${x}b`, b: `DO NOT DO ${x}b` },
  ]);
  assert.deepEqual(deriveSides(snapshotWager(route)), { a, b });
  assert.equal(earlier.needsRebind, true);
  assert.equal(readSide(snapshotWager(earlier), "B").text, `DO NOT DO ${x}b`);
  const expanded = { code: "S", scope: "At home", constructor: "NOT", variables: { verb: "ﬃ".repeat(24) + "b" } };
  assert.equal(validateWagerDraft(expanded).wager, null);
  assert.throws(() => snapshotWager(expanded), /invalid Wager/);
});

test("v2 keys migrate into one valid v3 state", () => {
  const state = migrateLegacyState({
    wagers: JSON.stringify([makeWager("W1")]),
    ledger: JSON.stringify(ledger),
    day: null,
    nextNull: JSON.stringify({ W1: true, XX: true }),
  });
  assert.equal(state.version, APP_STATE_VERSION);
  assert.equal(state.wagers.length, 1);
  assert.deepEqual(state.nextNull, { W1: true });
  assert.deepEqual(STORAGE_KEYS, {
    state: "atdu3-state", legacyWagers: "atdu2-w", legacyLedger: "atdu2-l",
    legacyDay: "atdu2-d", legacyNextNull: "atdu2-n",
  });
});

test("AppState hydration preserves a pending fixed reveal receipt", () => {
  const definition = snapshotWager(makeWager("W1"));
  const state = hydrateAppState({
    ...createEmptyAppState(),
    day: { day: 3, date: "", wagers: { W1: { mode: "O", side: null, seed: false, reference: null, referenceSide: null, nulled: false, definition } } },
    pendingReveal: { day: 3, closingDay: 2 },
    ledger,
    wagers: [makeWager("W1")],
  });
  assert.deepEqual(state.pendingReveal, { day: 3, closingDay: 2 });
  assert.equal(hydrateAppState({ ...state, pendingReveal: { day: 4, closingDay: 2 } }).pendingReveal, null);
});

test("nightly transaction records, generates, snapshots, and receipts once", () => {
  const wagers = [makeWager("W1"), makeWager("W2")];
  const today = { day: 3, date: "", wagers: {
    W1: { mode: "O", side: "A", nulled: false, definition: snapshotWager(wagers[0]) },
    W2: { mode: "C", side: "B", nulled: false, definition: snapshotWager(wagers[1]) },
  } };
  const toss = tosses(true);
  const night = commitAndPrepareNight({ wagers, ledger, day: today, nextNull: { W2: true } }, toss, () => "fixed");
  assert.equal(toss.count(), 1);
  assert.equal(night.ledger.at(-1).day, 3);
  assert.equal(night.day.day, 4);
  assert.equal(night.day.date, "fixed");
  assert.equal(night.day.wagers.W2.predeclared, true);
  assert.deepEqual(night.pendingReveal, { day: 4, closingDay: 3 });
  assert.equal("a" in night.day.wagers.W1.definition, false);
  assert.equal("variables" in night.day.wagers.W1.definition, true);
});

test("legacy active Wagers cannot enter a new Coin event", () => {
  const legacy = hydrateWagers([{ code: "LX", name: "Legacy", type: "NOT", a: "A", b: "B" }]);
  assert.throws(() => commitAndPrepareNight({ wagers: legacy, ledger: [], day: null, nextNull: {} }), /Rebind legacy/);
});

test("Day snapshots and Ledger records retain historical definitions", () => {
  const revision1 = makeWager("W1", 1);
  const day = snapshotDay({ day: 1, date: "", wagers: { W1: { mode: "O", side: "A", nulled: false } } }, [revision1]);
  const revision2 = { ...revision1, scope: "Changed scope", variables: { act: "changed" }, revision: 2 };
  assert.deepEqual(day.wagers.W1.definition, snapshotWager(revision1));
  assert.notDeepEqual(day.wagers.W1.definition, snapshotWager(revision2));
  const recorded = commitDay(day, []);
  revision1.variables.act = "mutated";
  assert.equal(recorded[0].definitions.W1.variables.act, "act W1");
});

test("definition equality ignores lifecycle metadata but not meaning", () => {
  const base = makeWager("W1");
  assert.equal(sameWagerDefinition(base, { ...base, revision: 9, retired: true }), true);
  assert.equal(sameWagerDefinition(base, { ...base, scope: "changed" }), false);
  assert.deepEqual(updateWager([base], "W1", { code: "XX", scope: "changed" })[0].code, "W1");
});

test("hydration rejects incoherent Days and keeps Ledger chronological", () => {
  assert.equal(hydrateDay({ day: 2, wagers: { X: { mode: "C", side: "A", reference: "L", referenceSide: "A" } } }), null);
  assert.equal(hydrateDay({ day: 2, wagers: { X: { predeclared: true, nulled: false } } }), null);
  const records = hydrateLedger([
    { day: 3, entries: { X: { mode: "O", side: "A" } } },
    { day: 1, entries: { X: { null: true } } },
    { day: 3, entries: { X: { mode: "C", side: "B" } } },
  ]);
  assert.deepEqual(records.map(({ day }) => day), [1, 3]);
  assert.deepEqual(hydrateNextNull({ W1: true, W2: false, W3: "true" }), { W1: true });
});

test("append-only and input guards hold at every boundary", () => {
  const unresolved = { day: 3, date: "", wagers: { W1: { mode: "O", side: null, nulled: false } } };
  assert.equal(reconciled(unresolved), false);
  assert.equal(unresolvedCount(unresolved), 1);
  assert.throws(() => commitDay(unresolved, ledger), /unresolved Wager/);
  assert.throws(() => commitDay({ ...unresolved, day: 2, wagers: { W1: { mode: "O", side: "A" } } }, ledger), /ascending order/);
  assert.throws(() => flipDay(["W1", "W1"], ledger), /unique/);
  assert.throws(() => prepareDay(["W1"], ledger, ["W2"]), /identify a Wager/);
  assert.throws(() => flipWager({ L: null, K: "A" }), /Invalid Wager memory/);
});

test("twenty Wagers remain independent and bounded", () => {
  const codes = Array.from({ length: 20 }, (_, index) => `W${index}`);
  const toss = tosses(...Array(20).fill(true));
  const day = flipDay(codes, [], toss);
  assert.equal(Object.keys(day).length, 20);
  assert.equal(toss.count(), 20);
});

test("simulation and convergence bounds remain unchanged", () => {
  assert.equal(piTheory(0), PI_MIN);
  assert.equal(piTheory(0.5), 0.5);
  assert.equal(piTheory(1), PI_MAX);
  assert.throws(() => simulate(1.1, 10), /between 0 and 1/);
  assert.throws(() => simulate(NaN, 10), /between 0 and 1/);
  assert.throws(() => simulate(0.5, 0), /positive integer/);
});

test("a simulation draws only for the available choice or the second flip", () => {
  const draws = tosses(0.7, 0.1, 0.2, 0.8, 0.6, 0.9, 0.8, 0.1);
  assert.deepEqual(simulate(0.5, 4, draws), [
    { t: 1, mode: "C", reference: null, side: "A", pi: 1 },
    { t: 2, mode: "O", reference: null, side: "B", pi: 1 / 2 },
    { t: 3, mode: "C", reference: "K", side: "B", pi: 1 / 3 },
    { t: 4, mode: "C", reference: "L", side: "A", pi: 1 / 2 },
  ]);
  assert.equal(draws.count(), 8);
});

test("the formulas in the editor and Rules use the same words as the preview", () => {
  for (const { key, readings, terms } of WAGER_STRUCTURES) {
    const variables = Object.fromEntries(terms.map(({ name, symbol }) => [name, symbol]));
    const wager = { constructor: key, variables };
    assert.deepEqual(readings, ["A", "B"].map((side) => readSide(wager, side).text));
  }
});

test("readings keep the original words and use sentence case for the operator", () => {
  const cases = [
    ["NOT", { action: "Print the PDF" }, "Print the PDF", "Do not print the PDF"],
    ["NOT", { action: "DJ the event" }, "DJ the event", "Do not DJ the event"],
    ["NOT", { action: "Do the dishes" }, "Do the dishes", "Do not do the dishes"],
    ["NOT", { act: "a CPR drill" }, "Do a CPR drill", "Do not do a CPR drill"],
    ["BIFURCATION", { consequence: "Send the PDF", routeA: "Alex", routeB: "the office" }, "Send the PDF through Alex", "Send the PDF through the office"],
    ["ASYMPTOTE", { measure: "Wait", reference: "an hour" }, "Wait at most an hour", "Wait at least an hour"],
    ["ASYMPTOTE", { measure: "Take", reference: "three photos" }, "Take at most three photos", "Take at least three photos"],
    ["PRECEDENCE", { act: "Set up", anchor: "10 AM" }, "Set up before 10 AM", "Set up after 10 AM"],
    ["USING", { act: "Open the PDF", means: "Preview" }, "Open the PDF using Preview", "Open the PDF without using Preview"],
    ["USING", { act: "Read", condition: "background music" }, "Read with background music", "Read without background music"],
    ["USING", { act: "Rehearse", condition: "a partner" }, "Rehearse with a partner", "Rehearse without a partner"],
  ];
  for (const [constructor, variables, a, b] of cases) {
    const wager = { constructor, variables };
    assert.equal(readSide(wager, "A").text, a);
    assert.equal(readSide(wager, "B").text, b);
  }
  const legacy = { legacySides: { A: "LEAVE AS IS", B: "Mixed Case" } };
  assert.deepEqual(readSide(legacy, "A"), { text: "LEAVE AS IS" });
  assert.deepEqual(readSide(legacy, "B"), { text: "Mixed Case" });
});

test("export derives readings and lists newest days first", () => {
  const text = exportText([makeWager("W1")], [...ledger, { day: 3, date: "", entries: { W1: { mode: "O", side: "A" }, HX: { null: true } } }]);
  assert.match(text, /A: Do act W1/);
  assert.match(text, /B: Do not do act W1/);
  assert.match(text, /W1 HA/);
  assert.match(text, /H = Heads +T = Tails +A\/B = Side +∅ = Void/);
  assert.ok(text.indexOf("003") < text.indexOf("002"));
  assert.match(text, /HX ∅/);
  assert.equal(nextDayNumber(ledger, { day: 8 }), 9);
  assert.deepEqual(parseStored("broken", []), []);
});

test("a ledger export includes each recorded revision once and leaves unknown wording unresolved", () => {
  const first = { ...makeWager("M"), variables: { action: "Check the map" } };
  const current = { ...first, revision: 2, variables: { verb: "Draw the route" } };
  const record = (day, wager) => ({
    day, date: "", entries: { M: { mode: "O", side: "B" } },
    definitions: wager && { M: snapshotWager(wager) },
  });
  const text = exportText([current], [record(1), record(2, first), record(3, first), record(4, current)]);
  assert.equal(text.match(/B: I will not draw the route/g).length, 1);
  assert.equal(text.match(/B: Do not check the map/g).length, 1);
  assert.match(text, /004 +M HB r2\n +003 +M HB r1\n +002 +M HB r1\n +001 +M HB\n/);
  assert.doesNotMatch(exportText([current], [record(4, current)]), /Earlier revisions/);
});

export const APP_STATE_VERSION = 3;
export const WAGER_LEAD = "I will";

export const STORAGE_KEYS = Object.freeze({
  state: "atdu3-state",
  legacyWagers: "atdu2-w",
  legacyLedger: "atdu2-l",
  legacyDay: "atdu2-d",
  legacyNextNull: "atdu2-n",
});

// Field order gives each term its letter. Read the symbolic pair through
// the same grammar as a saved wager, without putting examples in the draft.
function structure(key, label, fields) {
  const terms = fields.map(([name, label, example, required], i) =>
    Object.freeze({ name, label, example, required, symbol: "XYZ"[i] }));
  const symbols = Object.fromEntries(terms.map(({ name, symbol }) => [name, symbol]));
  const readings = ["A", "B"].map((side) => joinTerms(sideTerms(key, symbols, side)));
  return Object.freeze({ key, label, terms: Object.freeze(terms), readings: Object.freeze(readings) });
}

// Lowercase a sentence initial after “I will”. Keep mixed case and
// initialisms intact, and retain the old rule for earlier instructions.
function inlineVerb(phrase, instruction = false) {
  const initial = instruction ? /^[A-Z](?=[a-z])/ : /^[A-Z](?=[a-z]+\b)/;
  return phrase.replace(initial, (letter) => letter.toLowerCase());
}

// X is always a verb phrase. Its saved field identifies the wording so
// an earlier instruction or a route through Y keeps its original reading.
const route = ["BIFURCATION", "Route", "consequence", "Enter the hall",
  ["routeA", "First route", "the east door", "Enter the first route."],
  ["routeB", "Second route", "the west door", "Enter the second route."],
];

const forms = [
  ["NOT", "Enactment", "action", "Open the window"],
  route,
  ["ASYMPTOTE", "Range", "measure", "Wait for",
    ["reference", "Amount", "10 minutes", "Enter an amount."],
  ],
  ["PRECEDENCE", "Precedence", "act", "Make the call",
    ["anchor", "Time or event", "lunch", "Enter a time or event."],
  ],
  ["USING", "With/Without", "act", "Read",
    ["condition", "With or without what?", "background music", "Enter what to include or leave out."],
  ],
];

function actionForm([key, label, previous, example, ...terms], field) {
  const action = [field, "Action", field === previous ? example : inlineVerb(example), "Enter an action."];
  return structure(key, label, [action, ...terms]);
}

export const WAGER_STRUCTURES = Object.freeze(forms.map((form) => actionForm(form, form === route ? "result" : "verb")));
const through = actionForm(route, "verb");
const instructions = new Map(forms.map((form) => [form[0], actionForm(form, form[2])]));

// Earlier wagers supplied a noun after “Do” or a means after “using”.
// Their saved fields identify the original wording, including in the editor.
const activity = structure("NOT", "Enactment", [
  ["act", "Activity", "a test run", "Enter an activity."],
]);
const instrument = structure("USING", "With/Without", [
  ["act", "Action", "Draw a circle", "Enter an action."],
  ["means", "What to use", "a compass", "Enter what to use."],
]);

export const TEXT_LIMITS = Object.freeze({ code: 2, scope: 72, situation: 72, term: 72, side: 168 });
const CONSTRUCTORS = new Map(WAGER_STRUCTURES.map((item) => [item.key, item]));

function isRecord(value) { return Boolean(value) && typeof value === "object" && !Array.isArray(value); }
function positiveInteger(value, fallback = 1) { return Number.isInteger(value) && value > 0 ? value : fallback; }
function nonNegativeInteger(value, fallback = 0) { return Number.isInteger(value) && value >= 0 ? value : fallback; }

export function normalizeCode(value) {
  return String(value ?? "").normalize("NFKC").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, TEXT_LIMITS.code);
}

function storedCode(value) {
  const normalized = String(value ?? "").normalize("NFKC").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return normalized.length >= 1 && normalized.length <= TEXT_LIMITS.code ? normalized : "";
}

export function normalizeAuthoredText(value) {
  return String(value ?? "").normalize("NFKC")
    .replace(/\p{Cc}/gu, (control) => control.charCodeAt(0) <= 127 ? " " : control)
    .replace(/\s+/gu, " ").trim();
}

function constructorOf(value) {
  if (typeof value?.constructor === "string") return value.constructor;
  return typeof value?.type === "string" ? value.type : "";
}
function variablesOf(value) { return isRecord(value?.variables) ? value.variables : isRecord(value?.schema) ? value.schema : {}; }

export function structureFor(draft) {
  const key = constructorOf(draft);
  const source = variablesOf(draft);
  const has = (name) => (source[name] ?? draft[name]) != null;
  if (key === "NOT" && has("act")) return activity;
  if (key === "USING" && has("means")) return instrument;
  if (key === "BIFURCATION" && has("verb")) return through;
  const previous = instructions.get(key);
  if (previous && has(previous.terms[0].name)) return previous;
  return CONSTRUCTORS.get(key);
}

export function variablesFromDraft(draft) {
  const structure = structureFor(draft);
  const source = variablesOf(draft);
  const variables = {};
  for (const { name } of structure?.terms ?? []) {
    // Early Range drafts called the reference "boundary".
    variables[name] = normalizeAuthoredText(name === "reference"
      ? source.reference ?? source.boundary ?? draft.reference ?? draft.boundary
      : source[name] ?? draft[name]);
  }
  return variables;
}

export const schemaFromDraft = variablesFromDraft;

function sideTerms(type, v, side) {
  const b = side === "B";
  const verb = v.verb ?? v.result;
  const action = verb != null
    ? { lead: WAGER_LEAD, left: inlineVerb(verb) }
    : { left: v.act ?? v.measure ?? v.consequence };
  switch (type) {
    case "NOT":
      if (v.act != null) return { operator: b ? "Do not do" : "Do", right: v.act, symbol: "X" };
      if (v.action != null) return { operator: b ? "Do not" : "", right: b ? inlineVerb(v.action, true) : v.action, symbol: "X" };
      return { lead: WAGER_LEAD, operator: b ? "not" : "", right: action.left, symbol: "X" };
    case "BIFURCATION": return { ...action, operator: v.result != null ? "via" : "through", right: b ? v.routeB : v.routeA, symbol: b ? "Z" : "Y" };
    case "ASYMPTOTE": return { ...action, operator: b ? "at least" : "at most", right: v.reference, symbol: "Y" };
    case "PRECEDENCE": return { ...action, operator: b ? "after" : "before", right: v.anchor, symbol: "Y" };
    case "USING":
      if (v.means != null) return { ...action, operator: b ? "without using" : "using", right: v.means, symbol: "Y" };
      return { ...action, operator: b ? "without" : "with", right: v.condition, symbol: "Y" };
    default: return {};
  }
}

function joinTerms({ lead, left, operator, right }, canonical = false) {
  if (left === "" || !right) return "";
  const fixed = (word) => canonical ? word?.toUpperCase() : word;
  return [fixed(lead), left, fixed(operator), right].filter(Boolean).join(" ");
}

export function readSide(definition, side) {
  if (isRecord(definition?.legacySides)) return { text: normalizeAuthoredText(definition.legacySides[side]) };
  const terms = sideTerms(constructorOf(definition), variablesFromDraft(definition), side);
  return { ...terms, text: joinTerms(terms) };
}

function canonicalSides(type, variables) {
  return {
    a: joinTerms(sideTerms(type, variables, "A"), true),
    b: joinTerms(sideTerms(type, variables, "B"), true),
  };
}

export function deriveSides(definition) {
  if (isRecord(definition?.legacySides)) return { a: readSide(definition, "A").text, b: readSide(definition, "B").text };
  return canonicalSides(constructorOf(definition), variablesFromDraft(definition));
}

export const generatedSides = deriveSides;

export function validateWagerDraft(draft, existingCodes = [], originalCode = null) {
  const code = normalizeCode(draft?.code);
  const scope = normalizeAuthoredText(draft?.scope ?? draft?.name);
  const constructor = constructorOf(draft);
  const variables = variablesFromDraft({ ...draft, constructor });
  const errors = {};
  if (!code) errors.code = "Enter a code.";
  if (code && code !== normalizeCode(originalCode) && existingCodes.some((candidate) => normalizeCode(candidate) === code)) errors.code = "That code is already in use.";
  if (!scope) errors.scope = "Specify when the wager applies.";
  const structure = structureFor(draft);
  if (!structure) errors.constructor = "Choose a structure.";
  for (const { name, required } of structure?.terms ?? []) {
    if (!variables[name]) errors[name] = required;
  }
  if (variables.routeA && variables.routeB && variables.routeA.toLowerCase() === variables.routeB.toLowerCase()) {
    errors.routeA = "Use two different routes.";
    errors.routeB = errors.routeA;
  }
  const candidate = { code, scope, constructor, variables };
  // Unicode normalization can expand a field past the editor's maxLength.
  // Check the whole phrase before saving. A cut could change the wager.
  const overflow = {};
  for (const [key, text] of Object.entries({ scope, ...variables })) {
    const limit = key === "scope" ? TEXT_LIMITS.scope : TEXT_LIMITS.term;
    if (text.length > limit) overflow[key] = `${text.length} characters. The limit is ${limit}.`;
  }
  Object.assign(errors, overflow);
  const sides = canonicalSides(constructor, variables);
  if (sides.a.length > TEXT_LIMITS.side || sides.b.length > TEXT_LIMITS.side) errors.variables = `Each side can be up to ${TEXT_LIMITS.side} characters.`;
  const valid = Object.keys(errors).length === 0 && Boolean(sides.a && sides.b);
  return { valid, errors, overflow, candidate, sides, wager: valid ? { ...candidate, revision: 1, retired: false } : null };
}

function splitPair(a, aToken, b, bToken) {
  const aIndex = a.indexOf(aToken);
  const bIndex = b.indexOf(bToken);
  if (aIndex <= 0 || bIndex <= 0) return null;
  return { aLeft: a.slice(0, aIndex), bLeft: b.slice(0, bIndex), aRight: a.slice(aIndex + aToken.length), bRight: b.slice(bIndex + bToken.length) };
}

export function parseLegacySides(constructor, rawA, rawB) {
  const a = normalizeAuthoredText(rawA);
  const b = normalizeAuthoredText(rawB);
  if (!a || !b || a.toLowerCase() === b.toLowerCase()) return null;
  if (constructor === "NOT" && a.startsWith("DO ") && b.startsWith("DO NOT DO ")) {
    const act = a.slice(3);
    if (b === `DO NOT DO ${act}`) return { act };
  }
  if (constructor === "BIFURCATION") {
    const pair = splitPair(a, " THROUGH ", b, " THROUGH ");
    if (pair && pair.aLeft === pair.bLeft && pair.aRight !== pair.bRight) return { consequence: pair.aLeft, routeA: pair.aRight, routeB: pair.bRight };
  }
  if (constructor === "ASYMPTOTE") {
    const pair = splitPair(a, " AT MOST ", b, " AT LEAST ");
    if (pair && pair.aLeft === pair.bLeft && pair.aRight === pair.bRight) return { measure: pair.aLeft, reference: pair.aRight };
  }
  if (constructor === "PRECEDENCE") {
    const pair = splitPair(a, " BEFORE ", b, " AFTER ");
    if (pair && pair.aLeft === pair.bLeft && pair.aRight === pair.bRight) return { act: pair.aLeft, anchor: pair.aRight };
  }
  return null;
}

export function sanitizeWager(value) {
  if (!isRecord(value)) return null;
  const code = storedCode(value.code);
  const scope = normalizeAuthoredText(value.scope ?? value.name);
  const constructor = constructorOf(value);
  if (!code || !scope || !CONSTRUCTORS.has(constructor)) return null;
  const revision = positiveInteger(value.revision);
  const retired = value.retired === true;
  if (isRecord(value.variables) || isRecord(value.schema)) {
    const validation = validateWagerDraft({ code, scope, constructor, variables: variablesOf(value) });
    return validation.valid ? { ...validation.wager, revision, retired } : null;
  }
  const rawA = value.legacySides?.A ?? value.a;
  const rawB = value.legacySides?.B ?? value.b;
  const parsed = parseLegacySides(constructor, rawA, rawB);
  if (parsed && scope.length <= TEXT_LIMITS.scope && Object.values(parsed).every((term) => term.length <= TEXT_LIMITS.term)) {
    return { code, scope, constructor, variables: parsed, revision, retired };
  }
  const legacySides = { A: normalizeAuthoredText(rawA), B: normalizeAuthoredText(rawB) };
  if (!legacySides.A || !legacySides.B || legacySides.A.toLowerCase() === legacySides.B.toLowerCase()) return null;
  return { code, scope, constructor, legacySides, needsRebind: true, revision, retired };
}

function sanitizeDefinition(value, expectedCode) {
  if (!isRecord(value)) return null;
  // sanitizeWager already makes a fresh copy, including its terms.
  // Retirement belongs to the current wager, never to a recorded day.
  const definition = sanitizeWager({ ...value, code: expectedCode });
  if (definition) delete definition.retired;
  return definition;
}

function sanitizeEntry(value) {
  if (!isRecord(value)) return null;
  if (value.null === true) return { null: true };
  return ["O", "C"].includes(value.mode) && ["A", "B"].includes(value.side) ? { mode: value.mode, side: value.side } : null;
}

function sanitizeDayState(value, expectedCode) {
  if (!isRecord(value)) return null;
  const definition = value.definition ? sanitizeDefinition(value.definition, expectedCode) : null;
  if (value.definition && !definition) return null;
  if (value.predeclared === true) {
    if (value.nulled !== true) return null;
    return { mode: null, side: null, seed: false, reference: null, referenceSide: null, nulled: true, predeclared: true, ...(definition ? { definition } : {}) };
  }
  if (!["O", "C"].includes(value.mode)) return null;
  const side = ["A", "B"].includes(value.side) ? value.side : null;
  const seed = value.seed === true;
  if (value.mode === "O" && seed) return null;
  if (value.mode === "C" && !seed && !side) return null;
  const reference = ["L", "K"].includes(value.reference) ? value.reference : null;
  const referenceSide = ["A", "B"].includes(value.referenceSide) ? value.referenceSide : null;
  if (reference && (!referenceSide || !side || side === referenceSide)) return null;
  return { mode: value.mode, side, seed, reference, referenceSide, nulled: value.nulled === true, ...(definition ? { definition } : {}) };
}

export function parseStored(raw, fallback) { if (raw == null) return fallback; try { return JSON.parse(raw); } catch { return fallback; } }

export function hydrateWagers(value) {
  if (!Array.isArray(value)) return [];
  const byCode = new Map();
  value.forEach((candidate) => {
    const wager = sanitizeWager(candidate);
    if (!wager) return;
    const current = byCode.get(wager.code);
    if (!current || wager.revision > current.revision) byCode.set(wager.code, wager);
  });
  return [...byCode.values()];
}

export function hydrateLedger(value) {
  if (!Array.isArray(value)) return [];
  const byDay = new Map();
  value.forEach((candidate) => {
    if (!isRecord(candidate) || !Number.isInteger(candidate.day) || candidate.day < 1 || !isRecord(candidate.entries)) return;
    const entries = {};
    Object.entries(candidate.entries).forEach(([rawCode, rawEntry]) => {
      const code = storedCode(rawCode);
      const entry = sanitizeEntry(rawEntry);
      if (code && entry && !entries[code]) entries[code] = entry;
    });
    if (!Object.keys(entries).length || byDay.has(candidate.day)) return;
    const definitions = {};
    let invalidDefinition = false;
    if (isRecord(candidate.definitions)) Object.keys(entries).forEach((code) => {
      if (!Object.hasOwn(candidate.definitions, code)) return;
      const definition = sanitizeDefinition(candidate.definitions[code], code);
      if (definition) definitions[code] = definition;
      else invalidDefinition = true;
    });
    if (invalidDefinition) return;
    byDay.set(candidate.day, {
      day: candidate.day,
      date: typeof candidate.date === "string" ? candidate.date.slice(0, 64) : "",
      entries,
      ...(Object.keys(definitions).length ? { definitions } : {}),
    });
  });
  return [...byDay.values()].sort((left, right) => left.day - right.day);
}

export function hydrateDay(value) {
  if (!isRecord(value) || !Number.isInteger(value.day) || value.day < 1 || !isRecord(value.wagers)) return null;
  const wagers = {};
  for (const [rawCode, rawState] of Object.entries(value.wagers)) {
    const code = storedCode(rawCode);
    const state = sanitizeDayState(rawState, code);
    if (!code || !state || wagers[code]) return null;
    wagers[code] = state;
  }
  if (!Object.keys(wagers).length) return null;
  return { day: value.day, date: typeof value.date === "string" ? value.date.slice(0, 64) : "", wagers };
}

export function hydrateNextNull(value) {
  if (!isRecord(value)) return {};
  const hydrated = {};
  Object.entries(value).forEach(([rawCode, isNull]) => { const code = storedCode(rawCode); if (code && isNull === true) hydrated[code] = true; });
  return hydrated;
}

export function updateWager(wagers, code, changes) { return wagers.map((wager) => wager.code === code ? { ...wager, ...changes, code: wager.code } : wager); }

export function snapshotWager(wager) {
  const definition = sanitizeDefinition(wager, wager?.code);
  if (!definition) throw new TypeError("Cannot snapshot an invalid Wager");
  return definition;
}

export function sameWagerDefinition(left, right) {
  if (!left || !right) return false;
  const normalize = (value) => { const snapshot = snapshotWager(value); delete snapshot.revision; return snapshot; };
  return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));
}

export function snapshotDay(day, wagers) {
  if (!day) return null;
  const currentByCode = new Map(wagers.map((wager) => [wager.code, wager]));
  return {
    ...day,
    wagers: Object.fromEntries(Object.entries(day.wagers).map(([code, state]) => [
      code,
      state.definition || !currentByCode.has(code) ? state : { ...state, definition: snapshotWager(currentByCode.get(code)) },
    ])),
  };
}

function sanitizePendingReveal(value, day, ledger) {
  if (!isRecord(value) || !day || value.day !== day.day) return null;
  const closingDay = value.closingDay == null ? null : positiveInteger(value.closingDay, null);
  if (closingDay != null && !ledger.some((record) => record.day === closingDay)) return null;
  return { day: day.day, closingDay };
}

export function createEmptyAppState() {
  return { version: APP_STATE_VERSION, revision: 0, wagers: [], ledger: [], day: null, nextNull: {}, pendingReveal: null };
}

export function hydrateAppState(value) {
  if (!isRecord(value) || value.version !== APP_STATE_VERSION) return null;
  const wagers = hydrateWagers(value.wagers);
  const ledger = hydrateLedger(value.ledger);
  const day = snapshotDay(hydrateDay(value.day), wagers);
  const activeCodes = new Set(wagers.filter((wager) => !wager.retired).map((wager) => wager.code));
  const nextNull = Object.fromEntries(Object.entries(hydrateNextNull(value.nextNull)).filter(([code]) => activeCodes.has(code)));
  return {
    version: APP_STATE_VERSION,
    revision: nonNegativeInteger(value.revision),
    wagers,
    ledger,
    day,
    nextNull,
    pendingReveal: sanitizePendingReveal(value.pendingReveal, day, ledger),
  };
}

export function migrateLegacyState({ wagers, ledger, day, nextNull }) {
  return hydrateAppState({
    ...createEmptyAppState(),
    wagers: parseStored(wagers, []),
    ledger: parseStored(ledger, []),
    day: parseStored(day, null),
    nextNull: parseStored(nextNull, {}),
  });
}

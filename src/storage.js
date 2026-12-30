import {
  createEmptyAppState, hydrateAppState, migrateLegacyState, normalizeCode, parseStored, STORAGE_KEYS,
} from "./model.js";
import { memory } from "./engine.js";

const key = STORAGE_KEYS.state;

export function isEmptyState({ wagers, day, ledger }) {
  return !wagers.length && !day && !ledger.length;
}

// Hydration can supply missing fields in an older Day. It must never
// turn a supplied Side into a new choice or discard a recorded reference.
function checkDay(source, day, ledger) {
  if (source == null) return;
  if (!day || day.day <= ledger.at(-1)?.day) throw new Error("Invalid Day");
  for (const [key, original] of Object.entries(source.wagers)) {
    const code = normalizeCode(key);
    const bound = day.wagers[code];
    if (!bound?.definition || (original.definition?.code != null && normalizeCode(original.definition.code) !== code)) {
      throw new Error("Missing or mismatched definition");
    }
    for (const field of ["mode", "side", "reference", "referenceSide", "seed", "nulled"]) {
      if (original[field] != null && original[field] !== bound[field]) throw new Error("Invalid resolution");
    }
    if ((original.predeclared ?? false) !== (bound.predeclared ?? false)) throw new Error("Invalid Null");
  }
}

function checkLedger(source, ledger) {
  if (!Array.isArray(source) || source.length !== ledger.length) throw new Error("Invalid Ledger");
  for (const [i, { day, entries }] of ledger.entries()) {
    const record = source[i];
    if (record.day !== day || Object.keys(entries).length !== Object.keys(record.entries).length) {
      throw new Error("Invalid Ledger entry");
    }
    if (record.definitions == null) continue;
    if (typeof record.definitions !== "object" || Array.isArray(record.definitions)) throw new Error("Invalid definitions");
    for (const [code, definition] of Object.entries(record.definitions)) {
      if (!entries[code] || (definition.code != null && normalizeCode(definition.code) !== code)) {
        throw new Error("Mismatched definition");
      }
    }
  }
}

function checkAvailability(flags) {
  if (!flags || typeof flags !== "object" || Array.isArray(flags) ||
      Object.values(flags).some((flag) => typeof flag !== "boolean")) throw new Error("Invalid availability");
}

// The model also supports forgiving imports. Never silently discard part
// of a live save. Reads from storage validate the entire record. A local
// edit can reuse the verified, immutable prefix of the Ledger.
function checked(value, history = []) {
  if (history.length && !history.every((day, i) => day === value.ledger[i])) {
    throw new Error("Cannot replace a recorded Day");
  }
  const candidate = history.length ? { ...value, ledger: value.ledger.slice(history.length) } : value;
  const state = hydrateAppState(candidate);
  if (!state || !Number.isSafeInteger(state.revision) || state.revision !== value.revision ||
      !Array.isArray(value.wagers) || state.wagers.length !== value.wagers.length) throw new Error("Invalid ATDU state");
  checkAvailability(value.nextNull);

  const appended = candidate.ledger;
  checkLedger(appended, state.ledger);
  if (state.ledger[0]?.day <= history.at(-1)?.day) throw new Error("Invalid Ledger order");
  if (history.length) state.ledger = appended.length ? [...history, ...state.ledger] : history;

  checkDay(value.day, state.day, state.ledger);
  if (value.pendingReveal && (!state.pendingReveal ||
      value.pendingReveal.closingDay !== state.pendingReveal.closingDay)) throw new Error("Invalid Ticket");
  return state;
}

// A backup is a complete snapshot. Unlike migration, restoring one must
// never depend on filling in missing fields or discarding invalid data.
function matchesSnapshot(value, snapshot) {
  if (value === snapshot) return typeof value !== "number" || Number.isSafeInteger(value);
  if (!value || !snapshot || typeof value !== "object" || typeof snapshot !== "object" ||
      Array.isArray(value) !== Array.isArray(snapshot)) return false;
  const keys = Object.keys(snapshot);
  return keys.length === Object.keys(value).length &&
    keys.every((key) => Object.hasOwn(value, key) && matchesSnapshot(value[key], snapshot[key]));
}

function backupState(value) {
  const state = checked(value);
  if (!matchesSnapshot(value, state)) throw new Error("Invalid backup data");
  const closingDay = state.pendingReveal?.closingDay;
  if (closingDay != null && closingDay !== state.ledger.at(-1)?.day) throw new Error("Invalid closing Day");
  for (const [code, entry] of Object.entries(state.day?.wagers ?? {})) {
    if (state.pendingReveal && ((entry.side && (entry.mode === "O" || entry.seed)) ||
        (entry.nulled && !entry.predeclared))) throw new Error("Invalid pending result");
    if (entry.seed && memory(state.ledger, code).K) throw new Error("Invalid first C entry");
    // Older Days can lack a reference. When one is present it must
    // describe the recorded Side it points to.
    if (!entry.reference && !entry.referenceSide) continue;
    const prior = memory(state.ledger, code);
    if (entry.mode !== "C" || entry.seed || !prior.K || !entry.reference ||
        prior[entry.reference] !== entry.referenceSide) throw new Error("Invalid reference");
  }
  return state;
}

export function makeBackup(state) {
  return JSON.stringify({ format: "ATDU", version: 1, state: backupState(state) });
}

export function parseBackup(text) {
  const file = JSON.parse(text);
  if (file?.format !== "ATDU" || file.version !== 1) throw new Error("Unsupported backup");
  return backupState(file.state);
}

function cleared(revision) {
  return { raw: null, state: { ...createEmptyAppState(), revision } };
}

export function readState(previous) {
  const raw = localStorage.getItem(key);
  if (previous && previous.raw === raw) return previous;
  if (raw !== null) {
    const value = parseStored(raw, null);
    const state = checked(value);
    if (previous && state.revision < previous.state.revision) throw new Error("Older ATDU state");
    const { restoreRevision } = value;
    if (restoreRevision !== undefined && (!Number.isSafeInteger(restoreRevision) ||
        restoreRevision < 1 || restoreRevision > state.revision)) throw new Error("Invalid restore revision");
    return { raw, state, restoreRevision };
  }
  if (previous) return cleared(previous.state.revision);
  const { legacyWagers, legacyLedger, legacyDay, legacyNextNull } = STORAGE_KEYS;
  const legacy = {
    wagers: localStorage.getItem(legacyWagers),
    ledger: localStorage.getItem(legacyLedger),
    day: localStorage.getItem(legacyDay),
    nextNull: localStorage.getItem(legacyNextNull),
  };
  const state = migrateLegacyState(legacy);
  // Legacy reads are forgiving. Before establishing the authoritative
  // copy, make sure the old records survived the conversion.
  const wagers = JSON.parse(legacy.wagers ?? "[]");
  if (!Array.isArray(wagers) || wagers.length !== state.wagers.length) throw new Error("Invalid legacy Wagers");
  checkLedger(JSON.parse(legacy.ledger ?? "[]"), state.ledger);
  checkAvailability(JSON.parse(legacy.nextNull ?? "{}"));
  checkDay(JSON.parse(legacy.day), state.day, state.ledger);
  return { raw, state };
}

// Only the revision number lives here. A read/write transaction serializes
// tabs, even when the next tab's localStorage cache still shows old bytes.
// The one authoritative state and the reveal receipt stay in atdu3-state.
async function reserve(base, revision, write) {
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open("atdu-coordination", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("revision");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => resolve(open.result);
    open.onblocked = () => {
      open.onsuccess = () => open.result.close();
      reject(new Error("ATDU storage is blocked"));
    };
  });

  return new Promise((resolve, reject) => {
    const tx = db.transaction("revision", "readwrite");
    db.close();
    let saved = null;
    let error;
    tx.oncomplete = () => resolve(saved);
    tx.onabort = () => {
      if (error || tx.error) reject(error || tx.error);
      else resolve(null);
    };

    const store = tx.objectStore("revision");
    const head = store.get(key);
    head.onsuccess = () => {
      // A cleared store must not reimport old Wagers on startup.
      if (revision === 0 && head.result !== undefined) {
        saved = cleared(head.result);
        return;
      }
      if (head.result > base.state.revision) return;
      store.put(revision, key).onsuccess = () => {
        try {
          if (localStorage.getItem(key) !== base.raw) {
            tx.abort();
            return;
          }
          saved = write();
          localStorage.setItem(key, saved.raw);
        } catch (cause) {
          error = cause;
          tx.abort();
        }
      };
    };
  });
}

// Local metadata stays out of backups. Keep the last replacement visible
// even to a sleeping tab that resumes several edits after a restore or reset.
function snapshot(state, restoreRevision) {
  return { state, restoreRevision, raw: JSON.stringify({ ...state, restoreRevision }) };
}

// Run the change (in particular, any Coin draws) only after the caller's
// exact starting state is current. A losing tab gets null, never a retry.
export function saveState(base, change) {
  const revision = base.state.revision + 1;
  function write() {
    const value = change(base.state);
    const reset = isEmptyState(value);
    const state = checked({ ...value, revision }, reset ? [] : base.state.ledger);
    return snapshot(state, reset ? revision : base.restoreRevision);
  }
  if (base.temporary) return { ...write(), temporary: true };
  return reserve(base, revision, write);
}

export async function restoreState(base, value) {
  if (base.temporary) throw new Error("Restoring a backup requires storage");
  const revision = base.state.revision + 1;
  if (!Number.isSafeInteger(revision)) throw new Error("Invalid revision");
  const state = backupState(value);
  return reserve(base, revision, () => snapshot({ ...state, revision }, revision));
}

export async function startSession() {
  let base;
  try {
    base = readState();
  } catch (error) {
    if (error.name !== "SecurityError") throw error;
    return { state: createEmptyAppState(), temporary: true };
  }
  if (base.raw !== null) return base;

  let initial;
  try {
    initial = await reserve(base, 0, () => ({ ...base, raw: JSON.stringify(base.state) }));
  } catch {
    // Only an empty first visit can fall back to a temporary tab. Never
    // split readable history or write a temporary copy back to storage.
    return isEmptyState(base.state) ? { ...base, temporary: true } : base;
  }
  return readState(initial);
}

export function watchState(refresh) {
  function changed(event) {
    if (event.key === key || event.key === null) refresh();
  }
  function resume() {
    if (!document.hidden) refresh();
  }
  window.addEventListener("storage", changed);
  window.addEventListener("pageshow", resume);
  window.addEventListener("focus", resume);
  document.addEventListener("visibilitychange", resume);
  return () => {
    window.removeEventListener("storage", changed);
    window.removeEventListener("pageshow", resume);
    window.removeEventListener("focus", resume);
    document.removeEventListener("visibilitychange", resume);
  };
}

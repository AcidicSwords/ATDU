import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  commitAndPrepareNight,
  exportText,
  memory,
  notation,
  nextDayNumber,
  PI_MAX,
  PI_MIN,
  piTheory,
  reconciled,
  simulate,
  unresolvedCount,
} from "./engine.js";
import { isEmptyState, readState, saveState, startSession, watchState } from "./storage.js";
import {
  createEmptyAppState,
  deriveSides,
  TEXT_LIMITS,
  WAGER_STRUCTURES,
  normalizeAuthoredText,
  normalizeCode,
  sameWagerDefinition,
  variablesFromDraft,
  updateWager,
  validateWagerDraft,
} from "./model.js";
import { Icon, Mark, FieldFigure } from "./Marks.jsx";
import { BRAKE_AT, CONDITION_MS, LAND_MS, REFERENCE_MS, reelPasses, startMechanicalSound } from "./coin/mechanics.js";
import { PhysicalCoin } from "./coin/Coin.jsx";
import "./App.css";
import "./coin/Coin.css";

const EMPTY_DRAFT = {
  code: "",
  scope: "",
  constructor: "NOT",
  act: "",
  consequence: "",
  routeA: "",
  routeB: "",
  measure: "",
  reference: "",
  anchor: "",
};

const canVibrate =
  typeof navigator !== "undefined" && "vibrate" in navigator;

function motionReduced() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function haptic(pattern) {
  if (!canVibrate || navigator.userActivation?.hasBeenActive === false) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // Haptics are optional.
  }
}

// Show the edge of a long register only while more entries are concealed.
// A resize can change that without a scroll (rotation, text size, Rules).
function watchRegister(node) {
  function update() {
    node.toggleAttribute("data-more", node.scrollTop + node.clientHeight < node.scrollHeight - 1);
    node.toggleAttribute("data-wider", node.scrollLeft + node.clientWidth < node.scrollWidth - 1);
  }
  const observer = new ResizeObserver(update);
  observer.observe(node);
  observer.observe(node.lastElementChild);
  node.addEventListener("scroll", update, { passive: true });
  return () => {
    observer.disconnect();
    node.removeEventListener("scroll", update);
  };
}

function StorageNotice({ message, temporary, dismiss }) {
  if (!message && !temporary) return null;
  return (
    <p className="storage-notice" role={message ? "alert" : "status"}
      ref={message && !dismiss ? (node) => node?.scrollIntoView({ block: "nearest", behavior: "instant" }) : null}>
      {message || "This browser can’t save changes. Reloading or closing this tab will discard them."}
      {message && dismiss && <button aria-label="Dismiss message" onClick={dismiss}><Icon name="close" /></button>}
    </p>
  );
}

function sideText(wager, side) {
  const sides = deriveSides(wager);
  return side === "A" ? sides.a : sides.b;
}

// Use the authored boundaries, never a keyword search. A term can itself
// contain "THROUGH" or "DO NOT DO". The operator still comes from deriveSides.
function Reading({ wager, side }) {
  const text = sideText(wager, side);
  if (wager.legacySides) return text;
  const [[x], [y] = [], [z] = []] = TERMS[wager.constructor];
  const useZ = z && side === "B";
  const left = y ? wager.variables[x] : "";
  const right = wager.variables[useZ ? z : y || x];
  const operator = text.slice(left.length, -right.length).trim();
  return (
    <>
      {left && <span data-term="X">{left}</span>}{left && " "}
      <span className="operator">{operator}</span>{" "}
      <span data-term={useZ ? "Z" : y ? "Y" : "X"}>{right}</span>
    </>
  );
}

// In a narrow column the symbolic pair breaks at its slash.
function StructureForm({ form }) {
  const [a, b] = form.split(" / ");
  return <strong><span className="operator">{a} /</span> <span className="operator">{b}</span></strong>;
}

function SideContent({ wager, side }) {
  return (
    <>
      <i className="side-marker"><span className="sr-only">Side </span>{side}</i>
      <strong className="side-copy"><Reading wager={wager} side={side} /></strong>
    </>
  );
}

function ledgerCodeClass(code) {
  return `ledger-code ledger-code--${code === "∅" ? "null" : code.toLowerCase()}`;
}

function structureLabel(wager) {
  return WAGER_STRUCTURES.find((item) => item.key === wager.constructor)?.label || wager.constructor;
}

function WagerIdentity({ wager, meta, className = "" }) {
  return (
    <div className={`wager-identity ${className}`}>
      <strong>{wager.code}</strong>
      {wager.scope && <span>{wager.scope}</span>}
      {(meta || wager.scope) && <small>{meta || structureLabel(wager)}</small>}
    </div>
  );
}

function draftFromWager(wager) {
  const variables = wager.variables || {};
  return {
    ...EMPTY_DRAFT,
    code: wager.code,
    scope: wager.scope,
    constructor: wager.constructor || "NOT",
    act: variables.act || "",
    consequence: variables.consequence || "",
    routeA: variables.routeA || "",
    routeB: variables.routeB || "",
    measure: variables.measure || "",
    reference: variables.reference || "",
    anchor: variables.anchor || "",
  };
}

// Each row holds the shared term first. Empty terms stay symbolic in the
// preview only. The same derivation renders draft, bound and historical Sides.
const SYMBOLS = ["X", "Y", "Z"];
const TERMS = {
  NOT: [
    ["act", "Act", "The shared act in DO X and DO NOT DO X."],
  ],
  BIFURCATION: [
    ["consequence", "Shared consequence", "What both routes must bring about."],
    ["routeA", "First route"],
    ["routeB", "Second route"],
  ],
  ASYMPTOTE: [
    ["measure", "Measure", "The quantity that can vary."],
    ["reference", "Reference", "One value for both AT MOST and AT LEAST."],
  ],
  PRECEDENCE: [
    ["act", "Act or event"],
    ["anchor", "Temporal anchor", "The point that X comes before or after."],
  ],
};

function Field({ label, hint, error, errorId, value, limit, ...input }) {
  const id = useId();
  const code = limit === TEXT_LIMITS.code;
  const attributes = {
    id, value, required: true, maxLength: limit,
    "aria-invalid": Boolean(error),
    "aria-describedby": errorId || (hint || error ? `${id}-hint` : undefined),
    ...input,
  };

  // The term is a single phrase. Wrap it for editing without inserting
  // formatting into the authored reading. Enter still submits the form.
  function submitOnEnter(event) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.currentTarget.form.requestSubmit();
  }

  return (
    <div className={`field${error ? " is-invalid" : ""}`}>
      <label className="field__label" htmlFor={id}>{label}</label>
      {code ? <input {...attributes} /> : (
        <div className="field__writer">
          <textarea rows={1} {...attributes} onKeyDown={submitOnEnter} />
          <span aria-hidden="true">{value}&#8203;</span>
        </div>
      )}
      {!errorId && (hint || error) && (
        <span id={`${id}-hint`} className="field__hint" role={error ? "alert" : undefined}>{error || hint}</span>
      )}
      {!code && value.length >= limit * 0.8 && <span className="field__count">{value.length} / {limit}</span>}
    </div>
  );
}

function WagerGeometry({ wager }) {
  return (
    <div className="wager-geometry">
      <div className="wager-geometry__side wager-geometry__side--a">
        <SideContent wager={wager} side="A" />
      </div>
      <div className="wager-geometry__side wager-geometry__side--b">
        <SideContent wager={wager} side="B" />
      </div>
    </div>
  );
}

function WagerBuilder({ initial, initialWager, stale, existingCodes, onPlace, onCancel, title }) {
  const [draft, setDraft] = useState(initial || EMPTY_DRAFT);
  const [attempted, setAttempted] = useState(false);
  const validation = validateWagerDraft(draft, existingCodes, initialWager?.code);
  const terms = TERMS[draft.constructor];
  // A compatibility character can expand after input. Never silently
  // bind a truncated term, even if the editor's maxLength was respected.
  const expanded = {};
  for (const [key] of [["scope"], ...terms]) {
    const limit = key === "scope" ? TEXT_LIMITS.scope : TEXT_LIMITS.term;
    const size = normalizeAuthoredText(draft[key], Infinity).length;
    if (size > limit) expanded[key] = `This expands to ${size} characters. Shorten it to ${limit}.`;
  }
  const valid = validation.valid && !Object.keys(expanded).length;
  const normalizedCode = normalizeCode(draft.code);
  const unchanged = Boolean(initialWager && valid && sameWagerDefinition(initialWager, validation.wager));
  const shownError = (key) => expanded[key] || (attempted ? validation.errors[key] : null);

  const codeHint = useId();
  const routeHint = useId();
  const routeError = !expanded.routeA && !expanded.routeB && shownError("routeA") === shownError("routeB")
    ? shownError("routeA") : null;
  const preview = {
    code: normalizedCode || "—",
    scope: expanded.scope ? "Scope exceeds the limit" : normalizeAuthoredText(draft.scope, TEXT_LIMITS.scope) || "Scope not yet defined",
    constructor: draft.constructor,
    variables: variablesFromDraft(draft),
  };
  terms.forEach(([key], i) => {
    if (expanded[key] || !preview.variables[key]) preview.variables[key] = SYMBOLS[i];
  });

  const set = (key, value, limit = TEXT_LIMITS.term) =>
    setDraft((current) => ({ ...current, [key]: value.replace(/[\r\n\t]/g, " ").slice(0, limit) }));

  function submit(event) {
    event.preventDefault();
    if (!valid) {
      setAttempted(true);
      const form = event.currentTarget;
      window.requestAnimationFrame(() => {
        const first = form.querySelector("[aria-invalid='true']");
        first?.focus({ preventScroll: true });
        first?.closest(".field")?.scrollIntoView({ block: "nearest", behavior: "instant" });
        first?.scrollIntoView({ block: "nearest", behavior: "instant" });
      });
      return;
    }
    if (unchanged || stale) return;
    haptic([16, 28]);
    onPlace(validation.wager);
    // Firefox can leave this promise pending while a permission prompt is open.
    // Ask on the first bind, independently of the local write and rendering.
    if (!existingCodes.length) navigator.storage?.persist?.().catch(() => {});
  }

  return (
    <form className="builder" onSubmit={submit} noValidate>
      <div className="panel-heading">
        <div>
          <span className="eyebrow">Define</span>
          <h1 tabIndex={-1}>{title || "Bind Wager"}</h1>
        </div>
        {onCancel ? (
          <button className="icon-button" type="button" onClick={onCancel} aria-label="Close">
            <Icon name="close" />
          </button>
        ) : null}
      </div>

      <div className="builder__identity">
        <Field
          label="Code" name="code" value={draft.code} limit={TEXT_LIMITS.code} error={shownError("code")} errorId={shownError("code") ? codeHint : undefined}
          onChange={(event) => set("code", normalizeCode(event.target.value))}
          disabled={Boolean(initial)} autoCapitalize="characters" autoComplete="off" pattern="[A-Z0-9]{1,2}"
        />
        <Field
          label="Scope" name="scope" hint="The bounded circumstance in which this Wager applies."
          value={draft.scope} limit={TEXT_LIMITS.scope} error={shownError("scope")}
          onChange={(event) => set("scope", event.target.value, TEXT_LIMITS.scope)}
        />
        {shownError("code") && <span id={codeHint} className="field__hint" role="alert">{shownError("code")}</span>}
      </div>

      <fieldset className="structure-picker">
        <legend>Structure</legend>
        <div className="structure-picker__grid">
          {WAGER_STRUCTURES.map((structure) => (
            <button
              key={structure.key}
              type="button"
              className={draft.constructor === structure.key ? "is-selected" : ""}
              aria-pressed={draft.constructor === structure.key}
              onClick={() => {
                if (draft.constructor === structure.key) return;
                haptic(8);
                setDraft((current) => ({ ...current, constructor: structure.key }));
              }}
            >
              <span className="structure-picker__name">{structure.label}</span>
              <StructureForm form={structure.form} />
              <span className="structure-picker__description">{structure.description}</span>
            </button>
          ))}
        </div>
        <p className="structure-picker__hint">{WAGER_STRUCTURES.find((item) => item.key === draft.constructor)?.description}</p>
      </fieldset>

      <div className="builder__definition" key={draft.constructor}>
        {terms.map(([key, label, hint], i) => (
          <Field
            key={key}
            name={SYMBOLS[i]}
            label={`${SYMBOLS[i]} — ${label}`} hint={hint} value={draft[key]} limit={TEXT_LIMITS.term}
            error={shownError(key)} placeholder={SYMBOLS[i]}
            errorId={routeError && (key === "routeA" || key === "routeB") ? routeHint : undefined}
            onChange={(event) => set(key, event.target.value)}
          />
        ))}
        {routeError && <span id={routeHint} className="field__hint" role="alert">{routeError}</span>}
      </div>

      <div className="builder__proof">
        <div className="builder__preview">
          <span className="eyebrow">Both readings</span>
          <div className="wager-ticket" key={draft.constructor}>
            <WagerIdentity wager={preview} className="wager-ticket__head" />
            <WagerGeometry wager={preview} />
          </div>
          <p className="builder__availability">Active only while both readings are available.</p>
        </div>

        {stale ? <p className="form-status" role="alert">This Wager changed in another tab. Cancel to see the current definition.</p> : null}
        <div className="builder__actions">
          {onCancel && <button type="button" className="button button--quiet" onClick={onCancel}>Cancel</button>}
          <button type="submit" className="button button--primary" disabled={unchanged || stale}>
            {initial ? "Bind revision" : "Bind Wager"}
          </button>
        </div>
      </div>
    </form>
  );
}

function WagerTicket({ wager, notice, onEdit, onRetire, onRestore }) {
  return (
    <article id={`wager-${wager.code}`} className={`wager-ticket ${notice ? "has-notice" : ""} ${wager.retired ? "is-retired" : ""}`}>
      <WagerIdentity wager={wager} className="wager-ticket__head" />
      {notice ? <p className="wager-ticket__notice">{notice}</p> : null}
      <WagerGeometry wager={wager} />
      <div className="wager-ticket__actions">
        {wager.retired ? (
          <button className="text-button" onClick={onRestore}><Icon name="restore" />Restore</button>
        ) : (
          <>
            {onEdit ? <button className="text-button" onClick={onEdit}><Icon name="edit" />{wager.needsRebind ? "Rebind" : "Revise"}</button> : null}
            <button className="text-button" onClick={onRetire}><Icon name="retire" />Retire</button>
          </>
        )}
      </div>
    </article>
  );
}

// Some early Ledgers contain a Code but no current Wager. Its entries
// and memory still belong to that identity. Never invent a definition.
function recordedWagers(ledger) {
  const recorded = new Map();
  for (const day of ledger) {
    for (const code of Object.keys(day.entries)) {
      const definition = day.definitions?.[code];
      if (definition || !recorded.has(code)) recorded.set(code, definition || { code });
    }
  }
  return recorded;
}

function WagerSurface({ wagers, ledger, saveWagers, day, goCoin, builder, setBuilder, hidden }) {
  const returnTo = useRef(null);

  useLayoutEffect(() => {
    if (!builder || hidden) return;
    window.scrollTo(0, 0);
    document.querySelector(".builder h1")?.focus({ preventScroll: true });
  }, [builder, hidden]);

  useLayoutEffect(() => {
    if (!hidden && !builder && returnTo.current) {
      const { id, highlight } = returnTo.current;
      const ticket = document.getElementById(id);
      const target = ticket?.closest("details:not([open])")?.querySelector("summary") || ticket;
      const action = target?.querySelector("button") || target;
      action?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "nearest", behavior: "instant" });
      if (highlight && target?.animate && !motionReduced()) {
        target.animate([{ borderColor: "var(--accent)" }, { borderColor: "var(--line)" }], { duration: 540 });
      }
      returnTo.current = null;
    }
  }, [builder, wagers, hidden]);

  function edit(code) {
    returnTo.current = { id: code ? `wager-${code}` : "bind-wager" };
    setBuilder({ code, original: wagers.find((wager) => wager.code === code) });
  }

  const active = wagers.filter((wager) => !wager.retired);
  const retired = wagers.filter((wager) => wager.retired);

  async function place(wager) {
    const { code, original } = builder;
    const updated = code
      ? updateWager(wagers, code, { ...wager, revision: original.revision + 1 })
      : [...wagers, { ...wager, revision: 1 }];
    if (!await saveWagers(updated)) return;
    returnTo.current = { id: `wager-${wager.code}`, highlight: true };
    setBuilder(null);
  }

  async function retire(code) {
    const index = active.findIndex((wager) => wager.code === code);
    const adjacent = active[index + 1] || active[index - 1];
    if (!await saveWagers(updateWager(wagers, code, { retired: true }))) return;
    returnTo.current = { id: adjacent ? `wager-${adjacent.code}` : "retired-wagers" };
    haptic(8);
  }

  async function restore(code) {
    if (!await saveWagers(updateWager(wagers, code, { retired: false }))) return;
    returnTo.current = { id: `wager-${code}`, highlight: true };
    haptic(8);
  }

  if (builder) {
    const { original } = builder;
    const current = active.find((wager) => wager.code === builder.code);
    const stale = Boolean(original && (!current || current.revision !== original.revision ||
      !sameWagerDefinition(current, original)));
    return (
      <section className="surface surface--wager" key="draft" hidden={hidden}>
        <WagerBuilder
          initial={original ? draftFromWager(original) : null}
          initialWager={original}
          stale={stale}
          existingCodes={[...wagers.map((wager) => wager.code), ...recordedWagers(ledger).keys()]}
          title={original ? original.needsRebind ? "Rebind Wager" : "Revise Wager" : "Bind Wager"}
          onPlace={place}
          onCancel={() => setBuilder(null)}
        />
      </section>
    );
  }

  return (
    <section className="surface surface--wager">
      {active.length > 0 && (
        <div className="surface-heading">
          <h1>Wagers</h1>
          <button className="button button--primary" id="bind-wager" onClick={() => edit()}>
            <Icon name="plus" />Bind Wager
          </button>
        </div>
      )}

      {active.length ? (
        <div className="wager-list">
          {active.map((wager) => (
            <WagerTicket
              key={wager.code}
              wager={wager}
              notice={wager.needsRebind
                ? "Rebind or retire this Wager before the next Flip."
                : day
                ? !day.wagers[wager.code]
                  ? `Applies on Day ${day.day + 1}.`
                  : (day.wagers[wager.code].definition?.revision || 1) !== (wager.revision || 1)
                    ? `Revision ${wager.revision} applies on Day ${day.day + 1}.`
                    : null
                : null}
              onEdit={() => edit(wager.code)}
              onRetire={() => retire(wager.code)}
            />
          ))}
        </div>
      ) : (
        <div className="empty-state empty-state--wager">
          <FieldFigure name="wager" />
          <span className="eyebrow">Wagers</span>
          <h1>No active Wagers</h1>
          <p>{day ? `Day ${day.day} remains bound.` : "A Wager defines the field of the Flip."}</p>
          <button className="button button--primary" id="bind-wager" onClick={() => edit()}>
            <Icon name="plus" />{wagers.length || ledger.length || day ? "Bind Wager" : "Bind first Wager"}
          </button>
        </div>
      )}

      {active.length > 0 && !day && (
        <button className="text-button wager-continue" onClick={goCoin}>
          Go to Coin <Icon name="next" />
        </button>
      )}

      {retired.length ? (
        <details className="retired-list">
          <summary id="retired-wagers">Retired · {retired.length}</summary>
          <div className="wager-list wager-list--retired">
            {retired.map((wager) => (
              <WagerTicket
                key={wager.code}
                wager={wager}
                notice={day?.wagers[wager.code]
                  ? `Bound through Day ${day.day}.`
                  : null}
                onRestore={() => restore(wager.code)}
              />
            ))}
          </div>
        </details>
      ) : null}
    </section>
  );
}

function SideDefinition({ wager, side, subdued = false }) {
  if (!side) return <span className="side-definition side-definition--empty">Not established</span>;
  return (
    <span className={`side-definition side-definition--${side.toLowerCase()} ${subdued ? "is-subdued" : ""}`}>
      <SideContent wager={wager} side={side} />
    </span>
  );
}

// COIN is a stop on the first reel. Its first recorded Side is supplied
// by the participant, so "last decided by the Coin" would be incorrect.
const CONDITION_STOPS = ["YOU", "COIN"];
const REFERENCE_STOPS = ["LAST SIDE", "LAST CONSTRAINED SIDE"];

function participantDecides(entry) {
  return entry.mode === "O" || entry.seed;
}

function NullReading({ predeclared }) {
  return (
    <div className="null-object">
      <strong aria-hidden="true">∅</strong>
      <span>{predeclared ? "Coin bypassed" : "Memory unchanged"}</span>
    </div>
  );
}

function decision(entry) {
  if (entry.nulled) return entry.predeclared ? "Null before Coin" : "Null today";
  if (entry.seed) return "You decide the first Side for the Coin";
  return entry.mode === "O" ? "You decide" : "Coin decided";
}

function Reel({ label, value, options, spinning, braking, duration }) {
  const strip = useRef(null);
  const roll = useRef(null);
  // The two possible landings travel the same distance and sound the
  // same. Phase the alternating strip so its last stop is the saved one.
  const stops = reelPasses(duration);
  const offset = Number(value === options[0]);

  useLayoutEffect(() => {
    if (!spinning || !strip.current?.animate || motionReduced()) return;
    roll.current = strip.current.animate([
      { transform: "translateY(0)" },
      { transform: `translateY(-${100 * stops}%)` },
    ], { duration, easing: "cubic-bezier(.333,.667,.667,1)", fill: "forwards" });
    return () => {
      roll.current.cancel();
      roll.current = null;
    };
  }, [duration, spinning, stops]);

  useLayoutEffect(() => {
    if (braking && roll.current) roll.current.currentTime = duration * BRAKE_AT;
  }, [braking, duration]);

  return (
    <div className={`reel ${options === REFERENCE_STOPS ? "reel--long" : ""} ${spinning ? "is-spinning" : ""} ${braking ? "is-braking" : ""}`}>
      <div className="reel__window" aria-hidden="true">
        {spinning ? (
          <div className="reel__strip" ref={strip}>
            <span className="reel__stop">READY</span>
            {Array.from({ length: stops }, (_, i) => <span className="reel__stop" key={i}><span className="reel-label">{options[(i + offset) % 2]}</span></span>)}
          </div>
        ) : <div className="reel__value"><span className="reel-label">{value}</span></div>}
      </div>
      <span className="sr-only">{spinning ? `${label} rolling` : `${label}: ${value}`}</span>
    </div>
  );
}

const RELEASE_MS = 480;
const PHASE_MS = {
  record: 1160, day: 860, load: 580,
  "gate-spin": CONDITION_MS * BRAKE_AT, "gate-brake": CONDITION_MS * (1 - BRAKE_AT), "gate-land": 720,
  open: 1280, seed: 1580,
  "reference-spin": REFERENCE_MS * BRAKE_AT, "reference-brake": REFERENCE_MS * (1 - BRAKE_AT), "reference-land": 900,
  invert: 960, resolved: 1320,
};

// Across Wagers, take off from the face that actually landed. For the
// reference toss the first Coin has necessarily just landed on COIN.
function lastFace(result) {
  if (result?.reference) return Number(result.reference === "K");
  return Number(result?.mode === "C");
}

function FlipEvent({ origin, dayNumber, closingDay, wagers, ledger, results, predeclaredNulls = [], sound, onFinished, notice, initialPhase = null }) {
  // No toss means no reveal to skip. If only a Day closes, the
  // registration itself is the final view.
  const hasUpcomingDay = results.length + predeclaredNulls.length > 0;
  const afterRecord = results.length ? "day" : "settle";
  const firstPhase = closingDay && hasUpcomingDay ? "record" : afterRecord;
  const previousSeat = useRef(null);
  const [index, setIndex] = useState(-1);
  const [phase, setPhase] = useState(initialPhase || firstPhase);
  const dialogRef = useRef(null);
  const reducedMotion = useMemo(() => motionReduced(), []);
  const current = index >= 0 ? results[index] : null;
  const wager = current?.definition;
  const pace = Math.max(0.26, Math.min(1, (3 / (results.length || 1)) ** 0.75));
  const held = phase === "held";
  const settled = phase === "settle" || held;
  const gateDuration = CONDITION_MS * pace;
  const referenceDuration = REFERENCE_MS * pace;
  const landDuration = Math.min(LAND_MS, PHASE_MS[phase] * pace);
  const oppositeDelay = reducedMotion ? 0 : Math.round(200 * pace);

  // Manual and timed advance follow the same path. Neither can draw a Coin.
  const advancePhase = useCallback(() => {
    switch (phase) {
      case "record": return setPhase(afterRecord);
      case "day":
      case "open":
      case "seed":
      case "resolved":
        if (index + 1 >= results.length) return setPhase("settle");
        setIndex(index + 1);
        return setPhase("load");
      case "load": return setPhase("gate-spin");
      case "gate-spin": return setPhase("gate-brake");
      case "gate-brake": return setPhase("gate-land");
      case "gate-land": return setPhase(current.mode === "O" ? "open" : current.seed ? "seed" : "reference-spin");
      case "reference-spin": return setPhase("reference-brake");
      case "reference-brake": return setPhase("reference-land");
      case "reference-land": return setPhase("invert");
      case "invert": return setPhase("resolved");
    }
  }, [phase, current, index, results.length, afterRecord]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  // Leave the grip exactly once. Measure the resting position before moving
  // the Coin. An interrupted animation must never become the next origin.
  const releasing = phase === firstPhase && !settled;
  useLayoutEffect(() => {
    if (reducedMotion || index > 0 || (index === 0 && phase !== "load")) return;
    const token = dialogRef.current.querySelector(".physical-coin");
    if (!token?.animate) return;
    const first = releasing ? origin?.rect : previousSeat.current;
    const end = token.getBoundingClientRect();
    previousSeat.current = end;
    if (!first || !end.width) return;
    const dx = first.left - end.left + (first.width - end.width) / 2;
    const dy = first.top - end.top + (first.height - end.height) / 2;
    if (Math.hypot(dx, dy) < 2) return;
    const travel = token.animate([
      { transform: `translate(${dx}px, ${dy}px) scale(${first.width / end.width})` },
      { transform: `translate(${dx * .38}px, ${dy * .38 - 30}px) rotate(-6deg)` },
      { transform: "none" },
    ], { duration: releasing ? RELEASE_MS : 260, easing: "cubic-bezier(.24,.44,.26,.99)" });
    return () => travel.cancel();
  }, [index, origin, phase, releasing, reducedMotion]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (settled) {
      dialog.querySelector("#ticket-heading")?.focus({ preventScroll: true });
      return;
    }
    const stage = dialog.querySelector(".event-stage--machine");
    if (!stage || phase === "load") return;
    // Keep one scroller for the entire Wager, even at high magnification.
    const focus = stage.querySelector(phase.startsWith("gate") || phase.endsWith("spin") || phase.endsWith("brake")
      ? ".mechanism-deck" : ".resolution-bay");
    function reveal() {
      const excess = focus.getBoundingClientRect().bottom - stage.getBoundingClientRect().bottom;
      if (excess > 0) stage.scrollTop += excess + 8;
    }
    reveal();
    const resize = new ResizeObserver(reveal);
    resize.observe(stage);
    resize.observe(focus);
    return () => resize.disconnect();
  }, [phase, settled]);

  useEffect(() => {
    switch (phase) {
      case "held": return;
      case "record": haptic(18); sound?.print(); break;
      case "day": break;
      case "load": haptic(8); sound?.load(); break;
      case "gate-spin":
      case "gate-brake":
      case "reference-spin":
      case "reference-brake":
        if (!reducedMotion) sound?.spin(phase.startsWith("gate") ? gateDuration : referenceDuration, phase.endsWith("brake"));
        break;
      case "gate-land":
      case "reference-land": haptic(18); sound?.land(landDuration); break;
      case "invert":
        haptic(oppositeDelay ? [12, oppositeDelay - 12, 14] : 14);
        sound?.invert(oppositeDelay);
        break;
      case "open":
      case "seed":
      case "resolved": haptic(14); sound?.lock(); break;
      case "settle": if (!initialPhase) haptic(18); sound?.stopTicks(); sound?.print(); return;
    }
    const duration = PHASE_MS[phase] * (current ? pace : 1);
    const timer = window.setTimeout(advancePhase, reducedMotion ? Math.min(duration, 520) : duration);
    return () => window.clearTimeout(timer);
  }, [advancePhase, phase, current, pace, gateDuration, referenceDuration, landDuration, oppositeDelay, reducedMotion, sound, initialPhase]);

  const open = current?.mode === "O";
  const gateValue = CONDITION_STOPS[open ? 0 : 1];
  const conditionDisplay = phase === "load" ? "READY" : gateValue;
  const referenceValue = REFERENCE_STOPS[current?.reference === "L" ? 0 : 1];
  const referenceDisplay = ["reference-spin", "reference-brake", "reference-land", "invert", "resolved"].includes(phase)
    ? referenceValue
    : "READY";
  const referenceSide = current?.referenceSide;
  const firstCoinSpinning = ["gate-spin", "gate-brake"].includes(phase);
  const secondCoinSpinning = ["reference-spin", "reference-brake"].includes(phase);
  const gateComplete = ["gate-land", "open", "seed", "reference-spin", "reference-brake", "reference-land", "invert", "resolved"].includes(phase);
  const awaitingCondition = !gateComplete;
  const agentCoinRequired = gateComplete && !open && !current?.seed;
  const agentActive = referenceDisplay !== "READY";
  const previousFace = lastFace(results[index - 1]);
  const turning = firstCoinSpinning || secondCoinSpinning;
  const landing = phase === "gate-land" || phase === "reference-land";
  const cast = releasing && !reducedMotion;
  const activeMotion = !reducedMotion && (turning || landing);
  const tossDuration = agentActive ? referenceDuration : gateDuration;
  const landedFace = agentActive ? lastFace(current) : Number(!open);
  const startFace = agentActive ? 1 : previousFace;
  const showFace = phase === "load" || (reducedMotion && turning) ? startFace : landedFace;
  const motion = cast ? "cast" : activeMotion ? phase.split("-")[1] : "still";
  let duration = 0;
  if (cast) duration = RELEASE_MS;
  if (turning && activeMotion) duration = tossDuration;
  if (landing && activeMotion) duration = landDuration;
  const token = !settled && results.length > 0 && (
    <PhysicalCoin
      from={startFace} to={index < 0 ? 0 : showFace}
      lift={cast ? origin.lift : 0}
      motion={motion} duration={duration}
    />
  );

  return (
    <dialog
      className="flip-event"
      data-phase={phase}
      aria-label={hasUpcomingDay ? `Flip Day ${dayNumber}` : `Record Day ${closingDay.day}`}
      ref={dialogRef}
      onCancel={(event) => {
        event.preventDefault();
        setPhase("settle");
      }}
    >
      <div
        className={`machine-shell machine-shell--${settled ? "settle" : phase}`}
        onClick={(event) => {
          if (!settled && !event.target.closest("button")) advancePhase();
        }}
      >
        <div className="machine-shell__brand">
          <div><Mark /> ATDU</div>
          {settled ? <small>{hasUpcomingDay ? `Day ${dayNumber}` : "Ledger"}</small> : !results.length ? null : (
            <>
              <button className="event-advance" onClick={advancePhase}>
                <span className="pointer-fine">Click stage to advance</span>
                <span className="pointer-coarse">Tap to advance</span>
              </button>
              <button className="event-reveal-all" onClick={() => setPhase("settle")}>
                <span className="event-reveal-all__long">Show ticket</span>
                <span className="event-reveal-all__short">Ticket</span>
              </button>
            </>
          )}
        </div>

        {phase === "record" ? (
          <div className="event-stage event-stage--record">
            {token}
            <span className="eyebrow">Ledger</span>
            <h2>Record Day {closingDay.day}</h2>
            <LedgerTape day={closingDay} wagers={wagers} />
          </div>
        ) : null}

        {phase === "day" ? (
          <div className="event-stage event-stage--day">
            {token}
            <span className="eyebrow">Coin</span>
            <h2>Day {dayNumber}</h2>
            <p>
              {results.length} active Wager{results.length === 1 ? "" : "s"}
              {predeclaredNulls.length
                ? ` · ${predeclaredNulls.length} Null`
                : ""}
            </p>
          </div>
        ) : null}

        {current && wager && !["record", "day", "settle"].includes(phase) ? (
          <div className="event-stage event-stage--machine" key={wager.code} aria-live="polite">
            <div className="loaded-readings">
              <WagerIdentity wager={wager} meta={`${index + 1} / ${results.length}`} className="loaded-wager" />
              <WagerGeometry wager={wager} />
            </div>

            <div className="coin-flight">{token}</div>
            <div className="mechanism-deck" aria-label="Flip mechanism">
              <section className={`mechanism-step ${firstCoinSpinning ? "is-active" : gateComplete ? "is-complete" : ""}`}>
                <header>
                  <span>Condition</span>
                  <small>{gateComplete ? "Resolved" : firstCoinSpinning ? "Rolling" : "Pending"}</small>
                </header>
                <Reel
                  label="Condition"
                  value={conditionDisplay}
                  options={CONDITION_STOPS}
                  spinning={firstCoinSpinning}
                  braking={phase === "gate-brake"}
                  duration={gateDuration}
                />
              </section>

              <section className={`mechanism-step ${secondCoinSpinning ? "is-active" : agentActive ? "is-complete" : ""}`}>
                <header>
                  <span>{awaitingCondition ? "Next" : agentCoinRequired ? "Coin uses" : current?.seed ? "First Side" : "Decision"}</span>
                  <small>{awaitingCondition || (agentCoinRequired && !agentActive) ? "Pending" : secondCoinSpinning ? "Rolling" : agentCoinRequired ? "Resolved" : "Tomorrow"}</small>
                </header>
                {awaitingCondition ? (
                  <div className="mechanism-pending">
                    <span>Awaiting first toss</span>
                  </div>
                ) : agentCoinRequired ? (
                  <Reel
                    label="Coin uses"
                    value={referenceDisplay}
                    options={REFERENCE_STOPS}
                    spinning={secondCoinSpinning}
                    braking={phase === "reference-brake"}
                    duration={referenceDuration}
                  />
                ) : (
                  <div className="mechanism-pending mechanism-pending--resolved">
                    <span>{open ? "Both Sides available" : "No Coin history yet"}</span>
                  </div>
                )}
              </section>
            </div>

            <div className={`resolution-bay resolution-bay--${phase}`} style={{ "--opposite-delay": `${oppositeDelay}ms` }}>
              {phase === "open" ? (
                <div className="event-result event-result--open">
                  <strong className="agent-handoff">You decide tomorrow</strong>
                </div>
              ) : null}

              {phase === "seed" ? (
                <div className="event-result">
                  <strong className="agent-handoff">You decide tomorrow</strong>
                  <small>Your Side starts the Coin’s history.</small>
                </div>
              ) : null}

              {phase === "reference-land" ? (
                <MemorySlot ledger={ledger} code={current.code} reference={current.reference} side={referenceSide} />
              ) : null}

              {phase === "invert" ? (
                <div className="inversion">
                  <SideDefinition wager={wager} side={referenceSide} subdued />
                  <i aria-label="becomes opposite Side">→</i>
                  <SideDefinition wager={wager} side={current.side} />
                </div>
              ) : null}

              {phase === "resolved" ? (
                <div className="event-result event-result--resolved">
                  <span>Coin decided</span>
                  <SideDefinition wager={wager} side={current.side} />
                  <span className="sr-only">Opposite the referenced Side.</span>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {held ? (
          <div className="event-stage event-stage--settle">
            <h2 id="ticket-heading" tabIndex={-1}>Bound in another tab</h2>
          </div>
        ) : phase === "settle" ? (
          <div className="event-stage event-stage--settle" ref={watchRegister} tabIndex={0} aria-labelledby="ticket-heading">
            <h2 id="ticket-heading" tabIndex={-1}>{hasUpcomingDay ? "Tomorrow bound" : `Day ${closingDay?.day} recorded`}</h2>
            {notice}
            {hasUpcomingDay ? (
              <div className="resolution-register">
                {[...results, ...predeclaredNulls].map((entry) => (
                  <DayWager key={entry.code} entry={entry} ticket />
                ))}
              </div>
            ) : <LedgerTape day={closingDay} wagers={wagers} />}
          </div>
        ) : null}
        {settled && (
          <div className="ticket-foot">
            <button className="event-enter" onClick={held ? () => setPhase("settle") : onFinished}>
              {held ? "Show ticket" : hasUpcomingDay ? "Enter Today" : "View Ledger"} <Icon name="next" />
            </button>
          </div>
        )}
      </div>
    </dialog>
  );
}

function LedgerTape({ day, wagers }) {
  return (
    <div className="ledger-tape">
      <strong>{String(day.day).padStart(3, "0")}</strong>
      <div>
        {orderedCodes(wagers, day.entries).map((code) => {
          const mark = notation(day.entries[code]);
          return <span key={code}>{code} <b className={ledgerCodeClass(mark)}>{mark}</b></span>;
        })}
      </div>
    </div>
  );
}

// The Ticket and Today read the same bound definition. Only Today can
// supply the missing Side or suspend the comparison after the Flip.
function DayWager({ entry, ticket = false, onSide, onNull }) {
  const { definition: wager, code, side, nulled, predeclared } = entry;
  const block = ticket ? "register-state" : "day-wager";
  const status = nulled ? "null" : entry.mode === "O" ? "open" : "constrained";
  let reading;
  if (nulled) {
    reading = <NullReading predeclared={predeclared} />;
  } else if (!participantDecides(entry)) {
    reading = (
      <div className={`locked-resolution locked-resolution--${side.toLowerCase()}`}>
        <SideContent wager={wager} side={side} />
      </div>
    );
  } else if (ticket) {
    reading = <WagerGeometry wager={wager} />;
  } else {
    reading = (
      <div className="resolution-controls">
        {["A", "B"].map((choice) => (
          <button key={choice}
            className={`side-control side-control--${choice.toLowerCase()} ${side === choice ? "is-selected" : side ? "is-excluded" : ""}`}
            aria-pressed={side === choice}
            aria-disabled={side === choice}
            onClick={() => onSide(code, choice)}
          >
            <SideContent wager={wager} side={choice} />
          </button>
        ))}
      </div>
    );
  }
  return (
    <article
      className={`${block} ${block}--${status}`}
      aria-label={`${code} · ${wager.scope}`}
      tabIndex={!ticket && !nulled && !side ? -1 : undefined}
    >
      <WagerIdentity wager={wager} meta={decision(entry)} className="day-wager__head" />
      {reading}
      {!ticket && (predeclared
        ? <small className="day-wager__fixed-null">Fixed for this Day</small>
        : <button className="text-button day-wager__null" onClick={() => onNull(code, !nulled)}>
            {nulled ? "Restore this Day" : "Null today"}
          </button>)}
    </article>
  );
}

// Match the Ledger columns, even for integer-like Codes that Object.keys
// would move to the front. Keep Codes found only in a historical record.
function orderedCodes(wagers, entries) {
  const codes = new Set([...wagers.map(({ code }) => code), ...Object.keys(entries)]);
  return [...codes].filter((code) => Object.hasOwn(entries, code));
}

// Live and recovered Tickets and Today follow toss order, then predeclared Nulls.
function boundEntries(wagers, day) {
  const results = [];
  const predeclaredNulls = [];
  for (const code of orderedCodes(wagers, day?.wagers || {})) {
    const entry = day.wagers[code];
    const group = entry.predeclared ? predeclaredNulls : results;
    group.push({ code, ...entry });
  }
  return { results, predeclaredNulls };
}

function TodaySurface({ wagers, day, saveDay, goCoin, goWager }) {
  if (!day) {
    const active = wagers.some((wager) => !wager.retired);
    return (
      <section className="surface surface--today">
        <div className="empty-state">
          <FieldFigure name="today" />
          <span className="eyebrow">Today</span>
          <h1>No Day is bound</h1>
          <p>{active ? "The next Day begins at the Coin." : "Bind a Wager before using the Coin."}</p>
          <button className="button button--primary" onClick={active ? goCoin : goWager}>
            {active ? "Go to Coin" : "Go to Wagers"}
          </button>
        </div>
      </section>
    );
  }

  const { results, predeclaredNulls } = boundEntries(wagers, day);
  const entries = [...results, ...predeclaredNulls];
  const remaining = unresolvedCount(day);
  const willBind = wagers.some((wager) => !wager.retired);
  const recording = willBind ? "The next Flip records this Day." : "This Day is ready to record.";
  const live = results.filter((entry) => !entry.nulled);
  let instruction;
  if (remaining) {
    instruction = <>
      Resolve each Wager marked <strong>You decide</strong>.{" "}
      {live.some((entry) => !participantDecides(entry)) && <span>The Coin’s decisions are already fixed.</span>}
    </>;
  } else if (!results.length) {
    instruction = "All Wagers were Null before the Coin.";
  } else if (!live.length) {
    instruction = "All Wagers are Null. Recording this Day leaves memory unchanged.";
  } else {
    instruction = <>{recording} {live.some(participantDecides)
      ? <span>Until then, you can change your choices.</span>
      : "Mark a Wager Null if either Side becomes unavailable."}</>;
  }

  function write(code, update) {
    const current = day.wagers[code];
    if (!current) return;
    haptic(10);
    saveDay((bound) => ({
      ...bound,
      wagers: { ...bound.wagers, [code]: update(bound.wagers[code]) },
    }));
  }

  function setSide(code, side) {
    const current = day.wagers[code];
    if (!current || !["A", "B"].includes(side) || !participantDecides(current) || current.side === side) return;
    write(code, (state) => ({ ...state, side, nulled: false }));
  }

  function setNull(code, nulled) {
    const current = day.wagers[code];
    if (!current || current.predeclared || current.nulled === nulled) return;
    write(code, (state) => ({
      ...state,
      nulled,
      side: nulled && participantDecides(state) ? null : state.side,
    }));
  }

  return (
    <section className="surface surface--today">
      <div className="surface-heading today-heading">
        <div>
          <span className="eyebrow">Today</span>
          <h1 tabIndex={-1}>Day {day.day}</h1>
        </div>
        <small role="status">{remaining ? `${remaining} unresolved` : "Reconciled"}</small>
      </div>
      <p className="today-instruction">{instruction}</p>
      <div className="day-board day-board--plain">
        {entries.map((entry) => (
          <DayWager key={entry.code} entry={entry} onSide={setSide} onNull={setNull} />
        ))}
      </div>
      {!remaining ? <button className="button button--primary today-continue" onClick={goCoin}>Continue to Coin <Icon name="next" /></button> : null}
    </section>
  );
}

function NextDayPreflight({ wagers, nextNull, day, dayNumber, onChange }) {
  const nullCount = wagers.filter((wager) => nextNull[wager.code]).length;
  return (
    <section className="next-day-preflight" aria-labelledby="next-day-title">
      <header className="next-day-preflight__head">
        <h2 id="next-day-title">Availability</h2>
        <small>{wagers.length - nullCount} active · {nullCount} Null</small>
      </header>
      <p className="next-day-preflight__intro">
        Mark a Wager <strong>Null</strong> if it won’t apply or either Side will be unavailable. It will bypass the Coin.
      </p>
      <div className="next-day-preflight__list">
        {wagers.map((wager) => {
          const isNull = Boolean(nextNull[wager.code]);
          const bound = day?.wagers[wager.code]?.definition;
          const change = !day || bound?.revision === wager.revision ? "" : bound ? `Revision ${wager.revision}` : "Added";
          return (
            <article className={`next-day-choice ${isNull ? "is-null" : "is-active"}`} key={wager.code}>
              <WagerIdentity wager={wager} className="next-day-choice__identity"
                meta={change && <>{structureLabel(wager)} <span>· {change}</span></>} />
              <div className="next-day-choice__control" role="group" aria-label={`${wager.code} availability for Day ${dayNumber}`}>
                <button
                  type="button"
                  className={!isNull ? "is-selected" : ""}
                  aria-pressed={!isNull}
                  aria-disabled={!isNull}
                  onClick={() => isNull && onChange(wager.code, false)}
                >
                  Active
                </button>
                <button
                  type="button"
                  className={isNull ? "is-selected" : ""}
                  aria-pressed={isNull}
                  aria-disabled={isNull}
                  onClick={() => !isNull && onChange(wager.code, true)}
                >
                  Null
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

const ARM_AT = 82;

function TossToFlip({ disabled, label, onCommit, closingOnly }) {
  const controlRef = useRef(null);
  const actions = useRef(null);
  const [progress, setProgress] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [release, setRelease] = useState(null);
  const drag = useRef(null);
  const armed = progress >= ARM_AT;
  const verb = closingOnly ? "record" : "Flip";

  // A tap can lift a partially visible Coin. Keep Flip and Cancel clear
  // of the phone dock without moving the threshold under a live grip.
  useLayoutEffect(() => {
    if (!armed || dragging || release !== null) return;
    const reduced = motionReduced();
    actions.current.scrollIntoView({ block: "nearest", behavior: reduced ? "instant" : "smooth" });
  }, [armed, dragging, release]);

  function update(value) {
    const next = Math.max(0, Math.min(100, value));
    if (next >= ARM_AT && !armed) haptic(10);
    setProgress(next);
    return next;
  }

  async function commit() {
    if (disabled || release !== null) return;
    drag.current = null;
    const rect = controlRef.current.getBoundingClientRect();
    const rail = controlRef.current.parentElement.getBoundingClientRect();
    const lift = (rail.bottom - rect.bottom) / (rail.height - rect.height);
    // Keep the Coin at the actual release point until the save completes.
    // A new revision gives the next gesture a fresh grip.
    setRelease(lift);
    if (!await onCommit({ rect, lift })) {
      setRelease(null);
      cancel();
      controlRef.current?.focus({ preventScroll: true });
    }
  }

  function start(event) {
    if (disabled || armed || drag.current || !event.isPrimary || event.button !== 0) return;
    const token = event.currentTarget;
    // Track the displacement from the actual grip. A tap at the edge must
    // never count as part of the lift.
    const run = token.parentElement.getBoundingClientRect().height - token.getBoundingClientRect().height;
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, run, progress, moved: false };
    token.setPointerCapture(event.pointerId);
    setDragging(true);
    haptic(8);
  }

  function move(event) {
    const grip = drag.current;
    if (grip?.id !== event.pointerId) return;
    // A partial keyboard lift can be only a few pixels below the mark.
    // Motion within the tap tolerance must never cross it.
    const rise = grip.y - event.clientY;
    const vertical = Math.abs(rise) > 5;
    grip.moved ||= vertical || Math.abs(event.clientX - grip.x) > 5;
    const next = update(grip.progress + (vertical ? 100 * rise / grip.run : 0));
    if (event.type !== "pointerup") return;
    drag.current = null;
    setDragging(false);
    if (next >= ARM_AT) commit();
    else update(!grip.moved && !grip.progress ? 100 : 0);
  }

  const cancel = useCallback(() => {
    drag.current = null;
    setDragging(false);
    setProgress(0);
  }, []);

  // A release is deliberate only if it belongs to an uninterrupted grip.
  // Once saving has started, none of these events can undo the commitment.
  const lifted = dragging || progress > 0;
  useLayoutEffect(() => {
    if (!lifted || release !== null) return;
    const interrupt = () => { if (drag.current) cancel(); };
    const hide = () => { if (document.hidden) cancel(); };
    window.addEventListener("blur", interrupt);
    window.addEventListener("resize", interrupt);
    window.addEventListener("pagehide", cancel);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("blur", interrupt);
      window.removeEventListener("resize", interrupt);
      window.removeEventListener("pagehide", cancel);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [cancel, lifted, release]);

  function loseGrip(event) {
    if (drag.current?.id === event.pointerId) cancel();
  }

  function lower() {
    cancel();
    controlRef.current?.focus({ preventScroll: true });
  }

  function keyDown(event) {
    if (disabled) return;
    const positions = {
      ArrowUp: progress + 10, ArrowRight: progress + 10, End: 100,
      ArrowDown: progress - 10, ArrowLeft: progress - 10, Home: 0,
    };
    if (drag.current) return;
    if (Object.hasOwn(positions, event.key)) update(positions[event.key]);
    else if (["Enter", " "].includes(event.key)) {
      if (!event.repeat) {
        if (armed) commit();
        else update(100);
      }
    }
    else return;
    event.preventDefault();
  }

  return (
    <div
      className={`coin-toss ${disabled ? "is-disabled" : ""} ${dragging ? "is-dragging" : ""} ${armed ? "is-armed" : ""}`}
      style={{ "--lift": release ?? progress / 100, "--threshold": ARM_AT / 100 }}
      inert={release !== null}
      onKeyDown={(event) => {
        if (event.key === "Escape" && lifted) {
          event.preventDefault();
          lower();
        }
      }}
    >
      <div className="coin-toss__rail">
        <div className="coin-toss__scale" aria-hidden="true" />
        <button
          type="button" className="coin-toss__lift" aria-label="Lift Coin" title="Lift Coin"
          disabled={disabled || dragging || progress > 0}
          onClick={() => { update(100); controlRef.current?.focus({ preventScroll: true }); }}
        >
          <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="m5 12 7-7 7 7m-14 7 7-7 7 7" />
          </svg>
        </button>
        <div
          className="coin-toss__token" ref={controlRef}
          role="slider" tabIndex={disabled ? -1 : 0}
          aria-label={label} aria-disabled={disabled} aria-orientation="vertical"
          aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(progress)}
          aria-valuetext={armed ? `Ready. Press Enter to ${verb} or Escape to cancel.` : `${Math.round(progress)} percent toward commit`}
          onKeyDown={keyDown}
          onPointerDown={start} onPointerMove={move} onPointerUp={move}
          onPointerCancel={loseGrip} onLostPointerCapture={loseGrip}
        >
          <PhysicalCoin lift={release ?? progress / 100} motion={dragging ? "drag" : "still"} />
        </div>
      </div>
      <div className="coin-toss__label" ref={actions}>
        {disabled ? null : dragging && armed ? `Release to ${verb}` : armed ? (
          <>
            <button className="button button--quiet" onClick={lower}>Cancel</button>
            <button className="button button--primary" onClick={commit}>{closingOnly ? "Record" : "Flip"}</button>
          </>
        ) : `Flick Coin up to ${verb}`}
      </div>
    </div>
  );
}

function CoinSurface({ wagers, ledger, day, nextNull, snapshotId, saveNextNull, commitNight, soundEnabled, setSoundEnabled, goWager, goToday }) {
  const active = wagers.filter((wager) => !wager.retired);
  const needsRebind = active.filter((wager) => wager.needsRebind);
  const allNull = active.length > 0 && active.every(({ code }) => nextNull[code]);
  const remaining = unresolvedCount(day);
  const canFlip = !needsRebind.length && (day ? reconciled(day) : active.length > 0);

  function setUpcomingNull(code, nulled) {
    saveNextNull((current) => {
      if (Boolean(current[code]) === nulled) return current;
      haptic(8);
      const next = { ...current };
      if (nulled) next[code] = true;
      else delete next[code];
      return next;
    });
  }

  if (!active.length && !day) {
    return (
      <section className="surface surface--coin">
        <div className="empty-state">
          <FieldFigure name="coin"><PhysicalCoin /></FieldFigure>
          <span className="eyebrow">Coin</span>
          <h1>No active Wagers</h1>
          <p>{wagers.length ? "Bind or restore a Wager before the next Flip." : "Bind a Wager before the first Flip."}</p>
          <button className="button button--primary" onClick={goWager}>Go to Wagers</button>
        </div>
      </section>
    );
  }

  const upcomingDayNumber = nextDayNumber(ledger, day);
  const closingOnly = Boolean(day && !active.length);
  return (
    <section className="surface surface--coin">
      <div className="coin-cabinet">
        <div className="surface-heading">
          <div>
            <span className="eyebrow">Coin</span>
            <h1 tabIndex={-1}>{closingOnly ? `Record Day ${day.day}` : `Prepare Day ${upcomingDayNumber}`}</h1>
          </div>
          <button className="sound-toggle" onClick={() => setSoundEnabled((value) => !value)} aria-pressed={soundEnabled}>
            <Icon name={soundEnabled ? "sound" : "mute"} />
            Sound {soundEnabled ? "on" : "off"}
          </button>
        </div>

        <div className="coin-setup">
          {day && (
            <div className="coin-status">
              {remaining ? <strong>Day {day.day} · {remaining} unresolved</strong> : (
                <>
                  <button className="text-button return-today" onClick={goToday}>
                    <Icon name="back" /> Day {day.day}
                  </button>
                  <strong>Today reconciled</strong>
                </>
              )}
            </div>
          )}

          {remaining > 0 && (
            <div className="coin-blocker">
              <button className="button button--primary" onClick={goToday}><Icon name="back" />Return to Today</button>
            </div>
          )}

          {needsRebind.length > 0 && (
            <div className="coin-blocker">
              <p>{needsRebind.map((wager) => wager.code).join(" · ")} must be rebound or retired before the next Flip.</p>
              <button className="button button--primary" onClick={goWager}>Go to Wagers</button>
            </div>
          )}

          {canFlip && active.length > 0 && (
            <NextDayPreflight
              wagers={active}
              day={day}
              nextNull={nextNull}
              dayNumber={upcomingDayNumber}
              onChange={setUpcomingNull}
            />
          )}
        </div>

        <div className="flip-control">
          <p>{remaining ? "Resolve Today first." : needsRebind.length ? "Return to Wagers first."
            : closingOnly ? "No new Day will be bound."
            : day ? `Record Day ${day.day} and bind Day ${upcomingDayNumber}${allNull ? " without a toss" : ""}.`
            : allNull ? `Day ${upcomingDayNumber} will be bound without a toss.`
            : `This Flip binds Day ${upcomingDayNumber}.`}</p>
          <TossToFlip
            key={snapshotId}
            disabled={!canFlip}
            closingOnly={closingOnly}
            label={canFlip
              ? closingOnly ? `Flick to record Day ${day.day}` : `Flick to Flip Day ${upcomingDayNumber}`
              : remaining ? `Resolve ${remaining} Wager${remaining === 1 ? "" : "s"} before the next Flip`
              : "Rebind before the next Coin"}
            onCommit={commitNight}
          />
        </div>
      </div>

    </section>
  );
}

// Use the headings to cross between Wagers that never shared a Day.
// Within the trace follow the same Day or Wager, skipping empty cells.
function followEntry(event) {
  const directions = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
  const step = directions[event.key];
  if (!step) return;
  const cell = event.target.closest("td, th");
  if (!cell) return;
  event.preventDefault();
  const rows = event.currentTarget.rows;
  let row = cell.parentElement.rowIndex;
  let col = cell.cellIndex;
  for (;;) {
    row += step[0];
    col += step[1];
    const next = rows[row]?.cells[col];
    if (!next) return;
    const button = next.querySelector("button");
    if (button) {
      button.focus();
      return;
    }
  }
}

// The reel and Ledger point to the same recorded Day. The current
// definition applies to the inversion, never retroactively to that Day.
function MemorySlot({ ledger, code, reference, side, setReading }) {
  const last = reference === "L";
  const label = last ? "Last Side" : "Last Constrained Side";
  const record = side && ledger.findLast(({ entries }) =>
    entries[code]?.side === side && (last || entries[code].mode === "C")
  );
  if (!record) return (
    <div className="memory-slot">
      <span>{label}</span>
      <span className="memory-slot__empty">Not established</span>
    </div>
  );
  const tone = `memory-slot--${side.toLowerCase()}`;
  const source = (
    <>
      <span className="memory-slot__day">Day&nbsp;{record.day}</span>
      <span className="memory-slot__side"><i className="side-marker">{side}</i></span>
    </>
  );
  if (!setReading) return <div className={`memory-token ${tone}`}>{source}</div>;
  return (
    <button className={`memory-slot ${tone}`} aria-haspopup="dialog" onClick={() => setReading({ record, code })}>
      <span>{label}</span>
      {source}
    </button>
  );
}

function LedgerReading({ record, code, onClose }) {
  const { day, entries, definitions } = record;
  const entry = entries[code];
  const definition = definitions?.[code];
  const dialog = useRef(null);
  useLayoutEffect(() => {
    const reading = dialog.current;
    reading.showModal();
    reading.querySelector("h2").focus({ preventScroll: true });
    return () => reading.close();
  }, []);

  function close() {
    dialog.current.close();
    onClose();
  }

  return (
    <dialog
      className="app-dialog ledger-reading" ref={dialog} aria-labelledby="record-heading"
      onCancel={(event) => { event.preventDefault(); close(); }}
      onClick={(event) => { if (event.target === dialog.current) close(); }}
    >
      <div>
        <div className="panel-heading">
          <h2 id="record-heading" tabIndex={-1}>Day {day} · {entry.null ? "Null" : entry.mode === "O" ? "Open" : "Constrained"}</h2>
          <button className="icon-button" aria-label="Close" onClick={close}><Icon name="close" /></button>
        </div>
        {definition && <WagerIdentity wager={definition} meta={`Revision ${definition.revision}`} />}
        {definition && !entry.null
          ? <SideDefinition wager={definition} side={entry.side} />
          : <p>{!definition && `${code} · `}<span className={ledgerCodeClass(notation(entry))}>{notation(entry)}</span></p>}
      </div>
    </dialog>
  );
}

function focusEntry(event) {
  const target = event.target;
  if (target.closest("td")) {
    const previous = event.currentTarget.querySelector('tbody button[tabindex="0"]');
    if (previous !== target) {
      if (previous) previous.tabIndex = -1;
      target.tabIndex = 0;
    }
  }
}

// Respect the header, the phone dock and the two sticky Ledger axes on Tab.
function revealFocus({ target, relatedTarget }) {
  if (target.tabIndex < 0 || !target.matches(":focus-visible") || target.closest("dialog")) return;
  const show = () => target.scrollIntoView({ behavior: "instant", block: "nearest", inline: "nearest" });
  show();
  // Firefox can scroll to a textarea's old caret after rapid Tab presses.
  if (relatedTarget?.tagName === "TEXTAREA") {
    window.requestAnimationFrame(() => { if (document.activeElement === target) show(); });
  }
}

// The ordered trace stays still when the user reads a cell or follows a column.
const LedgerRows = memo(function LedgerRows({ displayLedger, wagerColumns, setReading }) {
  const firstRow = displayLedger.findIndex((day) => Object.keys(day.entries).length > 0);
  const firstCell = wagerColumns.find((wager) => displayLedger[firstRow]?.entries[wager.code]);
  return (
    <tbody>
      {displayLedger.map((record, row) => (
        <tr key={record.day}>
          <th scope="row">{String(record.day).padStart(3, "0")}</th>
          {wagerColumns.map((wager) => {
            const entry = record.entries[wager.code];
            const definition = record.definitions?.[wager.code];
            const code = entry ? notation(entry) : "";
            const detail = entry && definition && !entry.null
              ? `${sideText(definition, entry.side)} · ${entry.mode === "O" ? "Open" : "Constrained"} · revision ${definition.revision}`
              : entry?.null ? "Null" : code;
            return (
              <td key={wager.code}>
                {entry && (
                  <button
                    className={ledgerCodeClass(code)}
                    tabIndex={row === firstRow && firstCell === wager ? 0 : -1}
                    aria-label={`${code} · Day ${record.day} · ${wager.code} · ${detail}`}
                    aria-haspopup="dialog"
                    title={detail}
                    onClick={() => setReading({ record, code: wager.code })}
                  >
                    {code}
                  </button>
                )}
              </td>
            );
          })}
        </tr>
      ))}
    </tbody>
  );
});

function LedgerSurface({ wagers, ledger, day, navigate }) {
  const [reading, setReading] = useState(null);
  const [selected, setSelected] = useState(null);
  const displayLedger = useMemo(
    () => [...ledger].sort((left, right) => right.day - left.day),
    [ledger],
  );
  const wagerColumns = useMemo(() => {
    const recorded = recordedWagers(ledger);
    const known = wagers.filter((wager) => !wager.retired || recorded.has(wager.code));
    for (const wager of known) recorded.delete(wager.code);
    return [...known, ...recorded.values()];
  }, [ledger, wagers]);

  const selectedWager =
    wagerColumns.find((wager) => wager.code === selected) || wagerColumns[0] || null;
  const selectedMemory = selectedWager ? memory(ledger, selectedWager.code) : null;

  function showMemory(event, code) {
    setSelected(code);
    // Anchor a short phone to the column headings if the pair is below
    // the dock. A keyboard user keeps their place on the selected button.
    if (event.detail && window.matchMedia("(max-width: 860px)").matches) {
      window.requestAnimationFrame(() => {
        const pair = document.querySelector(".memory-pair");
        const dock = document.querySelector(".primary-nav").getBoundingClientRect();
        if (pair && dock.top > window.innerHeight / 2 && pair.getBoundingClientRect().bottom > dock.top) {
          document.querySelector(".ledger-machine")?.scrollIntoView({
            block: "start", behavior: motionReduced() ? "instant" : "smooth",
          });
        }
      });
    }
  }

  function downloadLedger() {
    const text = exportText(wagers, ledger);
    const blob = new Blob([text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "atdu-ledger.txt";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  if (!ledger.length) {
    const destination = initialView({ wagers, day });
    return (
      <section className="surface surface--ledger">
        <div className="empty-state">
          <FieldFigure name="ledger" />
          <span className="eyebrow">Ledger</span>
          <h1>The Ledger is empty</h1>
          <p>{!day ? <><span>The first Flip binds a Day.</span> The next records it.</>
            : reconciled(day) ? `Day ${day.day} is ready to record.` : `Reconcile Day ${day.day} before recording it.`}</p>
          <button className="button button--primary" onClick={() => navigate(destination)}>
            Go to {NAVIGATION.find(({ id }) => id === destination).label}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="surface surface--ledger">
      <div className="surface-heading">
        <div>
          <span className="eyebrow">Ledger</span>
          <h1>Persistent trace</h1>
        </div>
        <button className="button button--quiet" onClick={downloadLedger}><Icon name="export" />Export</button>
      </div>

      <div className="ledger-layout">
        <div className="ledger-machine">
          <span className="sr-only" id="ledger-keys">Use the arrow keys to follow a Day or a Wager. Press Enter to read an entry.</span>
          <div className="ledger-scroll" ref={watchRegister}>
            <table className="ledger-table" aria-label="Ledger" aria-describedby="ledger-keys" onFocus={focusEntry} onKeyDown={followEntry}>
              <colgroup>
                <col />
                {wagerColumns.map((wager) => (
                  <col key={wager.code} className={selectedWager === wager ? "is-column" : ""} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  <th scope="col" aria-sort="descending">Day</th>
                  {wagerColumns.map((wager) => (
                    <th key={wager.code} scope="col">
                      <button
                        className={selectedWager?.code === wager.code ? "is-selected" : ""}
                        onClick={(event) => showMemory(event, wager.code)}
                        title={wager.scope}
                        aria-pressed={selectedWager?.code === wager.code}
                        aria-controls="wager-memory"
                      >
                        {wager.code}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <LedgerRows displayLedger={displayLedger} wagerColumns={wagerColumns} setReading={setReading} />
            </table>
          </div>
          <div className="ledger-legend" aria-label="Ledger notation">
            <span><i className="legend-side legend-side--a" />A</span>
            <span><i className="legend-side legend-side--b" />B</span>
            <span><i className="legend-channel legend-channel--open" />Open</span>
            <span><i className="legend-channel legend-channel--constrained" />Constrained</span>
            <span><b>∅</b> Null</span>
          </div>
        </div>

        {selectedWager && selectedMemory ? (
          <div className="memory-panel" id="wager-memory" aria-live="polite" aria-atomic="true">
            <h2 className="eyebrow">Wager</h2>
            <WagerIdentity key={selectedWager.code} wager={selectedWager} className="memory-panel__head" />
            <div className="memory-pair">
              {["L", "K"].map((key) => (
                <MemorySlot key={key} ledger={ledger} code={selectedWager.code}
                  reference={key} side={selectedMemory[key]} setReading={setReading} />
              ))}
            </div>
            {selectedWager.scope && (
              <div className="memory-panel__definitions" key={`sides-${selectedWager.code}`}>
                <span className="eyebrow">
                  {selectedWager.retired ? "Retired" : selectedWager.retired === false ? "Current definition" : "Last definition"}
                  {" · r"}{selectedWager.revision}
                </span>
                <WagerGeometry wager={selectedWager} />
              </div>
            )}
          </div>
        ) : null}
        {reading && <LedgerReading {...reading} onClose={() => setReading(null)} />}
      </div>
    </section>
  );
}

const SIMULATION_POLICIES = [0, 0.25, 0.5, 0.75, 1];

function binomialDistribution(n) {
  const values = [];
  let coefficient = 1;
  for (let k = 0; k <= n; k += 1) {
    if (k > 0) coefficient = (coefficient * (n - k + 1)) / k;
    values.push(coefficient * (0.5 ** n));
  }
  return values;
}

function FairDistribution({ title, left, right, leftCount, total, observedInWindow }) {
  const bars = binomialDistribution(20);
  const maximum = Math.max(...bars);
  return (
    <div className="fair-distribution">
      <div className="fair-distribution__head">
        <div>
          <small>{title}</small>
          <strong>{left} / <span>{right}</span></strong>
        </div>
        <span>{leftCount} / {total}<small>{total ? `${Math.round((leftCount / total) * 100)}% ${left}` : "—"}</small></span>
      </div>
      <div className="binomial-bars" role="img" aria-label={`Theoretical distribution for 20 fair tosses. The last 20 simulated tosses included ${observedInWindow} ${left} results.`}>
        {bars.map((probability, count) => (
          <i
            key={count}
            className={count === observedInWindow ? "is-observed" : ""}
            style={{ height: `${(probability / maximum) * 100}%` }}
            title={`${count} ${left}`}
          />
        ))}
      </div>
      <div className="binomial-axis" aria-hidden="true">
        <span>0</span><b>{left} · {observedInWindow} of 20</b><span>20</span>
      </div>
    </div>
  );
}

function runSimulation() {
  const simulation = SIMULATION_POLICIES.map((p) => {
    const series = simulate(p, 365, Math.random);
    return {
      p,
      observed: series.at(-1)?.pi || 0,
      theory: piTheory(p),
    };
  });
  const series = simulate(0.5, 1024, Math.random);
  const references = series.filter((step) => step.reference);
  const chain = {
    openCount: series.filter((step) => step.mode === "O").length,
    conditionTotal: series.length,
    lastCount: references.filter((step) => step.reference === "L").length,
    referenceTotal: references.length,
    recentOpen: series.slice(-20).filter((step) => step.mode === "O").length,
    recentLast: references.slice(-20).filter((step) => step.reference === "L").length,
  };
  return { simulation, chain };
}

function RuleSurface({ onReset, onClose, snapshotId }) {
  const [{ simulation, chain }, setRun] = useState(runSimulation);
  const confirmation = useRef(null);
  // Confirmation belongs to the snapshot that was on screen. Close the
  // native dialog so focus returns to its trigger if another tab changes it.
  useLayoutEffect(() => {
    if (confirmation.current.open) confirmation.current.close();
  }, [snapshotId]);

  const position = (value) => `${value * 100}%`;
  const percent = (value) => `${Math.round(value * 100)}%`;

  return (
    <section className="surface surface--rule">
      <div className="surface-heading">
        <div>
          <span className="eyebrow">Rules</span>
          <h1 tabIndex={-1}>One mechanism</h1>
        </div>
        <button className="button button--quiet" onClick={onClose}>Close</button>
      </div>

      <div className="rule-stack">
        <article className="rule-card rule-card--lead">
          <span className="eyebrow">Wager</span>
          <h2>One shared field. One discriminant. Two positively defined Sides.</h2>
          <p>Define the Scope, what the Sides share and what differs. Bind the Wager before the Flip. Its Code carries its history across revisions. A bound Day keeps its own readings.</p>
          <div className="grammar-grid">
            {WAGER_STRUCTURES.map((structure) => (
              <div key={structure.key}>
                <span>{structure.label}</span>
                <StructureForm form={structure.form} />
              </div>
            ))}
          </div>
          <p><strong>Both Sides must be available.</strong> If either is unavailable or the Wager doesn’t apply, the whole Wager is Null. Declare it before the Flip to bypass the Coin. If availability changes later, use <strong>Null today</strong>. Neither changes memory.</p>
        </article>

        <article className="rule-card">
          <span className="eyebrow">Coin</span>
          <h2>The Coin makes fair uncertainty operative.</h2>
          <p>One Flip binds a Day. Each active Wager gets its own Condition toss. A second, independent toss selects a reference only when one is needed.</p>
          <div className="chain-map" role="group" aria-label="From Condition to registration">
            <div className="chain-node">
              <small>Environment</small>
              <b>Condition Coin</b>
              <span>½ Open · ½ Constrained</span>
            </div>
            <i aria-hidden="true">→</i>
            <div className="chain-branches">
              <span>
                <b>Open · YOU</b>
                <small>You decide the Side.</small>
              </span>
              <span>
                <b>Constrained · COIN</b>
                <small>You decide the first Constrained Side for each Wager, even after a run of Open entries.</small>
                <small>Once that Side is recorded, the Coin chooses between Last Side and Last Constrained Side with equal probability, even when they agree. It then inverts the selected Side.</small>
              </span>
            </div>
            <i aria-hidden="true">→</i>
            <div className="chain-node">
              <small>Ledger</small>
              <b>OA · OB · CA · CB · ∅</b>
              <span>The next Flip records the reconciled Day. Each recorded Side becomes the Last Side. A Constrained Side also becomes the Last Constrained Side.</span>
            </div>
          </div>
        </article>

        <article className="rule-card">
          <span className="eyebrow">Simulation</span>
          <h2>Two fair tosses, two different roles</h2>
          <p>Each toss has two equally likely outcomes and one bit of entropy. The bars show the distribution over 20 tosses. The marked bar shows the count in the last 20 simulated tosses.</p>
          <div className="fair-distributions">
            <FairDistribution
              title="Condition Coin"
              left="Open"
              right="Constrained"
              leftCount={chain.openCount}
              total={chain.conditionTotal}
              observedInWindow={chain.recentOpen}
            />
            <FairDistribution
              title="Coin as agent"
              left="Last Side"
              right="Last Constrained Side"
              leftCount={chain.lastCount}
              total={chain.referenceTotal}
              observedInWindow={chain.recentLast}
            />
          </div>
          <h2>Chain convergence across five Open policies</h2>
          <p>Both Sides stay available. For either Side, let <i>p</i> be the probability you choose it under Open. Its long-run share is <strong className="operator">(2 + 3<i>p</i>) / 7</strong>. The band spans <strong className="operator">2/7 to 5/7</strong>. Each row follows A over 365 resolutions and can fall outside that band.</p>
          <div className="simulation" role="table" aria-label="A share across five simulated Open policies" aria-live="polite" aria-atomic="true">
            <div className="simulation__head" role="row">
              <span role="columnheader">A on Open</span>
              <span aria-hidden="true" />
              <span role="columnheader">Observed A</span>
              <span role="columnheader">Expected A</span>
            </div>
            {simulation.map((row) => (
              <div className="simulation__row" role="row" key={row.p}>
                <strong role="cell">{percent(row.p)}</strong>
                <div className="simulation__track" aria-hidden="true">
                  <i className="simulation__bounds" style={{ left: position(PI_MIN), right: position(1 - PI_MAX) }} />
                  <i className="simulation__expected" style={{ left: position(row.theory) }} />
                  <i className="simulation__observed" style={{ left: position(row.observed) }} />
                </div>
                <b role="cell">{percent(row.observed)}</b>
                <span role="cell">{percent(row.theory)}</span>
              </div>
            ))}
          </div>
          <div className="simulation__foot">
            <p className="simulation__legend"><i /> observed <i /> expected</p>
            <button className="button button--quiet" onClick={() => setRun(runSimulation())}>Run again</button>
          </div>
        </article>

        <div className="rule-danger">
          <button className="text-button" aria-haspopup="dialog" onClick={() => confirmation.current.showModal()}>Reset all data</button>
          <dialog className="app-dialog" ref={confirmation} aria-labelledby="reset-heading"
            onClick={(event) => { if (event.target === confirmation.current) confirmation.current.close(); }}>
            <div>
              <h2 id="reset-heading">Erase all Wagers, the current Day, and the Ledger?</h2>
              <div className="reset-actions">
                <button className="button button--quiet" onClick={() => confirmation.current.close()}>Cancel</button>
                <button className="button button--danger" onClick={() => { confirmation.current.close(); onReset(); }}>Reset all data</button>
              </div>
            </div>
          </dialog>
        </div>
      </div>
    </section>
  );
}

const NAVIGATION = [
  { id: "wager", label: "Wagers" },
  { id: "today", label: "Today" },
  { id: "coin", label: "Coin" },
  { id: "ledger", label: "Ledger" },
];

function initialView(state) {
  if (state.pendingReveal) return "coin";
  if (state.day && !reconciled(state.day)) return "today";
  if (!state.wagers.some((wager) => !wager.retired) && !state.day) return "wager";
  return "coin";
}

// A second tab may recover a Ticket. It must not reveal a live result
// ahead of the tab that committed it, nor play a second toss.
function savedTicket({ pendingReveal, day, ledger, wagers }, initialPhase) {
  if (!pendingReveal) return null;
  return {
    initialPhase,
    dayNumber: day.day,
    closingDay: ledger.find((record) => record.day === pendingReveal.closingDay),
    ...boundEntries(wagers, day),
  };
}

export default function App() {
  const [view, setView] = useState(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  // A draft survives a visit to another surface. Only Bind writes a Wager.
  const [builder, setBuilder] = useState(null);
  const draftScroll = useRef(0);
  const handoff = useRef(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const main = useRef(null);
  const returnGrip = useRef(false);
  const resumeToday = useRef(false);
  const rulesScroll = useRef(0);
  const [session, setSession] = useState(null);
  const [message, setMessage] = useState("");
  const current = useRef(null);
  const saving = useRef(false);
  const choices = useRef(null);

  const cancelHandoff = useCallback(() => {
    window.clearTimeout(handoff.current?.timer);
    handoff.current = null;
  }, []);

  const adopt = useCallback((snapshot) => {
    // A different copy can carry the same revision, for example after an
    // older build writes. A grip or Reset belongs to the exact visible copy.
    const next = { ...snapshot, id: (current.current?.id ?? 0) + 1 };
    current.current = next;
    setSession(next);
    setMessage("");
    return next;
  }, []);

  const refresh = useCallback(() => {
    const before = current.current;
    if (!before || before.temporary || saving.current) return;
    try {
      const next = readState(before);
      if (next === before) return;
      cancelHandoff();
      returnGrip.current = Boolean(document.activeElement?.closest(".coin-toss"));
      adopt({ ...next, event: savedTicket(next.state, "held") });
      if (isEmptyState(next.state)) {
        setBuilder(null);
        setRulesOpen(false);
        setView("wager");
        draftScroll.current = rulesScroll.current = 0;
      } else if (before.event && !next.state.pendingReveal) {
        setView((view) => view === "coin" ? "today" : view);
      }
    } catch {
      setMessage("ATDU can’t read the saved data. The stored copy is unchanged.");
    }
  }, [adopt, cancelHandoff]);

  useEffect(() => {
    let active = true;
    const unsubscribe = watchState(refresh);
    startSession().then((first) => {
      if (!active) return;
      adopt({ ...first, event: savedTicket(first.state, "settle") });
      setView(initialView(first.state));
      refresh();
    }).catch(() => {
      if (active) setMessage("ATDU can’t read the saved data. The stored copy is unchanged.");
    });
    return () => { active = false; unsubscribe(); };
  }, [adopt, refresh]);

  const event = session?.event;
  useEffect(() => () => event?.sound?.close(), [event]);

  // Each action belongs to the state that was visible when it was taken.
  // Never replay it on top of a different Day, Wager or availability.
  async function replaceState(change, reveal, base = session) {
    if (saving.current || base !== current.current) return false;
    saving.current = true;
    setMessage("");
    let conflict = false;
    try {
      const next = await saveState(base, change);
      if (!next) {
        conflict = true;
        return false;
      }
      return adopt(reveal ? { ...next, event: reveal() } : next);
    } catch {
      setMessage(base.state.pendingReveal
        ? "The Ticket is saved. Check browser storage and try again."
        : "This browser can’t save changes. Check storage and try again.");
      return false;
    } finally {
      saving.current = false;
      refresh();
      // The revision can reach another process before its localStorage
      // cache updates. Reread once after delivery, never repeat the action.
      if (conflict && current.current === base) window.setTimeout(refresh, 80);
      if (conflict && !base.event && !current.current.event) {
        setMessage("Another tab saved first. Your change wasn’t applied.");
      }
    }
  }

  function saveWagers(wagers) {
    return replaceState((state) => ({ ...state, wagers }));
  }

  // Several Sides can be tapped while storage is busy. Chain only these
  // edits, each against its own predecessor. An intervening tab breaks
  // the chain. A Flip or Reset can never be queued.
  function saveChoice(change) {
    const prior = choices.current;
    const pending = prior
      ? prior.then((base) => base && replaceState(change, null, base))
      : replaceState(change);
    choices.current = pending;
    pending.then(() => { if (choices.current === pending) choices.current = null; });
    return pending;
  }

  async function saveDay(update) {
    cancelHandoff();
    const pending = {};
    handoff.current = pending;
    const saved = await saveChoice((state) => ({ ...state, day: update(state.day) }));
    if (saved && pending === handoff.current && reconciled(saved.state.day)) {
      pending.timer = window.setTimeout(() => navigate("coin"), 360);
    }
  }

  function saveNextNull(update) {
    return saveChoice((state) => ({ ...state, nextNull: update(state.nextNull) }));
  }

  function commitNight(origin) {
    if (event || saving.current) return;
    let night;
    return replaceState((state) => {
      night = commitAndPrepareNight(state);
      const { ledger, day, nextNull, pendingReveal } = night;
      return { ...state, ledger, day, nextNull, pendingReveal };
    }, () => {
      haptic([16, 28, 18]);
      return {
        origin,
        dayNumber: night.day?.day,
        closingDay: night.closingDay,
        ...boundEntries(session.state.wagers, night.day),
        sound: startMechanicalSound(soundEnabled),
      };
    });
  }

  async function acknowledgeReveal() {
    if (session.state.pendingReveal) {
      if (!await replaceState((state) => ({ ...state, pendingReveal: null }))) return;
    } else {
      // Recording the last Day has no Tomorrow receipt to acknowledge.
      adopt({ ...session, event: null });
    }
    navigate(session.state.day ? "today" : "ledger");
  }

  async function reset() {
    if (!await replaceState(createEmptyAppState)) return;
    setBuilder(null);
    draftScroll.current = rulesScroll.current = 0;
    setRulesOpen(false);
    setView("wager");
  }

  // A changed commitment disarms the old grip. Keep a keyboard user on
  // the replacement grip, unless a modal or another control has focus.
  useLayoutEffect(() => {
    if (returnGrip.current && document.activeElement === document.body) {
      main.current?.querySelector('.coin-toss [role="slider"]')?.focus({ preventScroll: true });
    }
    returnGrip.current = false;
  }, [session]);

  // A new Day starts at its heading even if this tab was already on Today.
  const visibleDay = view === "today" && !event ? session?.state.day?.day : null;
  useLayoutEffect(() => {
    if (!view) return;
    window.scrollTo(0, rulesOpen ? 0 : rulesScroll.current);
    if (!rulesOpen) rulesScroll.current = 0;
    // Returning from a blocked Flip resumes at the Wager, never on
    // either Side. Enter Today and the navigation still start at the top.
    const target = resumeToday.current && main.current?.querySelector(".day-wager[tabindex]");
    resumeToday.current = false;
    if (target && !rulesOpen) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "nearest", behavior: "instant" });
    } else if (rulesOpen || document.activeElement === document.body) {
      (main.current?.querySelector(".surface:not([hidden]) h1[tabindex]") || main.current)?.focus({ preventScroll: true });
    }
    return cancelHandoff;
  }, [view, visibleDay, rulesOpen, cancelHandoff]);

  function navigate(destination) {
    cancelHandoff();
    if (view === destination && !rulesOpen) {
      window.scrollTo(0, 0);
      return;
    }
    if (builder && view === "wager") draftScroll.current = rulesOpen ? rulesScroll.current : window.scrollY;
    rulesScroll.current = builder && destination === "wager" ? draftScroll.current : 0;
    setRulesOpen(false);
    setView(destination);
  }

  function closeRules() {
    document.querySelector(".rules-button")?.focus({ preventScroll: true });
    setRulesOpen(false);
  }

  const notice = <StorageNotice message={message} temporary={session?.temporary}
    dismiss={session && !event ? () => setMessage("") : null} />;
  if (!session || !view) return message ? (
    <main className="app-main">
      <div className="empty-state">
        <Mark /><h1>ATDU</h1>{notice}
        <button className="button button--primary" onClick={() => window.location.reload()}>Retry</button>
      </div>
    </main>
  ) : <div className="app-loading" aria-label="Loading" />;

  const { wagers, ledger, day, nextNull } = session.state;

  return (
    <div className="app-shell" onPointerDownCapture={cancelHandoff} onKeyDown={(event) => {
      if (event.key === "Tab") cancelHandoff();
      if (rulesOpen && event.key === "Escape" && !event.target.closest("dialog")) {
        closeRules();
      }
    }}>
      <header className="app-header">
        <div className="app-bar">
          <button className="brand" onClick={() => navigate("coin")} title="Go to Coin">
            <Mark />
            <span><strong>ATDU</strong><small>Wager · Coin · Ledger</small></span>
            <span className="sr-only">Go to Coin</span>
          </button>

          <nav className="primary-nav" aria-label="Primary surfaces" style={{ "--tab": NAVIGATION.findIndex(({ id }) => id === view) }}>
            {NAVIGATION.map((item) => (
              <button
                key={item.id}
                className={!rulesOpen && view === item.id ? "is-current" : ""}
                onClick={() => { haptic(6); navigate(item.id); }}
                aria-current={!rulesOpen && view === item.id ? "page" : undefined}
              >
                <Icon name={item.id} />
                <strong>{item.label}</strong>
              </button>
            ))}
          </nav>

          <button className="rules-button" aria-pressed={rulesOpen} onClick={() => {
            if (rulesOpen) return closeRules();
            rulesScroll.current = window.scrollY;
            setRulesOpen(true);
          }}>
            <Icon name="rules" /><span>Rules</span>
          </button>
        </div>
      </header>

      <main className="app-main" ref={main} tabIndex={-1} onFocus={revealFocus}>
        {!event && notice}
        {rulesOpen && <RuleSurface snapshotId={session.id} onReset={reset} onClose={closeRules} />}
        <div hidden={rulesOpen}>
          {(view === "wager" || builder) && (
            <WagerSurface
              wagers={wagers} ledger={ledger} saveWagers={saveWagers} day={day} goCoin={() => navigate("coin")}
              builder={builder} setBuilder={setBuilder} hidden={view !== "wager"}
            />
          )}
          {view === "today" && (
            <TodaySurface key={day?.day} wagers={wagers} day={day} saveDay={saveDay} goCoin={() => navigate("coin")} goWager={() => navigate("wager")} />
          )}
          {view === "coin" && !rulesOpen && (
            <CoinSurface
              wagers={wagers}
              ledger={ledger}
              day={day}
              nextNull={nextNull}
              snapshotId={session.id}
              saveNextNull={saveNextNull}
              commitNight={commitNight}
              soundEnabled={soundEnabled}
              setSoundEnabled={setSoundEnabled}
              goWager={() => navigate("wager")}
              goToday={() => {
                resumeToday.current = !reconciled(day);
                navigate("today");
              }}
            />
          )}
          {view === "ledger" && <LedgerSurface wagers={wagers} ledger={ledger} day={day} navigate={navigate} />}
        </div>
      </main>
      {event && <FlipEvent key={session.id} {...event} wagers={wagers} ledger={ledger} notice={notice} onFinished={acknowledgeReveal} />}
    </div>
  );
}

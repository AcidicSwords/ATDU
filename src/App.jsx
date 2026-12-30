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
import {
  isEmptyState, makeBackup, parseBackup, readState, restoreState, saveState, startSession, watchState,
} from "./storage.js";
import {
  createEmptyAppState,
  readSide,
  TEXT_LIMITS,
  WAGER_LEAD,
  WAGER_STRUCTURES,
  normalizeCode,
  sameWagerDefinition,
  structureFor,
  updateWager,
  validateWagerDraft,
} from "./model.js";
import { Icon, Mark, FieldFigure } from "./Marks.jsx";
import { BRAKE_AT, FLIP_MS, LAND_MS, startMechanicalSound } from "./coin/mechanics.js";
import { PhysicalCoin } from "./coin/Coin.jsx";
import "./App.css";
import "./coin/Coin.css";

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
      {message || "Closing or reloading this tab will erase your changes."}
      {message && dismiss && <button aria-label="Dismiss message" onClick={dismiss}><Icon name="close" /></button>}
    </p>
  );
}

function Reading({ wager, side }) {
  const { text, lead, left, operator, right, symbol } = readSide(wager, side);
  if (!text || !symbol) return text;
  const opening = lead && <span className="reading-lead">{lead}</span>;
  const link = operator && <span className="operator">{operator}</span>;
  return (
    <>
      {left ? (
        <>{opening}{lead && " "}<span data-term="X">{left}</span>{" "}{link}{" "}</>
      ) : (lead || operator) && (
        <><span className="reading-start">{opening}{lead && operator && " "}{link}</span>{" "}</>
      )}
      <span data-term={symbol}>{right}</span>
    </>
  );
}

// Show the same pair in the editor and Rules. Only the editor accepts a selection.
function StructureList({ selected, onSelect, structures = WAGER_STRUCTURES }) {
  const id = useId();
  const Row = onSelect ? "label" : "div";
  // Move the common opening into the headings only when it applies to
  // every row. Each radio still has both full readings as its name.
  const common = `${WAGER_LEAD} `;
  const lead = structures.every(({ readings }) => readings[0].startsWith(common)) ? common : "";
  return (
    <div className={onSelect ? "structure-picker" : "grammar-grid"} data-full-rows={!lead || undefined}
      role={onSelect ? "radiogroup" : "group"} aria-labelledby={id}>
      <div className="structure-row structure-heading">
        <span id={id}>Structure</span>
        {["A", "B"].map((side) => (
          <span key={side} className="structure-side">
            <span className={`side-marker ink-${side.toLowerCase()}`}>{side}</span>
            {lead && <span aria-hidden="true">{lead.trim()}…</span>}
          </span>
        ))}
      </div>
      {structures.map(({ key, label, readings: [a, b] }) => (
        <Row key={key} className="structure-row">
          <span className="structure-name">
            {onSelect && <input type="radio" name="structure" value={key}
              checked={key === selected} onChange={() => onSelect(key)} />}
            {label}
          </span>
          <span><span className="sr-only">Side A {lead}</span>{a.slice(lead.length)}</span>
          <span><span className="sr-only">Side B {lead}</span>{b.slice(lead.length)}</span>
        </Row>
      ))}
    </div>
  );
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

function WagerIdentity({ wager, meta = wager.scope && structureLabel(wager), className = "" }) {
  return (
    <span className={`wager-identity ${className}`}>
      <strong>{wager.code}</strong>
      {wager.scope && <span>{wager.scope}</span>}
      {meta && <small>{meta}</small>}
    </span>
  );
}

// Check only the joins in the two displayed sentences. Leave the wording
// editable even when a repetition is intentional, as in a name or title.
function wordingHints(preview) {
  const hints = {};
  function check(field, before, after, side) {
    if (!before || !after || hints[field]) return;
    const left = before.split(" ");
    const right = after.toLowerCase().split(" ");
    // At most the fixed words can overlap. Check “at most” before “at”.
    for (let n = Math.min(left.length, right.length); n > 0; n--) {
      const phrase = left.slice(-n).join(" ");
      if (phrase.toLowerCase() === right.slice(0, n).join(" ")) {
        hints[field] = `“${phrase}” appears twice on side ${side}.`;
        return;
      }
    }
  }
  for (const side of ["A", "B"]) {
    const { lead, left, operator, right, symbol } = readSide(preview, side);
    check("X", lead, left ?? right, side);
    check("X", left, operator, side);
    check(symbol, operator, right, side);
  }
  const verb = preview.variables.verb ?? preview.variables.result;
  if (verb && !hints.X && /^(?:I(?:['’](?:ll|m|d|ve))?|to|not|do not|don['’]t)\s/i.test(verb)) {
    hints.X = `Enter the words that follow “${WAGER_LEAD}”.`;
  }
  return hints;
}

function Field({ label, hint, error, errorId, value, limit, onChange, ...input }) {
  const id = useId();
  const code = limit === TEXT_LIMITS.code;
  const attributes = {
    id, value, required: true, maxLength: limit, enterKeyHint: "next",
    onChange: (event) => onChange(event.target.value.replace(/[\r\n\t]/g, " ").slice(0, limit)),
    "aria-invalid": Boolean(error),
    "aria-describedby": errorId || (hint || error ? `${id}-hint` : undefined),
    ...input,
  };

  return (
    <div className={`field${error ? " is-invalid" : ""}`}>
      <label className="field__label" htmlFor={id}>{label}</label>
      {code ? <input {...attributes} /> : (
        <div className="field__writer">
          <textarea rows={1} {...attributes} />
          <span aria-hidden="true">{value || input.placeholder}&#8203;</span>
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

function WagerBuilder({ initial, stale, existingCodes, onPlace, onCancel }) {
  const [identity, setIdentity] = useState({
    code: initial?.code ?? "", scope: initial?.scope ?? "", constructor: initial?.constructor ?? "NOT",
  });
  // Structures can share a field name without sharing a phrase.
  const [fields, setFields] = useState(() => initial?.variables ? { [initial.constructor]: initial.variables } : {});
  const draft = { ...identity, ...fields[identity.constructor] };
  const [attempted, setAttempted] = useState(false);
  const validation = validateWagerDraft(draft, existingCodes, initial?.code);
  const structures = WAGER_STRUCTURES.map((item) => item.key === initial?.constructor ? structureFor(initial) : item);
  const { terms, readings } = structureFor(draft);
  const { valid, candidate, overflow } = validation;
  const unchanged = Boolean(initial && valid && sameWagerDefinition(initial, validation.wager));
  const shownError = (key) => overflow[key] || (attempted ? validation.errors[key] : null);

  const routeHint = useId();
  const routeError = !overflow.routeA && !overflow.routeB && shownError("routeA") === shownError("routeB")
    ? shownError("routeA") : null;
  const preview = {
    code: candidate.code || "—",
    scope: overflow.scope ? "Scope" : candidate.scope || "Scope",
    constructor: candidate.constructor,
    variables: { ...candidate.variables },
  };
  terms.forEach(({ name, symbol }) => {
    if (overflow[name] || !preview.variables[name]) preview.variables[name] = symbol;
  });

  const hints = wordingHints(preview);
  const setIdentityField = (key, value) => setIdentity((current) => ({ ...current, [key]: value }));
  function setTerm(key, value) {
    const type = identity.constructor;
    setFields((current) => ({ ...current, [type]: { ...current[type], [key]: value } }));
  }

  // Each term is one phrase, even when it wraps. The selected structure
  // takes one stop in the same order as Tab.
  function advance(event) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    const form = event.currentTarget;
    const fields = [...form.querySelectorAll('input[name="code"]:enabled, input:checked, textarea')];
    const index = fields.indexOf(event.target);
    if (index < 0) return;
    event.preventDefault();
    if (event.repeat) return;
    const next = fields[index + 1];
    if (next) next.focus();
    else form.requestSubmit();
  }

  function submit(event) {
    event.preventDefault();
    if (!valid) {
      setAttempted(true);
      const form = event.currentTarget;
      window.requestAnimationFrame(() => {
        const first = form.querySelector("[aria-invalid='true']");
        first?.focus({ preventScroll: true });
        if (first?.closest(".builder__identity")) window.scrollTo(0, 0);
        else first?.closest(".field")?.scrollIntoView({ block: "nearest", behavior: "instant" });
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
    <form className="builder" onSubmit={submit} onKeyDown={advance} noValidate>
      <div className="panel-heading">
        <h1 tabIndex={-1}>{initial ? "Edit wager" : "New wager"}</h1>
        {onCancel ? (
          <button className="icon-button" type="button" onClick={onCancel} aria-label="Close">
            <Icon name="close" />
          </button>
        ) : null}
      </div>

      <div className="builder__identity">
        <Field
          label="Code" name="code" hint={initial ? null : "1–2 letters or digits"}
          value={draft.code} limit={TEXT_LIMITS.code} error={shownError("code")}
          onChange={(value) => setIdentityField("code", normalizeCode(value))}
          disabled={Boolean(initial)} autoCapitalize="characters" autoComplete="off" pattern="[A-Z0-9]{1,2}"
        />
        <Field
          label="Scope" name="scope" hint="When does this wager apply?"
          value={draft.scope} limit={TEXT_LIMITS.scope} error={shownError("scope")}
          onChange={(value) => setIdentityField("scope", value)}
        />
      </div>

      <StructureList structures={structures} selected={draft.constructor} onSelect={(key) => {
        haptic(8);
        setIdentityField("constructor", key);
        setAttempted(false);
      }} />

      <div className="builder__definition" key={draft.constructor}>
        {terms.map(({ name: key, label, example, symbol }) => (
          <Field
            key={key}
            name={symbol}
            enterKeyHint={key === terms.at(-1).name ? "done" : "next"}
            label={`${symbol} — ${label}`} hint={hints[symbol]} value={draft[key] ?? ""} limit={TEXT_LIMITS.term}
            error={shownError(key)} placeholder={`e.g. ${example}`}
            autoCapitalize={readings[0].startsWith(symbol) ? "sentences" : "none"}
            errorId={routeError && (key === "routeA" || key === "routeB") ? routeHint : undefined}
            onChange={(value) => setTerm(key, value)}
          />
        ))}
        {routeError && <span id={routeHint} className="field__hint" role="alert">{routeError}</span>}
      </div>

      <div className="builder__proof">
        <div className="builder__preview">
          <span className="eyebrow">Preview</span>
          <div className="wager-ticket" key={draft.constructor}>
            <WagerIdentity wager={preview} className="wager-ticket__head" />
            <WagerGeometry wager={preview} />
          </div>
        </div>

        {stale ? (
          <p className="form-status" role="alert">This wager changed in another tab. Close the editor to see the saved version.</p>
        ) : initial && (
          <p className="form-status">Edits keep this wager’s code and history.</p>
        )}
        <div className="builder__actions">
          {onCancel && <button type="button" className="button button--quiet" onClick={onCancel}>Cancel</button>}
          <button type="submit" className="button button--primary" disabled={unchanged || stale}>
            {initial ? "Save changes" : "Save wager"}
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
            {onEdit ? <button className="text-button" onClick={onEdit}><Icon name="edit" />Edit</button> : null}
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
          initial={original}
          stale={stale}
          existingCodes={[...wagers.map((wager) => wager.code), ...Object.keys(day?.wagers ?? {}), ...recordedWagers(ledger).keys()]}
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
            <Icon name="plus" />New wager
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
                ? "Edit or retire this wager before the next flip."
                : day
                ? !day.wagers[wager.code]
                  ? `Starts on Day ${day.day + 1}.`
                  : (day.wagers[wager.code].definition?.revision || 1) !== (wager.revision || 1)
                    ? `Changes take effect on Day ${day.day + 1}.`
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
          <h1>{wagers.length || ledger.length || day ? "No active wagers" : "No wagers yet"}</h1>
          {day && <p>Day {day.day} is still in progress.</p>}
          <button className="button button--primary" id="bind-wager" onClick={() => edit()}>
            <Icon name="plus" />New wager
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
                  ? `Still included on Day ${day.day}.`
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

function SideDefinition({ wager, side }) {
  return (
    <span className={`side-definition side-definition--${side.toLowerCase()}`}>
      <SideContent wager={wager} side={side} />
    </span>
  );
}

function canChoose(entry) {
  return entry.mode === "O" || entry.seed;
}

// The first C and an O offer the same two controls. A fixed result
// always uses the current day's wording, including after an edit.
function FixedSide({ wager, side }) {
  return (
    <div className={`locked-resolution locked-resolution--${side.toLowerCase()}`}>
      <SideContent wager={wager} side={side} />
    </div>
  );
}

const RELEASE_MS = 480;
const PHASE_MS = {
  record: 900, day: 720, load: 450,
  spin: FLIP_MS * BRAKE_AT, brake: FLIP_MS * (1 - BRAKE_AT), land: 1500,
};

function FlipEvent({ origin, dayNumber, closingDay, wagers, results, predeclaredNulls = [], sound, onFinished, notice, initialPhase = null }) {
  // With no tosses, go straight to the saved day or the final ledger row.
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
  const flight = FLIP_MS * pace;
  const landDuration = Math.min(LAND_MS, PHASE_MS.land * pace);

  const advancePhase = useCallback(() => {
    switch (phase) {
      case "record": return setPhase(afterRecord);
      case "day":
      case "land":
        if (index + 1 >= results.length) return setPhase("settle");
        setIndex(index + 1);
        return setPhase("load");
      case "load": return setPhase("spin");
      case "spin": return setPhase("brake");
      case "brake": return setPhase("land");
    }
  }, [phase, index, results.length, afterRecord]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  // Leave the grip exactly once. Measure the resting position before moving
  // the Coin. An interrupted animation must never become the next origin.
  const releasing = phase === firstPhase && !settled;
  useLayoutEffect(() => {
    if (reducedMotion || (index >= 0 && phase !== "load")) return;
    const token = dialogRef.current.querySelector(".physical-coin");
    if (!token?.animate) return;
    const first = releasing ? origin?.rect : previousSeat.current;
    const end = token.getBoundingClientRect();
    previousSeat.current = end;
    if (!first || !end.width) return;
    const dx = first.left - end.left + (first.width - end.width) / 2;
    const dy = first.top - end.top + (first.height - end.height) / 2;
    if (Math.hypot(dx, dy, first.width - end.width) < 2) return;
    const start = { transform: `translate(${dx}px, ${dy}px) scale(${first.width / end.width})` };
    const arc = { transform: `translate(${dx * .38}px, ${dy * .38 - 30}px) rotate(-6deg)` };
    const rest = { transform: "none" };
    // Only the initial release has an arc. Follow a change of layout
    // between wagers without starting another toss.
    const travel = token.animate(releasing ? [start, arc, rest] : [start, rest], {
      duration: releasing ? RELEASE_MS : Math.min(260, PHASE_MS.load * pace),
      easing: "cubic-bezier(.24,.44,.26,.99)",
    });
    return () => travel.cancel();
  }, [index, origin, phase, releasing, reducedMotion, pace]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (settled) {
      dialog.querySelector("#ticket-heading")?.focus({ preventScroll: true });
      return;
    }
    const stage = dialog.querySelector(".event-stage--machine");
    if (!stage) return;
    const readings = stage.querySelector(".flip-readings");
    const focus = phase === "land" ? readings : stage.querySelector(".coin-flight");
    function reveal() {
      // Keep the coin on its seat when a long pair gives way to one side.
      // On a short screen reserve only the visible part of the pair.
      if (phase !== "land") {
        const room = stage.clientHeight - readings.offsetTop;
        const height = Math.min(room, readings.getBoundingClientRect().height);
        readings.style.setProperty("--pair-height", `${Math.max(0, height)}px`);
      }
      const bounds = stage.getBoundingClientRect();
      const target = focus.getBoundingClientRect();
      const excess = target.bottom - bounds.bottom;
      if (excess > 1) stage.scrollTop += Math.min(excess + 8, target.top - bounds.top);
    }
    reveal();
    const resize = new ResizeObserver(reveal);
    resize.observe(stage);
    if (focus !== readings) resize.observe(focus);
    resize.observe(readings);
    return () => resize.disconnect();
  }, [phase, settled]);

  useEffect(() => {
    switch (phase) {
      case "held": return;
      case "record": haptic(18); sound?.print(); break;
      case "load": haptic(8); sound?.load(); break;
      case "spin":
      case "brake":
        if (!reducedMotion) sound?.spin(flight, phase === "brake");
        break;
      case "land": haptic(18); sound?.land(landDuration); break;
      case "settle": if (!initialPhase) haptic(18); sound?.stopTicks(); sound?.print(); return;
    }
    const duration = PHASE_MS[phase] * (current ? pace : 1);
    const timer = window.setTimeout(advancePhase, reducedMotion ? Math.min(duration, 520) : duration);
    return () => window.clearTimeout(timer);
  }, [advancePhase, phase, current, pace, flight, landDuration, reducedMotion, sound, initialPhase]);

  // Show one flight per wager. The face tracks the first toss only.
  const startFace = Number(results[index - 1]?.mode === "C");
  const landed = phase === "land";
  const turning = phase === "spin" || phase === "brake";
  function advance() {
    if (phase === "load" || turning) setPhase("land");
    else advancePhase();
  }
  const cast = releasing && !reducedMotion;
  const motion = cast ? "cast" : !reducedMotion && (turning || landed) ? phase : "still";
  const showFace = landed || (turning && !reducedMotion) ? Number(current.mode === "C") : startFace;
  const duration = cast ? RELEASE_MS : turning ? flight : landed ? landDuration : 0;
  const token = !settled && results.length > 0 && (
    <PhysicalCoin
      from={startFace} to={showFace}
      lift={cast ? origin.lift : 0}
      motion={motion} duration={duration}
    />
  );

  return (
    <dialog
      className="flip-event"
      data-phase={phase}
      aria-label={hasUpcomingDay ? `Day ${dayNumber} results` : `Record Day ${closingDay.day}`}
      ref={dialogRef}
      onCancel={(event) => {
        event.preventDefault();
        setPhase("settle");
      }}
    >
      <div
        className={`machine-shell machine-shell--${settled ? "settle" : phase}`}
        onClick={(event) => {
          if (!settled && !event.target.closest("button")) advance();
        }}
      >
        <div className="machine-shell__brand">
          <div><Mark /> ATDU</div>
          {!settled && results.length > 0 && (
            <>
              <button className="event-advance" onClick={advance}>Next</button>
              <button className="event-reveal-all" onClick={() => setPhase("settle")}>Show results</button>
            </>
          )}
        </div>

        {phase === "record" ? (
          <div className="event-stage event-stage--record">
            {token}
            <h2>Day {closingDay.day} recorded</h2>
            <LedgerTape day={closingDay} wagers={wagers} />
          </div>
        ) : null}

        {phase === "day" ? (
          <div className="event-stage event-stage--day">
            {token}
            <h2>Day {dayNumber}</h2>
          </div>
        ) : null}

        {current && !settled && (
          <div className="event-stage event-stage--machine" key={wager.code} role="status" aria-atomic="true">
            <WagerIdentity wager={wager} meta={`${index + 1} / ${results.length}`} className="loaded-wager" />
            <div className="coin-flight">
              {token}
              {canChoose(current) && landed && <strong className="flip-either">Either side</strong>}
            </div>
            <div className="flip-readings">
              {landed && !canChoose(current)
                ? <FixedSide wager={wager} side={current.side} />
                : <WagerGeometry wager={wager} />}
            </div>
          </div>
        )}

        {held ? (
          <div className="event-stage event-stage--settle">
            <h2 id="ticket-heading" tabIndex={-1}>Day {dayNumber} started in another tab</h2>
          </div>
        ) : phase === "settle" ? (
          <div className="event-stage event-stage--settle" ref={watchRegister} tabIndex={0} aria-labelledby="ticket-heading">
            <h2 id="ticket-heading" tabIndex={-1}>{hasUpcomingDay ? `Day ${dayNumber}` : `Day ${closingDay?.day} recorded`}</h2>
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
              {held ? "Show results" : hasUpcomingDay ? "Go to Today" : "View Ledger"} <Icon name="next" />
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
      {orderedCodes(wagers, day.entries).map((code) => {
        const mark = notation(day.entries[code]);
        return <span key={code}>{code} <b className={ledgerCodeClass(mark)}>{mark}</b></span>;
      })}
    </div>
  );
}

// Results and Today use the same saved definition. Only Today has controls.
function DayWager({ entry, ticket = false, onSide, onNull }) {
  const { definition: wager, code, side, nulled, predeclared } = entry;
  const block = ticket ? "register-state" : "day-wager";
  const status = nulled ? "null" : entry.mode === "O" ? "open" : "constrained";
  let reading;
  if (nulled) {
    reading = (
      <div className="null-object">
        <strong aria-hidden="true">∅</strong>
        <span>Skipped</span>
      </div>
    );
  } else if (!canChoose(entry)) {
    reading = <FixedSide wager={wager} side={side} />;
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
      <WagerIdentity wager={wager} meta={ticket && !nulled && !side && "Either side"} className="day-wager__head" />
      {reading}
      {!ticket && !predeclared && (
        <div className="day-wager__actions">
          {!nulled && !side && <span>Choose a side</span>}
          <button className="text-button" onClick={() => onNull(code, !nulled)}>
            {nulled ? "Undo skip" : "Skip today"}
          </button>
        </div>
      )}
    </article>
  );
}

// Match the Ledger columns, even for integer-like Codes that Object.keys
// would move to the front. Keep Codes found only in a historical record.
function orderedCodes(wagers, entries) {
  const codes = new Set([...wagers.map(({ code }) => code), ...Object.keys(entries)]);
  return [...codes].filter((code) => Object.hasOwn(entries, code));
}

// Results and Today list wagers in toss order, with skipped wagers last.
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
          <h1>No day in progress</h1>
          {!active && <p>{wagers.length ? "Add or restore a wager." : "Add a wager to start a day."}</p>}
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
    if (!current || !["A", "B"].includes(side) || !canChoose(current) || current.side === side) return;
    write(code, (state) => ({ ...state, side, nulled: false }));
  }

  function setNull(code, nulled) {
    const current = day.wagers[code];
    if (!current || current.predeclared || current.nulled === nulled) return;
    write(code, (state) => ({
      ...state,
      nulled,
      side: nulled && canChoose(state) ? null : state.side,
    }));
  }

  return (
    <section className="surface surface--today">
      <div className="surface-heading today-heading">
        <div>
          <span className="eyebrow">Today</span>
          <h1 tabIndex={-1}>Day {day.day}</h1>
        </div>
        <small role="status">{remaining ? `${remaining} left` : "Ready to record"}</small>
      </div>
      <div className="day-board day-board--plain">
        {entries.map((entry) => (
          <DayWager key={entry.code} entry={entry} onSide={setSide} onNull={setNull} />
        ))}
      </div>
      {!remaining ? <button className="button button--primary today-continue" onClick={goCoin}>Go to Coin <Icon name="next" /></button> : null}
    </section>
  );
}

function NextDayPreflight({ wagers, nextNull, day, dayNumber, onChange }) {
  const nullCount = wagers.filter((wager) => nextNull[wager.code]).length;
  return (
    <section className="next-day-preflight" aria-label="Wagers">
      {wagers.length > 1 && (
        <header className="next-day-preflight__head">
          <h2>Wagers</h2>
          <small>{wagers.length - nullCount} included · {nullCount} skipped</small>
        </header>
      )}
      <p className="next-day-preflight__intro">
        Include a wager only if it applies and both sides are available.
      </p>
      <div className="next-day-preflight__list">
        {wagers.map((wager) => (
          <NextDayChoice key={wager.code} wager={wager} day={day} dayNumber={dayNumber}
            isNull={Boolean(nextNull[wager.code])} onChange={onChange} />
        ))}
      </div>
    </section>
  );
}

function NextDayChoice({ wager, day, dayNumber, isNull, onChange }) {
  const [expanded, setExpanded] = useState(false);
  const bound = day?.wagers[wager.code]?.definition;
  const change = !day || bound?.revision === wager.revision ? "" : bound ? "Edited" : "New";

  return (
    <article className={`next-day-choice ${isNull ? "is-null" : "is-active"}`}>
      <button className="next-day-choice__toggle" type="button"
        aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <WagerIdentity wager={wager} className="next-day-choice__identity"
          meta={change ? <>{structureLabel(wager)} <span>· {change}</span></> : undefined} />
      </button>
      <div className="next-day-choice__control" role="group" aria-label={`${wager.code} availability for Day ${dayNumber}`}>
        {[false, true].map((skip) => (
          <button key={String(skip)} type="button"
            className={isNull === skip ? "is-selected" : ""}
            aria-pressed={isNull === skip}
            aria-disabled={isNull === skip}
            onClick={() => isNull !== skip && onChange(wager.code, skip)}
          >
            {skip ? "Skip" : "Include"}
          </button>
        ))}
      </div>
      {expanded && <WagerGeometry wager={wager} />}
    </article>
  );
}

const ARM_AT = 82;

function TossToFlip({ disabled, label, onCommit, action }) {
  const controlRef = useRef(null);
  const actions = useRef(null);
  const [progress, setProgress] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [release, setRelease] = useState(null);
  const drag = useRef(null);
  const armed = progress >= ARM_AT;
  const verb = action === "Start day" ? "start the day" : action === "Record" ? "record the day" : "flip";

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
          type="button" className="coin-toss__lift" aria-label="Lift coin" title="Lift coin"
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
          aria-valuetext={disabled ? undefined : armed ? `Press Enter to ${verb} or Escape to cancel.` : `${Math.round(progress)}% raised. Press Enter to lift the coin.`}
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
            <button className="button button--primary" onClick={commit}>{action}</button>
          </>
        ) : `Drag up to ${verb}`}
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
          <h1>No active wagers</h1>
          <p>{wagers.length ? "Add or restore a wager." : "Add a wager to start a day."}</p>
          <button className="button button--primary" onClick={goWager}>Go to Wagers</button>
        </div>
      </section>
    );
  }

  const upcomingDayNumber = nextDayNumber(ledger, day);
  const closingOnly = Boolean(day && !active.length);
  const action = closingOnly ? "Record" : allNull ? "Start day" : "Flip";
  const blocked = remaining
    ? `${remaining} ${remaining === 1 ? "wager" : "wagers"} left on Day ${day.day}.`
    : "Flip unavailable";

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
              <button className="text-button return-today" onClick={goToday}>
                <Icon name="back" /> {remaining ? "Back to Today" : `Review Day ${day.day}`}
              </button>
            </div>
          )}

          {needsRebind.length > 0 && (
            <div className="coin-blocker">
              <p>Edit or retire {needsRebind.map((wager) => wager.code).join(", ")} before the next flip.</p>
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
          {day && (canFlip || remaining > 0) && (
            <p>{!canFlip ? blocked
              : closingOnly ? `Save Day ${day.day} to the ledger.`
              : `Record Day ${day.day} and start Day ${upcomingDayNumber}.`}</p>
          )}
          <TossToFlip
            key={snapshotId}
            disabled={!canFlip}
            action={action}
            label={!canFlip ? blocked : closingOnly ? `Record Day ${day.day}`
              : allNull ? `Start Day ${upcomingDayNumber}` : `Flip for Day ${upcomingDayNumber}`}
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

// Both links open the original entry, including its wording at the time.
function MemorySlot({ ledger, code, reference, side, setReading }) {
  const last = reference === "L";
  const label = last ? "Last side" : "Last C entry";
  const record = side && ledger.findLast(({ entries }) =>
    entries[code]?.side === side && (last || entries[code].mode === "C")
  );
  if (!record) return (
    <div className="memory-slot">
      <span>{label}</span>
      <span className="memory-slot__empty">None yet</span>
    </div>
  );
  const tone = `memory-slot--${side.toLowerCase()}`;
  const source = (
    <>
      <span className="memory-slot__day">Day&nbsp;{record.day}</span>
      <span className="memory-slot__side"><i className="side-marker">{side}</i></span>
    </>
  );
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
  const result = entry.null ? "Skipped" : notation(entry);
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
          <h2 id="record-heading" tabIndex={-1}>Day {day} · {definition ? result : code}</h2>
          <button className="icon-button" aria-label="Close" onClick={close}><Icon name="close" /></button>
        </div>
        {definition && <WagerIdentity wager={definition} meta={`Revision ${definition.revision}`} />}
        {definition && !entry.null && <SideDefinition wager={definition} side={entry.side} />}
        {!definition && <p>{result}</p>}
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
  const body = useRef(null);
  // Arrow keys move the single tab stop. A day recorded by another tab
  // should leave that stop in place when it adds a row above it.
  useLayoutEffect(() => {
    if (!body.current.querySelector('button[tabindex="0"]')) {
      const first = body.current.querySelector("button");
      if (first) first.tabIndex = 0;
    }
  }, [displayLedger, wagerColumns]);
  return (
    <tbody ref={body}>
      {displayLedger.map((record) => (
        <tr key={record.day}>
          <th scope="row">{String(record.day).padStart(3, "0")}</th>
          {wagerColumns.map((wager) => {
            const entry = record.entries[wager.code];
            const definition = record.definitions?.[wager.code];
            const code = entry ? notation(entry) : "";
            const result = entry && !entry.null ? `Flip ${entry.mode} · Side ${entry.side}` : "Skipped";
            const detail = definition && entry && !entry.null
              ? `${readSide(definition, entry.side).text} · ${result} · Revision ${definition.revision}`
              : result;
            return (
              <td key={wager.code}>
                {entry && (
                  <button
                    className={ledgerCodeClass(code)}
                    tabIndex={-1}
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
    downloadFile(exportText(wagers, ledger), "text/plain", "atdu-ledger.txt");
  }

  if (!ledger.length) {
    const destination = day && reconciled(day) ? "coin" : initialView({ wagers, day });
    return (
      <section className="surface surface--ledger">
        <div className="empty-state">
          <FieldFigure name="ledger" />
          <span className="eyebrow">Ledger</span>
          <h1>No entries yet</h1>
          <p>{!day ? "Starting the next day records the current one."
            : reconciled(day) ? `Day ${day.day} is ready to record.` : `Day ${day.day} is still in progress.`}</p>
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
        <h1>Ledger</h1>
        <button className="button button--quiet" onClick={downloadLedger}><Icon name="export" />Export</button>
      </div>

      <div className="ledger-layout">
        <div className="ledger-machine">
          <span className="sr-only" id="ledger-keys">Use the arrow keys to move between entries. Press Enter to open one.</span>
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
          <div className="ledger-legend" role="group" aria-label="Ledger key">
            <span>Flip <i className="legend-flip">O</i> <i className="legend-flip legend-flip--c">C</i></span>
            <span>Side <i className="legend-side--a">A</i> <i className="legend-side--b">B</i></span>
            <span><b>∅</b> Skipped</span>
          </div>
        </div>

        {selectedWager && selectedMemory ? (
          <div className="memory-panel" id="wager-memory" aria-live="polite" aria-atomic="true">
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
                  {selectedWager.retired ? "Retired" : selectedWager.retired === false ? "Current" : "Last recorded"}
                  {" · Revision "}{selectedWager.revision}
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

function FairDistribution({ title, outcome, count, total, observedInWindow }) {
  const bars = binomialDistribution(20);
  const maximum = Math.max(...bars);
  return (
    <div className="fair-distribution">
      <div className="fair-distribution__head">
        <div>
          <small>{title}</small>
          <strong>{outcome}</strong>
        </div>
        <span>{count} of {total.toLocaleString("en")}<small>{total ? `${Math.round((count / total) * 100)}%` : "—"}</small></span>
      </div>
      <div className="binomial-bars" role="img" aria-label={`${title}. ${outcome}, ${observedInWindow} of the last 20 flips.`}>
        {bars.map((probability, count) => (
          <i
            key={count}
            className={count === observedInWindow ? "is-observed" : ""}
            style={{ height: `${(probability / maximum) * 100}%` }}
            title={`${outcome} · ${count} of 20`}
          />
        ))}
      </div>
      <div className="binomial-axis" aria-hidden="true">
        <span>0</span><b>{observedInWindow} of the last 20</b><span>20</span>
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

function downloadFile(text, type, name) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function SaveBackup({ state }) {
  const [error, setError] = useState(false);
  function save() {
    try {
      const date = new Date().toISOString().slice(0, 10);
      downloadFile(makeBackup(state), "application/json", `atdu-${date}.json`);
      setError(false);
    } catch {
      setError(true);
    }
  }
  return (
    <>
      <button className="button button--quiet" onClick={save}>Save backup</button>
      {error && <p role="alert">ATDU couldn’t create the backup.</p>}
    </>
  );
}

function DataControls({ session, replaceData }) {
  const picker = useRef(null);
  const confirmation = useRef(null);
  const [request, setRequest] = useState(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const active = request?.id === session.id;
  const backup = request?.backup;

  // A file selection and its confirmation belong to the same saved copy.
  useLayoutEffect(() => {
    if (!active) return;
    const dialog = confirmation.current;
    dialog.showModal();
    return () => dialog.close();
  }, [active]);

  async function readBackup(event) {
    const input = event.currentTarget;
    const file = input.files[0];
    input.value = "";
    if (!file || reading || active) return;
    // Bound the file read before allocating a string and parsing the history.
    if (file.size > 32 * 1024 * 1024) {
      setError("This file is too large. Choose an ATDU backup under 32 MB.");
      return;
    }
    setError("");
    setReading(true);
    try {
      const text = await file.text();
      if (input === picker.current) setRequest({ id: session.id, backup: parseBackup(text) });
    } catch {
      if (input === picker.current) setError("ATDU couldn’t read this file. Choose an ATDU backup (.json).");
    } finally {
      setReading(false);
    }
  }

  return (
    <article className="rule-card data-controls">
      <h2>Data</h2>
      <p>{session.temporary
        ? "Enable browser storage to restore a backup."
        : "A backup includes your wagers, the ledger, the current day and any skips for the next day."}</p>
      <div className="data-actions">
        <SaveBackup state={session.state} />
        <input key={session.id} ref={picker} type="file" accept=".json,application/json" hidden onChange={readBackup} />
        <button className="button button--quiet" disabled={session.temporary || reading}
          onClick={() => picker.current.click()}>Restore backup</button>
        <button className="text-button" aria-haspopup="dialog" disabled={reading}
          onClick={() => setRequest({ id: session.id })}>Delete all data</button>
      </div>
      {error && <p role="alert">{error}</p>}
      <dialog className="app-dialog" ref={confirmation} aria-labelledby="data-heading"
        aria-describedby={backup ? "backup-summary backup-warning" : undefined}
        onCancel={(event) => { event.preventDefault(); setRequest(null); }}
        onClick={(event) => { if (event.target === confirmation.current) setRequest(null); }}>
        <div>
          {backup ? (
            <>
              <h2 id="data-heading">Restore this backup?</h2>
              <p id="backup-summary">
                {backup.day && `Day ${backup.day.day} · `}
                {backup.wagers.length} {backup.wagers.length === 1 ? "wager" : "wagers"} ·{" "}
                {backup.ledger.length} recorded {backup.ledger.length === 1 ? "day" : "days"}
              </p>
              <p id="backup-warning">This replaces the saved data in this browser and discards unsaved edits in all ATDU tabs.</p>
            </>
          ) : <h2 id="data-heading">Delete all wagers, today’s results and the ledger from this browser?</h2>}
          <div className="reset-actions">
            <button className="button button--quiet" onClick={() => setRequest(null)}>Cancel</button>
            <button className="button button--danger" onClick={() => {
              setRequest(null);
              replaceData(backup);
            }}>{backup ? "Restore" : "Delete all data"}</button>
          </div>
        </div>
      </dialog>
    </article>
  );
}

function RuleSurface({ session, replaceData, onClose }) {
  const [showSimulation, setShowSimulation] = useState(false);

  return (
    <section className="surface surface--rule">
      <div className="surface-heading">
        <h1 tabIndex={-1}>Rules</h1>
        <button className="button button--quiet" onClick={onClose}>Close</button>
      </div>

      <div className="rule-stack">
        <article className="rule-card">
          <h2>Wagers</h2>
          <p>Give each wager a code for the ledger. In <strong>Scope</strong>, describe when the wager applies. Start <strong>X</strong> with a verb.</p>
          <StructureList />
          <p>For Range, the exact amount satisfies both sides. For Precedence, simultaneous events satisfy neither.</p>
          <p>Edits take effect when you start the next day. Earlier entries for the same code still count when a side is assigned.</p>
        </article>

        <article className="rule-card">
          <h2>Coin</h2>
          <p>Select a wager to see both sides. Skip it if it doesn’t apply or either side is unavailable.</p>
          <p>Drag the coin up past the marks and release it, or tap it and select <strong>Flip</strong>. If you skip every wager, select <strong>Start day</strong>.</p>
        </article>

        <article className="rule-card">
          <h2>Today</h2>
          <p>When both sides appear, choose one. If the wager no longer applies or either side becomes unavailable, select <strong>Skip today</strong>.</p>
          <p>You can change your choice or undo that skip until you record the day.</p>
        </article>

        <article className="rule-card">
          <h2>Ledger</h2>
          <p>Starting the next day records the current one. The first letter shows the flip result (<strong>O</strong> or <strong>C</strong>). The second shows the side (<strong>A</strong> or <strong>B</strong>). <strong>∅</strong> means skipped.</p>
          <p>Select an entry to see the side recorded that day. Select a column heading to see the last side and the last C entry for that wager.</p>
          <details className="rule-details">
            <summary>How sides are assigned</summary>
            <p>Each included wager gets its own flip. O and C are equally likely.</p>
            <p>You can choose either side on <strong>O</strong> and on the first <strong>C</strong> recorded for that wager.</p>
            <p>For each later C, a second fair flip selects either the last recorded side or the side in the last C entry. The opposite side is assigned. Skipped entries don’t count.</p>
          </details>
        </article>

        <details className="rule-card rule-details" onToggle={(event) => {
          if (event.currentTarget.open) setShowSimulation(true);
        }}>
          <summary>Simulation</summary>
          {showSimulation && <Simulation />}
        </details>

        <DataControls session={session} replaceData={replaceData} />
      </div>
    </section>
  );
}

// Run on first opening. Keep the same sample when the section is folded.
function Simulation() {
  const [{ simulation, chain }, setRun] = useState(runSimulation);

  const position = (value) => `${value * 100}%`;
  const percent = (value) => `${Math.round(value * 100)}%`;

  return (
    <>
      <p>The bars show the probability of each count in 20 flips of a fair coin. The highlighted bar marks the latest count.</p>
      <div className="fair-distributions">
        <FairDistribution
          title="First flip"
          outcome="O"
          count={chain.openCount}
          total={chain.conditionTotal}
          observedInWindow={chain.recentOpen}
        />
        <FairDistribution
          title="Second flip"
          outcome="Last side"
          count={chain.lastCount}
          total={chain.referenceTotal}
          observedInWindow={chain.recentLast}
        />
      </div>
      <h2>Share of days with side A</h2>
      <p>Each row simulates 365 days without skips. The first column gives the chance <i>p</i> of choosing A when both sides are available.</p>
      <p>The long-run share is <strong className="operator">(2 + 3<i>p</i>) / 7</strong>. The shaded area covers <strong className="operator">2/7 to 5/7</strong>. A single run may fall outside that range.</p>
      <div className="simulation" role="table" aria-label="Share of days with side A" aria-live="polite" aria-atomic="true">
        <div className="simulation__head" role="row">
          <span role="columnheader">Choose A (p)</span>
          <span aria-hidden="true" />
          <span role="columnheader">365 days</span>
          <span role="columnheader">Long run</span>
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
        <p className="simulation__legend"><i /> 365 days <i /> Long run</p>
        <button className="button button--quiet" onClick={() => setRun(runSimulation())}>Run again</button>
      </div>
    </>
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
  if (state.day) return "today";
  if (!state.wagers.some((wager) => !wager.retired)) return "wager";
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
  // A draft survives a visit to another surface. Only Save writes a wager.
  const [builder, setBuilder] = useState(null);
  const draftScroll = useRef(0);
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

  const adopt = useCallback((snapshot) => {
    // A different copy can carry the same revision, for example after an
    // older build writes. A grip or Reset belongs to the exact visible copy.
    const before = current.current;
    const next = { ...snapshot, id: (before?.id ?? 0) + 1 };
    // Start from the saved day on first load, restore or reset. A draft
    // from the previous history can have the same code and revision.
    if (!before || before.restoreRevision !== next.restoreRevision || isEmptyState(next.state)) {
      draftScroll.current = rulesScroll.current = 0;
      returnGrip.current = resumeToday.current = false;
      setBuilder(null);
      setRulesOpen(false);
      setView(initialView(next.state));
    } else if (before.event && next.state.day && !next.state.pendingReveal) {
      setView((view) => view === "coin" ? "today" : view);
    }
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
      returnGrip.current = Boolean(document.activeElement?.closest(".coin-toss"));
      const savedResults = next.restoreRevision === next.state.revision;
      adopt({ ...next, event: savedTicket(next.state, savedResults ? "settle" : "held") });
    } catch {
      setMessage("ATDU couldn’t read the saved data. No changes were made.");
    }
  }, [adopt]);

  useEffect(() => {
    let active = true;
    const unsubscribe = watchState(refresh);
    startSession().then((first) => {
      if (!active) return;
      adopt({ ...first, event: savedTicket(first.state, "settle") });
      refresh();
    }).catch(() => {
      if (active) setMessage("ATDU couldn’t read the saved data. No changes were made.");
    });
    return () => { active = false; unsubscribe(); };
  }, [adopt, refresh]);

  const event = session?.event;
  useEffect(() => () => event?.sound?.close(), [event]);

  // Each action belongs to the state that was visible when it was taken.
  // Never replay it on top of a different Day, Wager or availability.
  async function applyWrite(base, write, reveal) {
    if (saving.current || base !== current.current) return false;
    saving.current = true;
    setMessage("");
    let conflict = false;
    try {
      const next = await write();
      if (!next) {
        conflict = true;
        return false;
      }
      return adopt(reveal ? { ...next, event: reveal() } : next);
    } catch {
      setMessage(base.state.pendingReveal
        ? "The results are saved. Check your browser’s storage settings and try again."
        : "This browser can’t save changes. Check your storage settings and try again.");
      return false;
    } finally {
      saving.current = false;
      refresh();
      // The revision can reach another process before its localStorage
      // cache updates. Reread once after delivery, never repeat the action.
      if (conflict && current.current === base) window.setTimeout(refresh, 80);
      if (conflict && !base.event && !current.current.event) {
        setMessage("Another tab saved changes. Review them and try again.");
      }
    }
  }

  function replaceState(change, reveal, base = session) {
    return applyWrite(base, () => saveState(base, change), reveal);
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

  function saveDay(update) {
    return saveChoice((state) => ({ ...state, day: update(state.day) }));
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
      const saved = await replaceState((state) => ({ ...state, pendingReveal: null }));
      if (saved !== current.current) return;
    } else {
      // Recording the last day leaves no pending results.
      adopt({ ...session, event: null });
    }
    navigate(session.state.day ? "today" : "ledger");
  }

  function replaceData(backup) {
    if (!backup) return replaceState(createEmptyAppState);
    return applyWrite(session, () => restoreState(session, backup), () => savedTicket(backup, "settle"));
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
    // either side. Normal navigation starts at the top.
    const target = resumeToday.current && main.current?.querySelector(".day-wager[tabindex]");
    resumeToday.current = false;
    if (target && !rulesOpen) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "nearest", behavior: "instant" });
    } else if (rulesOpen || document.activeElement === document.body) {
      (main.current?.querySelector(".surface:not([hidden]) h1[tabindex]") || main.current)?.focus({ preventScroll: true });
    }
  }, [view, visibleDay, rulesOpen, session?.restoreRevision]);

  function navigate(destination) {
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

  const notice = (
    <>
      <StorageNotice message={message} temporary={session?.temporary}
        dismiss={session && !event ? () => setMessage("") : null} />
      {message && event && session.state.pendingReveal && <SaveBackup state={session.state} />}
    </>
  );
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
    <div className="app-shell" onKeyDown={(event) => {
      if (rulesOpen && event.key === "Escape" && !event.target.closest("dialog")) {
        closeRules();
      }
    }}>
      <header className="app-header">
        <div className="app-bar">
          <button className="brand" onClick={() => navigate("coin")} title="Go to Coin">
            <Mark />
            <strong>ATDU</strong>
            <span className="sr-only">Go to Coin</span>
          </button>

          <nav className="primary-nav" aria-label="Main" style={{ "--tab": NAVIGATION.findIndex(({ id }) => id === view) }}>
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
        {rulesOpen && <RuleSurface session={session} replaceData={replaceData} onClose={closeRules} />}
        <div hidden={rulesOpen} key={session.restoreRevision}>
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
      {event && <FlipEvent key={session.id} {...event} wagers={wagers} notice={notice} onFinished={acknowledgeReveal} />}
    </div>
  );
}
